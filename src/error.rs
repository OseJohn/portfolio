//! API error type.
//!
//! Every handler returns `Result<_, ApiError>`. Each variant maps to an HTTP
//! status and a consistent JSON body the frontend understands:
//!
//! ```json
//! { "success": false, "message": "Human-readable summary", "errors": { "email": "..." } }
//! ```

use std::collections::BTreeMap;

use axum::{
    Json,
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Serialize;

/// Field name → error message (e.g. `"email" → "Please enter a valid email address."`).
pub type FieldErrors = BTreeMap<&'static str, String>;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    /// 422 — one or more form fields failed validation.
    #[error("validation failed")]
    Validation(FieldErrors),

    /// 400 — the body wasn't valid JSON / had the wrong shape.
    #[error("bad request: {0}")]
    BadRequest(String),

    /// 429 — too many submissions from this IP.
    #[error("rate limited")]
    RateLimited { retry_after_secs: u64 },

    /// 404 — unknown API route.
    #[error("not found")]
    NotFound,

    /// 500 — something broke on our side. Details are logged, never sent to the client.
    #[error("internal error: {0}")]
    Internal(String),
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    success: bool,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    errors: Option<&'a FieldErrors>,
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, message, errors) = match &self {
            ApiError::Validation(fields) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "Please fix the highlighted fields and try again.",
                Some(fields),
            ),
            ApiError::BadRequest(_) => (
                StatusCode::BAD_REQUEST,
                "The request couldn't be understood. Please refresh the page and try again.",
                None,
            ),
            ApiError::RateLimited { .. } => (
                StatusCode::TOO_MANY_REQUESTS,
                "You've sent several messages in a short time. Please wait a few minutes before trying again.",
                None,
            ),
            ApiError::NotFound => (StatusCode::NOT_FOUND, "This API endpoint doesn't exist.", None),
            ApiError::Internal(detail) => {
                tracing::error!(%detail, "internal server error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Something went wrong on our side. Please try again later.",
                    None,
                )
            }
        };

        let mut response = (status, Json(ErrorBody { success: false, message, errors })).into_response();
        if let ApiError::RateLimited { retry_after_secs } = self {
            if let Ok(value) = HeaderValue::from_str(&retry_after_secs.to_string()) {
                response.headers_mut().insert(header::RETRY_AFTER, value);
            }
        }
        response
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        ApiError::Internal(format!("database: {err}"))
    }
}
