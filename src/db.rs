//! PostgreSQL queries.
//!
//! All SQL lives in this file so the schema is easy to follow. Queries use
//! runtime-checked `sqlx::query_as` (no DATABASE_URL needed at compile time)
//! and are static strings with `$n` bind parameters — SQLx 0.9 refuses
//! `format!`-built SQL at compile time, which rules out SQL injection.

use sqlx::PgPool;
use uuid::Uuid;

use crate::models::{ContactMessage, ValidContact};

/// Stores a new inquiry. Email status starts as `pending`.
pub async fn insert_message(
    pool: &PgPool,
    contact: &ValidContact,
    ip_address: Option<&str>,
    user_agent: Option<&str>,
) -> Result<ContactMessage, sqlx::Error> {
    sqlx::query_as::<_, ContactMessage>(
        "INSERT INTO contact_messages (id, name, email, subject, budget, message, ip_address, user_agent)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, name, email, subject, budget, message, created_at",
    )
    .bind(Uuid::new_v4())
    .bind(&contact.name)
    .bind(&contact.email)
    .bind(&contact.subject)
    .bind(&contact.budget)
    .bind(&contact.message)
    .bind(ip_address)
    .bind(user_agent)
    .fetch_one(pool)
    .await
}

/// Records that we're about to try sending the notification email.
pub async fn begin_email_attempt(pool: &PgPool, id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE contact_messages
         SET email_attempts = email_attempts + 1, email_last_attempt_at = NOW()
         WHERE id = $1",
    )
    .bind(id)
    .execute(pool)
    .await
    .map(|_| ())
}

pub async fn mark_email_sent(pool: &PgPool, id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE contact_messages
         SET email_status = 'sent', emailed_at = NOW(), email_last_error = NULL
         WHERE id = $1",
    )
    .bind(id)
    .execute(pool)
    .await
    .map(|_| ())
}

pub async fn mark_email_failed(pool: &PgPool, id: Uuid, error: &str) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE contact_messages
         SET email_status = 'failed', email_last_error = $2
         WHERE id = $1",
    )
    .bind(id)
    .bind(error)
    .execute(pool)
    .await
    .map(|_| ())
}

/// Atomically claims undelivered messages for a retry and bumps their attempt
/// counter. `FOR UPDATE SKIP LOCKED` makes this safe even if you run several
/// API instances. Only messages from the last 7 days are retried.
pub async fn claim_undelivered(
    pool: &PgPool,
    max_attempts: i32,
    cooldown_secs: f64,
    limit: i64,
) -> Result<Vec<ContactMessage>, sqlx::Error> {
    sqlx::query_as::<_, ContactMessage>(
        "UPDATE contact_messages
         SET email_attempts = email_attempts + 1, email_last_attempt_at = NOW()
         WHERE id IN (
             SELECT id FROM contact_messages
             WHERE email_status <> 'sent'
               AND email_attempts < $1
               AND created_at > NOW() - INTERVAL '7 days'
               AND COALESCE(email_last_attempt_at, created_at) < NOW() - make_interval(secs => $2)
             ORDER BY created_at
             LIMIT $3
             FOR UPDATE SKIP LOCKED
         )
         RETURNING id, name, email, subject, budget, message, created_at",
    )
    .bind(max_attempts)
    .bind(cooldown_secs)
    .bind(limit)
    .fetch_all(pool)
    .await
}

/// Cheap connectivity check for the health endpoint.
pub async fn ping(pool: &PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT 1").execute(pool).await.map(|_| ())
}
