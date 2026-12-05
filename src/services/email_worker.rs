//! Background email delivery.
//!
//! The HTTP handler stores the message, answers the visitor immediately and
//! hands delivery to `deliver_new_message` on a background task — so a slow
//! SMTP server never makes the form feel slow.
//!
//! If sending fails (wrong password, provider outage...), the message stays
//! safely in PostgreSQL with `email_status = 'failed'` and the retry worker
//! (`spawn_retry_worker`) tries again every EMAIL_RETRY_INTERVAL_SECS until
//! EMAIL_MAX_ATTEMPTS is reached. Fix your SMTP settings, restart, and the
//! backlog is delivered automatically.

use std::sync::Arc;

use sqlx::PgPool;
use tokio::task::JoinHandle;

use crate::{db, models::ContactMessage, services::mailer::Mailer};

/// First delivery attempt for a freshly submitted message.
pub async fn deliver_new_message(pool: PgPool, mailer: Arc<Mailer>, msg: ContactMessage) {
    if let Err(err) = db::begin_email_attempt(&pool, msg.id).await {
        tracing::error!(id = %msg.id, %err, "could not record email attempt");
    }
    let delivered = send_and_record(&pool, &mailer, &msg).await;

    // The courtesy auto-reply only goes out once, right after a successful notification.
    if delivered && mailer.auto_reply_enabled() {
        if let Err(err) = mailer.send_auto_reply(&msg).await {
            tracing::warn!(id = %msg.id, %err, "auto-reply to visitor failed");
        }
    }
}

/// Sends the owner notification and stores the outcome. Returns `true` on success.
async fn send_and_record(pool: &PgPool, mailer: &Mailer, msg: &ContactMessage) -> bool {
    match mailer.send_notification(msg).await {
        Ok(()) => {
            tracing::info!(id = %msg.id, "notification email delivered");
            if let Err(err) = db::mark_email_sent(pool, msg.id).await {
                tracing::error!(id = %msg.id, %err, "email sent but status update failed");
            }
            true
        }
        Err(err) => {
            tracing::warn!(id = %msg.id, %err, "notification email failed — will retry later");
            if let Err(db_err) = db::mark_email_failed(pool, msg.id, &err.to_string()).await {
                tracing::error!(id = %msg.id, %db_err, "could not record email failure");
            }
            false
        }
    }
}

/// Periodically retries messages whose notification hasn't been delivered.
pub fn spawn_retry_worker(
    pool: PgPool,
    mailer: Arc<Mailer>,
    interval: std::time::Duration,
    max_attempts: i32,
) -> JoinHandle<()> {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(interval);
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            ticker.tick().await;
            let batch = match db::claim_undelivered(&pool, max_attempts, interval.as_secs_f64(), 20).await {
                Ok(batch) => batch,
                Err(err) => {
                    tracing::error!(%err, "retry worker could not query undelivered messages");
                    continue;
                }
            };
            if !batch.is_empty() {
                tracing::info!(count = batch.len(), "retrying undelivered notification emails");
            }
            for msg in batch {
                send_and_record(&pool, &mailer, &msg).await;
            }
        }
    })
}
