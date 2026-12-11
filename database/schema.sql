-- Create database (run separately if needed):
-- CREATE DATABASE yoma_analytics;

DROP TABLE IF EXISTS conversation_events CASCADE;
DROP TABLE IF EXISTS conversations CASCADE;

CREATE TABLE conversations (
    conversation_id VARCHAR(36) PRIMARY KEY,
    channel VARCHAR(32) NOT NULL DEFAULT 'web_chat', -- web_chat, mobile_app, viber, messenger
    has_ai BOOLEAN NOT NULL DEFAULT TRUE,
    has_human BOOLEAN NOT NULL DEFAULT FALSE,
    is_handed_over BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved')),
    assigned_agent VARCHAR(64),
    ai_turns INT NOT NULL DEFAULT 1,
    human_turns INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    handed_over_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- Logical consistency guarantees
    CONSTRAINT chk_participant_exists CHECK (has_ai = TRUE OR has_human = TRUE),
    CONSTRAINT chk_handoff_requires_both CHECK (
        (is_handed_over = FALSE) OR (has_ai = TRUE AND has_human = TRUE AND handed_over_at IS NOT NULL)
    ),
    CONSTRAINT chk_resolved_timestamp CHECK (
        (status = 'active' AND resolved_at IS NULL) OR (status = 'resolved' AND resolved_at IS NOT NULL)
    )
);

-- Audit log of every simulated or real lifecycle event
CREATE TABLE conversation_events (
    event_id SERIAL PRIMARY KEY,
    conversation_id VARCHAR(36) NOT NULL REFERENCES conversations(conversation_id) ON DELETE CASCADE,
    event_type VARCHAR(32) NOT NULL CHECK (event_type IN ('CREATED_AI', 'CREATED_HUMAN', 'HANDED_OVER', 'RESOLVED')),
    details JSONB,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for fast UTC date-range queries and aggregations
CREATE INDEX idx_conversations_created_at_utc ON conversations ((created_at AT TIME ZONE 'UTC'));
CREATE INDEX idx_conversations_status ON conversations (status);
CREATE INDEX idx_events_occurred_at ON conversation_events (occurred_at DESC);

-- Initial Seed Data (spanning the last 14 days in UTC)
INSERT INTO conversations (
    conversation_id, channel, has_ai, has_human, is_handed_over, status,
    assigned_agent, ai_turns, human_turns, created_at, handed_over_at, resolved_at
)
SELECT
    'CONV-' || LPAD(gs::text, 5, '0'),
    (ARRAY['web_chat', 'mobile_app', 'viber', 'messenger'])[1 + (gs % 4)],
    CASE WHEN gs % 10 = 0 THEN FALSE ELSE TRUE END AS has_ai,
    CASE WHEN gs % 4 = 0 OR gs % 10 = 0 THEN TRUE ELSE FALSE END AS has_human,
    CASE WHEN gs % 4 = 0 AND gs % 10 <> 0 THEN TRUE ELSE FALSE END AS is_handed_over,
    CASE WHEN gs % 3 <> 0 THEN 'resolved' ELSE 'active' END AS status,
    CASE WHEN gs % 4 = 0 OR gs % 10 = 0 THEN (ARRAY['Thiha Aung', 'Su Myat Noe', 'Kyaw Zin', 'Aye Chan'])[1 + (gs % 4)] ELSE NULL END,
    CASE WHEN gs % 10 = 0 THEN 0 ELSE 2 + (gs % 6) END,
    CASE WHEN gs % 4 = 0 OR gs % 10 = 0 THEN 3 + (gs % 8) ELSE 0 END,
    (NOW() AT TIME ZONE 'UTC' - ((gs % 14) || ' days')::INTERVAL - ((gs % 12) || ' hours')::INTERVAL) AT TIME ZONE 'UTC',
    CASE
        WHEN gs % 4 = 0 AND gs % 10 <> 0
        THEN (NOW() AT TIME ZONE 'UTC' - ((gs % 14) || ' days')::INTERVAL - ((gs % 12) || ' hours')::INTERVAL + INTERVAL '4 minutes') AT TIME ZONE 'UTC'
        ELSE NULL
    END,
    CASE
        WHEN gs % 3 <> 0
        THEN (NOW() AT TIME ZONE 'UTC' - ((gs % 14) || ' days')::INTERVAL - ((gs % 12) || ' hours')::INTERVAL + INTERVAL '18 minutes') AT TIME ZONE 'UTC'
        ELSE NULL
    END
FROM generate_series(1, 140) AS gs;
