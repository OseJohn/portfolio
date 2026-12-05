//! `GET /api/health` — for uptime monitors, Docker health checks and quick debugging.

use axum::{Json, extract::State, http::StatusCode};
use serde_json::{Value, json};

use crate::{db, state::AppState};

pub async fn health(State(state): State<AppState>) -> (StatusCode, Json<Value>) {
    let database_up = db::ping(&state.db).await.is_ok();
    let status = if database_up { StatusCode::OK } else { StatusCode::SERVICE_UNAVAILABLE };

    (
        status,
        Json(json!({
            "status": if database_up { "ok" } else { "degraded" },
            "database": if database_up { "up" } else { "down" },
            "email": if state.mailer.is_some() { "configured" } else { "disabled" },
            "version": env!("CARGO_PKG_VERSION"),
        })),
    )
}
