//! Portfolio Contact API
//! =====================
//! Axum web server that:
//!   1. serves the static portfolio (./frontend),
//!   2. accepts contact-form submissions at POST /api/contact,
//!   3. stores them in PostgreSQL (migrations run automatically),
//!   4. emails each one to you over SMTP — with retries if delivery fails.
//!
//! Configuration: environment variables / `.env` (see `.env.example`).
//! Run:           cargo run            (dev)
//!                cargo run --release  (production — faster, less memory)

mod config;
mod db;
mod error;
mod models;
mod routes;
mod services;
mod state;

use std::{net::SocketAddr, sync::Arc, time::Duration};

use sqlx::postgres::PgPoolOptions;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

use crate::{
    config::Config,
    services::{email_worker, mailer::Mailer, rate_limit::RateLimiter},
    state::AppState,
};

type BoxError = Box<dyn std::error::Error>;

fn main() {
    if let Err(err) = start() {
        // Plain stderr (not the logger) so the message is readable and also
        // shows up if the failure happens before logging is set up.
        eprintln!("\nfatal: {err}\n");
        std::process::exit(1);
    }
}

/// Loads config and logging, then starts a deliberately small async runtime.
/// A portfolio doesn't need one thread per CPU core: every thread costs
/// memory, so the count comes from WORKER_THREADS (default 2).
fn start() -> Result<(), BoxError> {
    // ── 1. Config & logging ─────────────────────────────────────────────────
    // .env is optional (real environment variables always win), but a .env
    // that exists and can't be parsed is a hard error — otherwise every line
    // after the typo would be silently ignored.
    match dotenvy::dotenv() {
        Ok(_) => {}
        Err(err) if err.not_found() => {}
        Err(err) => return Err(format!("could not parse .env: {err} (quote values that contain spaces)").into()),
    }
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("portfolio_api=info,tower_http=info")),
        )
        .init();

    let mut config = Config::from_env()?;
    if let Some(dir) = &config.frontend_dir {
        if dir.join("index.html").is_file() {
            tracing::info!(dir = %dir.display(), "serving static frontend");
        } else {
            tracing::warn!(dir = %dir.display(), "FRONTEND_DIR has no index.html — running as API only");
            config.frontend_dir = None;
        }
    }

    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(config.worker_threads)
        .max_blocking_threads(16) // file reads for static assets run here
        .thread_name("portfolio-worker")
        .enable_all()
        .build()?
        .block_on(run(Arc::new(config)))
}

async fn run(config: Arc<Config>) -> Result<(), BoxError> {
    // ── 2. Database + migrations ────────────────────────────────────────────
    // Connections are opened on demand and closed after a minute idle: each
    // open connection is a separate PostgreSQL process using several MB.
    let db = PgPoolOptions::new()
        .max_connections(config.database_max_connections)
        .min_connections(0)
        .idle_timeout(Duration::from_secs(60))
        .acquire_timeout(Duration::from_secs(5))
        .connect(&config.database_url)
        .await
        .map_err(|e| db_connect_error(&e))?;
    sqlx::migrate!("./migrations").run(&db).await?;
    tracing::info!("database connected and migrations applied");

    // ── 3. Email ────────────────────────────────────────────────────────────
    let mailer = match &config.smtp {
        Some(smtp) => {
            // Gmail app passwords are always 16 letters — catch copy/paste slips early.
            if smtp.host.eq_ignore_ascii_case("smtp.gmail.com") {
                if let Some(len) = smtp.password.as_ref().map(|p| p.chars().count()).filter(|&n| n != 16) {
                    tracing::warn!(
                        "SMTP_PASSWORD has {len} characters, but Gmail app passwords have exactly 16. \
                         Create a new one at https://myaccount.google.com/apppasswords and paste all of it."
                    );
                }
            }

            let mailer = Arc::new(Mailer::new(smtp, &config.mail)?);
            match mailer.test_connection().await {
                Ok(true) => tracing::info!(host = %smtp.host, to = %config.mail.to, "SMTP connection verified"),
                Ok(false) => tracing::warn!(
                    host = %smtp.host,
                    "SMTP server didn't accept the connection — messages will still be saved and retried. Check SMTP_* settings."
                ),
                // Show the server's real answer (e.g. Gmail's "535 Username and Password not accepted")
                Err(err) => tracing::warn!(
                    host = %smtp.host,
                    error = %err,
                    "SMTP connection test failed — messages will still be saved and retried. Check SMTP_USERNAME / SMTP_PASSWORD."
                ),
            }
            Some(mailer)
        }
        None => {
            tracing::warn!("SMTP_HOST not set — messages will be stored in PostgreSQL but NOT emailed");
            None
        }
    };

    // ── 4. Background tasks ─────────────────────────────────────────────────
    let limiter = Arc::new(RateLimiter::new(config.rate_limit_max, config.rate_limit_window));
    {
        let limiter = limiter.clone();
        tokio::spawn(async move {
            let mut ticker = tokio::time::interval(Duration::from_secs(600));
            loop {
                ticker.tick().await;
                limiter.purge_expired();
            }
        });
    }
    if let Some(mailer) = &mailer {
        email_worker::spawn_retry_worker(db.clone(), mailer.clone(), config.email_retry_interval, config.email_max_attempts);
    }

    // ── 5. HTTP server ──────────────────────────────────────────────────────
    let addr = config.bind_addr()?;
    let state = AppState { db, mailer, limiter, config };
    let app = routes::router(state);

    let listener = TcpListener::bind(addr).await?;
    tracing::info!("🚀 listening on http://{addr}");
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>())
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    tracing::info!("server stopped");
    Ok(())
}

/// Explains a failed database connection in plain words, with the fix.
/// Step-by-step help: TROUBLESHOOTING.md in the project root.
fn db_connect_error(err: &sqlx::Error) -> String {
    let hint = match err {
        sqlx::Error::Database(db) => match db.code().as_deref() {
            // invalid_password — also what PostgreSQL says when the user doesn't exist
            Some("28P01") => {
                "PostgreSQL rejected the user/password in DATABASE_URL (wrong password, or the user \
                 doesn't exist).\n  Fix: run  ./scripts/setup-db.sh  — it makes the database match .env."
            }
            Some("3D000") => "The database in DATABASE_URL doesn't exist yet.\n  Fix: run  ./scripts/setup-db.sh",
            Some("28000") => "PostgreSQL doesn't allow this user to connect.\n  Fix: run  ./scripts/setup-db.sh",
            _ => "See TROUBLESHOOTING.md.",
        },
        sqlx::Error::PoolTimedOut | sqlx::Error::Io(_) => {
            "PostgreSQL didn't answer — it's probably not running, or not on the port in DATABASE_URL.\n  \
             Fix: sudo systemctl start postgresql   (or run ./scripts/setup-db.sh)"
        }
        sqlx::Error::Configuration(_) => {
            "DATABASE_URL in .env isn't valid. It must look like:\n  \
             DATABASE_URL=postgres://USER:PASSWORD@localhost:5432/DATABASE"
        }
        _ => "See TROUBLESHOOTING.md.",
    };
    format!("could not connect to PostgreSQL: {err}\n  {hint}\n  More help: TROUBLESHOOTING.md")
}

/// Resolves on Ctrl+C or SIGTERM (Docker / systemd stop) for a graceful shutdown.
async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c().await.ok();
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("shutdown signal received — finishing in-flight requests");
}
