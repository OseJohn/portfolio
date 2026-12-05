//! HTTP routing.
//!
//!   GET  /api/health    → service + database status
//!   POST /api/contact   → contact form submissions
//!   /*                  → static frontend (FRONTEND_DIR), 404.html for unknown paths
//!
//! To add an endpoint: create a handler module here and `.route()` it below.

mod contact;
mod health;

use std::time::Duration;

use axum::{
    Router,
    extract::{DefaultBodyLimit, Request},
    http::{HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
};
use tower::ServiceBuilder;
use tower_http::{
    CompressionLevel,
    compression::{
        CompressionLayer, DefaultPredicate, Predicate,
        predicate::NotForContentType,
    },
    cors::{AllowOrigin, CorsLayer},
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};

use crate::{config::Config, error::ApiError, state::AppState};

/// Contact payloads are small; anything bigger than this is rejected (413).
const MAX_BODY_BYTES: usize = 16 * 1024;

pub fn router(state: AppState) -> Router {
    let api = Router::new()
        .route("/health", get(health::health))
        .route("/contact", post(contact::submit))
        .fallback(|| async { ApiError::NotFound })
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES));

    let mut app = Router::new().nest("/api", api);

    // Serve the portfolio itself (index.html, assets/...) from the same server.
    if let Some(dir) = &state.config.frontend_dir {
        let static_files = ServeDir::new(dir)
            .append_index_html_on_directories(true)
            .not_found_service(ServeFile::new(dir.join("404.html"))); // served with status 404
        app = app.fallback_service(static_files);
    }

    let middleware = ServiceBuilder::new()
        .layer(TraceLayer::new_for_http())
        .layer(TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, Duration::from_secs(30)))
        .layer(cors_layer(&state.config))
        .layer(middleware::from_fn(cache_headers))
        // Brotli/gzip at a fast level (4): ~70% smaller text files for ~1 ms of CPU.
        // Fonts and images are already compressed, so they're skipped.
        .layer(
            CompressionLayer::new()
                .quality(CompressionLevel::Precise(4))
                .compress_when(
                    DefaultPredicate::new()
                        .and(NotForContentType::const_new("font/"))
                        .and(NotForContentType::const_new("application/pdf")),
                ),
        )
        // Basic security headers for every response
        .layer(SetResponseHeaderLayer::if_not_present(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::if_not_present(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ));

    app.layer(middleware).with_state(state)
}

/// Browser caching. Repeat visits load almost nothing from the server:
///   fonts            → cached 1 year (they never change)
///   images, PDF      → cached 1 day
///   HTML / CSS / JS  → `no-cache`: the browser keeps a copy but asks first;
///                      unchanged files get a tiny "304 Not Modified" answer,
///                      so your edits still show up on the next reload
///   /api/*           → never cached
async fn cache_headers(req: Request, next: Next) -> Response {
    let path = req.uri().path().to_owned();
    let mut response = next.run(req).await;

    let status = response.status();
    if (status.is_success() || status == StatusCode::NOT_MODIFIED) && !response.headers().contains_key(header::CACHE_CONTROL) {
        let policy = if path.starts_with("/api/") {
            "no-store"
        } else {
            match path.rsplit_once('.').map(|(_, ext)| ext.to_ascii_lowercase()).as_deref() {
                Some("woff2" | "woff" | "ttf") => "public, max-age=31536000, immutable",
                Some("svg" | "png" | "jpg" | "jpeg" | "webp" | "avif" | "gif" | "ico" | "pdf") => "public, max-age=86400",
                _ => "no-cache",
            }
        };
        response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(policy));
    }
    response
}

/// CORS for when the frontend is hosted on a different origin than the API
/// (e.g. Netlify + API on a VPS, or VS Code Live Server in development).
fn cors_layer(config: &Config) -> CorsLayer {
    let origin = if config.cors_allowed_origins.iter().any(|o| o == "*") {
        AllowOrigin::any()
    } else {
        AllowOrigin::list(config.cors_allowed_origins.iter().filter_map(|o| HeaderValue::from_str(o).ok()))
    };
    CorsLayer::new()
        .allow_origin(origin)
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::ACCEPT])
        .max_age(Duration::from_secs(3600))
}
