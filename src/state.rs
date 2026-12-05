//! Shared application state, cloned cheaply into every request handler.

use std::sync::Arc;

use sqlx::PgPool;

use crate::{
    config::Config,
    services::{mailer::Mailer, rate_limit::RateLimiter},
};

#[derive(Clone)]
pub struct AppState {
    /// PostgreSQL connection pool.
    pub db: PgPool,
    /// `None` when SMTP isn't configured (messages are stored only).
    pub mailer: Option<Arc<Mailer>>,
    /// Per-IP limiter for the contact endpoint.
    pub limiter: Arc<RateLimiter>,
    pub config: Arc<Config>,
}
