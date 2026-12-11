const crypto = require('crypto');
const db = require('./db');

const CHANNELS = ['web_chat', 'mobile_app', 'viber', 'messenger'];
const AGENTS = ['Thiha Aung', 'Su Myat Noe', 'Kyaw Zin', 'Aye Chan', 'Min Khant'];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function generateConvId() {
  return 'CONV-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

async function runSimulationTick(forcedAction = null) {
  const client = await db.getClient();
  try {
    await client.query('BEGIN');

    const roll = Math.random();
    let action = forcedAction;
    if (!action) {
      if (roll < 0.45) action = 'CREATE_AI';
      else if (roll < 0.55) action = 'CREATE_HUMAN';
      else if (roll < 0.80) action = 'HANDOVER';
      else action = 'RESOLVE';
    }

    let resultSummary = null;

    if (action === 'HANDOVER') {
      const candidate = await client.query(`
        SELECT conversation_id, ai_turns
        FROM conversations
        WHERE status = 'active' AND has_ai = TRUE AND has_human = FALSE
        ORDER BY RANDOM()
        LIMIT 1
        FOR UPDATE
      `);

      if (candidate.rows.length > 0) {
        const row = candidate.rows[0];
        const agent = pick(AGENTS);
        await client.query(
          `UPDATE conversations
           SET has_human = TRUE,
               is_handed_over = TRUE,
               assigned_agent = $1,
               human_turns = 1,
               handed_over_at = NOW(),
               updated_at = NOW()
           WHERE conversation_id = $2`,
          [agent, row.conversation_id]
        );
        await client.query(
          `INSERT INTO conversation_events (conversation_id, event_type, details)
           VALUES ($1, 'HANDED_OVER', $2)`,
          [row.conversation_id, JSON.stringify({ agent })]
        );
        resultSummary = { action: 'HANDED_OVER', conversation_id: row.conversation_id, agent };
      } else {
        action = 'CREATE_AI';
      }
    }

    if (action === 'RESOLVE') {
      const candidate = await client.query(`
        SELECT conversation_id, has_ai, has_human, is_handed_over
        FROM conversations
        WHERE status = 'active'
        ORDER BY RANDOM()
        LIMIT 1
        FOR UPDATE
      `);

      if (candidate.rows.length > 0) {
        const row = candidate.rows[0];
        await client.query(
          `UPDATE conversations
           SET status = 'resolved',
               ai_turns = CASE WHEN has_ai THEN ai_turns + 1 ELSE 0 END,
               human_turns = CASE WHEN has_human THEN human_turns + 2 ELSE 0 END,
               resolved_at = NOW(),
               updated_at = NOW()
           WHERE conversation_id = $1`,
          [row.conversation_id]
        );
        await client.query(
          `INSERT INTO conversation_events (conversation_id, event_type, details)
           VALUES ($1, 'RESOLVED', $2)`,
          [row.conversation_id, JSON.stringify({ was_handed_over: row.is_handed_over })]
        );
        resultSummary = { action: 'RESOLVED', conversation_id: row.conversation_id };
      } else {
        action = 'CREATE_AI';
      }
    }

    if (action === 'CREATE_AI') {
      const id = generateConvId();
      const channel = pick(CHANNELS);
      await client.query(
        `INSERT INTO conversations (
           conversation_id, channel, has_ai, has_human, is_handed_over, status, ai_turns, created_at
         ) VALUES ($1, $2, TRUE, FALSE, FALSE, 'active', $3, NOW())`,
        [id, channel, 1 + Math.floor(Math.random() * 4)]
      );
      await client.query(
        `INSERT INTO conversation_events (conversation_id, event_type, details)
         VALUES ($1, 'CREATED_AI', $2)`,
        [id, JSON.stringify({ channel })]
      );
      resultSummary = { action: 'CREATED_AI', conversation_id: id, channel };
    }

    if (action === 'CREATE_HUMAN') {
      const id = generateConvId();
      const channel = pick(CHANNELS);
      const agent = pick(AGENTS);
      await client.query(
        `INSERT INTO conversations (
           conversation_id, channel, has_ai, has_human, is_handed_over, status, assigned_agent, ai_turns, human_turns, created_at
         ) VALUES ($1, $2, FALSE, TRUE, FALSE, 'active', $3, 0, $4, NOW())`,
        [id, channel, agent, 1 + Math.floor(Math.random() * 3)]
      );
      await client.query(
        `INSERT INTO conversation_events (conversation_id, event_type, details)
         VALUES ($1, 'CREATED_HUMAN', $2)`,
        [id, JSON.stringify({ channel, agent })]
      );
      resultSummary = { action: 'CREATED_HUMAN', conversation_id: id, channel, agent };
    }

    await client.query('COMMIT');
    console.log(`[Simulator] ${new Date().toISOString()} ->`, resultSummary);
    return resultSummary;
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Simulator Error]', err);
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { runSimulationTick };
