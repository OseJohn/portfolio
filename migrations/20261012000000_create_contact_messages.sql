-- =============================================================================
--  contact_messages — every inquiry submitted through the portfolio form.
--  Applied automatically on startup (sqlx::migrate! in src/main.rs).
--  To change the schema, ADD a new migration file; never edit this one after
--  it has run, or SQLx will refuse to start (checksum mismatch).
-- =============================================================================
CREATE TABLE IF NOT EXISTS contact_messages (
    id                    UUID          PRIMARY KEY,
    name                  VARCHAR(100)  NOT NULL,
    email                 VARCHAR(254)  NOT NULL,
    subject               VARCHAR(150),
    budget                VARCHAR(50),
    message               TEXT          NOT NULL CHECK (char_length(message) <= 5000),
    ip_address            VARCHAR(45),
    user_agent            VARCHAR(512),

    -- Email notification tracking (see src/services/email_worker.rs)
    email_status          VARCHAR(10)   NOT NULL DEFAULT 'pending'
                          CHECK (email_status IN ('pending', 'sent', 'failed')),
    email_attempts        INTEGER       NOT NULL DEFAULT 0,
    email_last_error      TEXT,
    email_last_attempt_at TIMESTAMPTZ,
    emailed_at            TIMESTAMPTZ,

    -- Handy when you browse messages in psql / a DB GUI
    is_read               BOOLEAN       NOT NULL DEFAULT FALSE,
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Newest-first listing
CREATE INDEX IF NOT EXISTS idx_contact_messages_created_at
    ON contact_messages (created_at DESC);

-- Small partial index used by the email retry worker
CREATE INDEX IF NOT EXISTS idx_contact_messages_undelivered
    ON contact_messages (created_at)
    WHERE email_status <> 'sent';
