//! Business services used by the HTTP handlers.

pub mod email_worker; // background delivery + retries
pub mod mailer;       // SMTP + email templates
pub mod rate_limit;   // per-IP submission limits
