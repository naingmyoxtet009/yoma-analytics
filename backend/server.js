require('dotenv').config();
const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const db = require('./db');
const { runSimulationTick } = require('./simulator');

const app = express();
app.use(cors());
app.use(express.json());

let simulationRunning = process.env.SIMULATION_ENABLED !== 'false';

function getDefaultDates() {
  const to = new Date();
  const from = new Date();
  from.setUTCDate(to.getUTCDate() - 13);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
  };
}

app.get('/api/analytics', async (req, res) => {
  try {
    const defaults = getDefaultDates();
    const fromDate = req.query.from || defaults.from;
    const toDate = req.query.to || defaults.to;

    const summaryQuery = `
      SELECT
        COUNT(*)::int AS unique_conversations,
        COUNT(*) FILTER (WHERE has_ai = TRUE)::int AS ai_conversations,
        COUNT(*) FILTER (WHERE has_human = TRUE)::int AS human_conversations,
        COUNT(*) FILTER (WHERE has_ai = TRUE AND has_human = FALSE)::int AS ai_only_conversations,
        COUNT(*) FILTER (WHERE is_handed_over = TRUE)::int AS handed_over_conversations,
        COUNT(*) FILTER (WHERE has_ai = FALSE AND has_human = TRUE)::int AS human_only_conversations,
        COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved_conversations,
        COUNT(*) FILTER (WHERE is_handed_over = TRUE AND status = 'resolved')::int AS resolved_handoffs,
        COUNT(*) FILTER (WHERE status = 'active')::int AS active_conversations
      FROM conversations
      WHERE (created_at AT TIME ZONE 'UTC')::date BETWEEN $1::date AND $2::date
    `;

    const dailyQuery = `
      WITH date_spine AS (
        SELECT generate_series($1::date, $2::date, '1 day'::interval)::date AS day
      )
      SELECT
        TO_CHAR(ds.day, 'YYYY-MM-DD') AS date,
        COUNT(c.conversation_id)::int AS unique_total,
        COUNT(c.conversation_id) FILTER (WHERE c.has_ai = TRUE)::int AS ai,
        COUNT(c.conversation_id) FILTER (WHERE c.has_human = TRUE)::int AS human,
        COUNT(c.conversation_id) FILTER (WHERE c.is_handed_over = TRUE)::int AS handed_over,
        COUNT(c.conversation_id) FILTER (WHERE c.status = 'resolved')::int AS resolved
      FROM date_spine ds
      LEFT JOIN conversations c
        ON (c.created_at AT TIME ZONE 'UTC')::date = ds.day
      GROUP BY ds.day
      ORDER BY ds.day ASC
    `;

    const eventsQuery = `
      SELECT event_id, conversation_id, event_type, details, occurred_at
      FROM conversation_events
      ORDER BY occurred_at DESC
      LIMIT 12
    `;

    const [summaryRes, dailyRes, eventsRes] = await Promise.all([
      db.query(summaryQuery, [fromDate, toDate]),
      db.query(dailyQuery, [fromDate, toDate]),
      db.query(eventsQuery),
    ]);

    res.json({
      period: {
        from: fromDate,
        to: toDate,
      },
      summary: summaryRes.rows[0],
      daily: dailyRes.rows,
      recent_events: eventsRes.rows,
      simulation_running: simulationRunning,
    });
  } catch (err) {
    console.error('Error fetching analytics:', err);
    res.status(500).json({ error: 'Failed to aggregate analytics from PostgreSQL' });
  }
});

app.post('/api/simulate/inject', async (req, res) => {
  try {
    const { action } = req.body || {};
    const event = await runSimulationTick(action || null);
    res.json({ ok: true, event });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/simulate/toggle', (req, res) => {
  simulationRunning = typeof req.body?.running === 'boolean' ? req.body.running : !simulationRunning;
  res.json({ simulation_running: simulationRunning });
});

cron.schedule('*/5 * * * * *', async () => {
  if (!simulationRunning) return;
  try {
    await runSimulationTick();
  } catch (_) {}
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Yoma Analytics API running on http://localhost:${PORT}`);
});
