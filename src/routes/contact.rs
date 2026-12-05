//! `POST /api/contact` — receives the portfolio contact form.
//!
//! Flow: rate-limit → parse JSON → honeypot check → validate → save to
//! PostgreSQL → respond 201 → email the owner in the background.

use std::net::{IpAddr, SocketAddr};

use axum::{
    Json,
    extract::{ConnectInfo, State, rejection::JsonRejection},
    http::{HeaderMap, StatusCode, header},
};

use crate::{
    db,
    error::ApiError,
    models::{ContactRequest, ContactResponse},
    services::email_worker,
    state::AppState,
};

/// Max length stored for the User-Agent header (matches the SQL column).
const USER_AGENT_MAX: usize = 512;

pub async fn submit(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    payload: Result<Json<ContactRequest>, JsonRejection>,
) -> Result<(StatusCode, Json<ContactResponse>), ApiError> {
    // 1) Rate limit per client IP
    let ip = client_ip(&headers, peer, state.config.trust_proxy);
    if let Err(retry_after) = state.limiter.check(ip) {
        tracing::warn!(%ip, "contact form rate limit hit");
        return Err(ApiError::RateLimited { retry_after_secs: retry_after.as_secs().max(1) });
    }

    // 2) Parse JSON (malformed bodies get a clean JSON 400, not axum's plain-text default)
    let Json(request) = payload.map_err(|rejection| ApiError::BadRequest(rejection.body_text()))?;

    // 3) Honeypot: pretend everything went fine so bots don't adapt
    if request.is_spam() {
        tracing::warn!(%ip, "honeypot field filled — discarding submission");
        return Ok((
            StatusCode::CREATED,
            Json(ContactResponse { success: true, message: "Thanks! Your message has been received.".into(), id: None }),
        ));
    }

    // 4) Validate & normalise (returns 422 with per-field errors)
    let contact = request.validate().map_err(ApiError::Validation)?;

    // 5) Persist — the database is the source of truth, even if email fails
    let user_agent = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|ua| ua.chars().take(USER_AGENT_MAX).collect::<String>());
    let saved = db::insert_message(&state.db, &contact, Some(&ip.to_string()), user_agent.as_deref()).await?;
    tracing::info!(id = %saved.id, "new contact message stored");

    // 6) Email the owner without making the visitor wait
    if let Some(mailer) = state.mailer.clone() {
        tokio::spawn(email_worker::deliver_new_message(state.db.clone(), mailer, saved.clone()));
    }

    let first_name = saved.name.split_whitespace().next().unwrap_or("there");
    Ok((
        StatusCode::CREATED,
        Json(ContactResponse {
            success: true,
            message: format!("Thanks, {first_name}! Your message is on its way — I'll get back to you within 24 hours."),
            id: Some(saved.id),
        }),
    ))
}

/// The visitor's IP. Proxy headers are only trusted when TRUST_PROXY=true,
/// otherwise anyone could spoof them to dodge the rate limiter.
fn client_ip(headers: &HeaderMap, peer: SocketAddr, trust_proxy: bool) -> IpAddr {
    if trust_proxy {
        let forwarded = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .and_then(|v| v.trim().parse().ok());
        let real_ip = || headers.get("x-real-ip").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse().ok());
        if let Some(ip) = forwarded.or_else(real_ip) {
            return ip;
        }
    }
    peer.ip()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn proxy_headers_ignored_unless_trusted() {
        let peer: SocketAddr = "192.0.2.10:5000".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", HeaderValue::from_static("203.0.113.7, 10.0.0.1"));
        assert_eq!(client_ip(&headers, peer, false), peer.ip());
        assert_eq!(client_ip(&headers, peer, true), "203.0.113.7".parse::<IpAddr>().unwrap());
    }
}
