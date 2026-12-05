//! Application configuration.
//!
//! Everything is read from environment variables (a `.env` file in the
//! project root is loaded automatically in development). See
//! `.env.example` for every option with an explanation.

use std::{env, fmt, net::SocketAddr, path::PathBuf, str::FromStr, time::Duration};

/// Fully-parsed configuration, shared (read-only) across the app.
#[derive(Clone, Debug)]
pub struct Config {
    /// Interface + port the HTTP server binds to.
    pub host: String,
    pub port: u16,

    /// Async worker threads (each costs memory; 1–2 is plenty for a portfolio).
    pub worker_threads: usize,

    /// PostgreSQL connection string and pool size.
    pub database_url: String,
    pub database_max_connections: u32,

    /// Folder with the static site (index.html). `None` = API only.
    pub frontend_dir: Option<PathBuf>,

    /// Browser origins allowed to call the API (`*` = any origin).
    pub cors_allowed_origins: Vec<String>,

    /// Read the client IP from `X-Forwarded-For` (only behind a reverse proxy!).
    pub trust_proxy: bool,

    /// Contact-form rate limit: at most `rate_limit_max` submissions per IP per window.
    pub rate_limit_max: usize,
    pub rate_limit_window: Duration,

    /// SMTP server. `None` = messages are stored but not emailed.
    pub smtp: Option<SmtpConfig>,

    /// Who receives / sends the notification emails.
    pub mail: MailConfig,

    /// Failed notification emails are retried up to this many attempts...
    pub email_max_attempts: i32,
    /// ...checking for undelivered messages this often.
    pub email_retry_interval: Duration,
}

/// How to secure the SMTP connection.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SmtpSecurity {
    /// Implicit TLS — usually port 465 (Gmail: smtp.gmail.com:465).
    Tls,
    /// Plain connection upgraded with STARTTLS — usually port 587.
    StartTls,
    /// No encryption — ONLY for local test servers such as Mailpit.
    None,
}

impl FromStr for SmtpSecurity {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.to_ascii_lowercase().as_str() {
            "tls" | "ssl" | "implicit" => Ok(Self::Tls),
            "starttls" => Ok(Self::StartTls),
            "none" | "plain" | "off" => Ok(Self::None),
            other => Err(format!("expected tls, starttls or none, got `{other}`")),
        }
    }
}

#[derive(Clone)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub security: SmtpSecurity,
    pub username: Option<String>,
    pub password: Option<String>,
}

// Custom Debug so the SMTP password never ends up in logs.
impl fmt::Debug for SmtpConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SmtpConfig")
            .field("host", &self.host)
            .field("port", &self.port)
            .field("security", &self.security)
            .field("username", &self.username)
            .field("password", &self.password.as_ref().map(|_| "********"))
            .finish()
    }
}

#[derive(Clone, Debug)]
pub struct MailConfig {
    /// Your inbox — every inquiry is delivered here.
    pub to: String,
    /// Sender address (must be allowed by your SMTP provider; for Gmail use the same account).
    pub from: String,
    /// Display name for the sender, e.g. "Portfolio Contact Form".
    pub from_name: String,
    /// Your name — used in the email greeting and the optional auto-reply signature.
    pub owner_name: String,
    /// Also send the visitor a short "thanks, I got your message" email.
    pub send_auto_reply: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("missing required environment variable `{0}` (see .env.example)")]
    Missing(&'static str),
    #[error("invalid value for `{key}`: {reason}")]
    Invalid { key: &'static str, reason: String },
}

impl Config {
    /// Builds the configuration from the process environment.
    pub fn from_env() -> Result<Self, ConfigError> {
        let smtp = match optional("SMTP_HOST") {
            None => None,
            Some(host) => {
                let security: SmtpSecurity = parse_or("SMTP_SECURITY", SmtpSecurity::Tls)?;
                let default_port = match security {
                    SmtpSecurity::Tls => 465,
                    SmtpSecurity::StartTls => 587,
                    SmtpSecurity::None => 25,
                };
                let username = optional("SMTP_USERNAME");
                let mut password = optional("SMTP_PASSWORD");
                if username.is_some() && password.is_none() {
                    return Err(ConfigError::Missing("SMTP_PASSWORD"));
                }
                // Google shows app passwords as "abcd efgh ijkl mnop" — spaces aren't part of it.
                if host.eq_ignore_ascii_case("smtp.gmail.com") {
                    password = password.map(|p| p.split_whitespace().collect());
                }
                Some(SmtpConfig { port: parse_or("SMTP_PORT", default_port)?, host, security, username, password })
            }
        };

        let mail_to = optional("MAIL_TO");
        if smtp.is_some() && mail_to.is_none() {
            return Err(ConfigError::Missing("MAIL_TO"));
        }
        let mail_to = mail_to.unwrap_or_default();
        let mail_from = optional("MAIL_FROM")
            .or_else(|| smtp.as_ref().and_then(|s| s.username.clone()))
            .unwrap_or_else(|| mail_to.clone());

        let frontend_dir = match optional("FRONTEND_DIR") {
            Some(dir) if dir.eq_ignore_ascii_case("none") => None,
            Some(dir) => Some(PathBuf::from(dir)),
            None => Some(PathBuf::from("frontend")),
        };

        Ok(Self {
            host: optional("HOST").unwrap_or_else(|| "0.0.0.0".into()),
            port: parse_or("PORT", 8080)?,
            worker_threads: parse_or::<usize>("WORKER_THREADS", 2)?.max(1),
            database_url: optional("DATABASE_URL").ok_or(ConfigError::Missing("DATABASE_URL"))?,
            database_max_connections: parse_or("DATABASE_MAX_CONNECTIONS", 5)?,
            frontend_dir,
            cors_allowed_origins: optional("CORS_ALLOWED_ORIGINS")
                .unwrap_or_else(|| "http://localhost:8080,http://127.0.0.1:8080".into())
                .split(',')
                .map(|o| o.trim().trim_end_matches('/').to_string())
                .filter(|o| !o.is_empty())
                .collect(),
            trust_proxy: parse_bool("TRUST_PROXY", false)?,
            rate_limit_max: parse_or("RATE_LIMIT_MAX_REQUESTS", 5)?,
            rate_limit_window: Duration::from_secs(parse_or("RATE_LIMIT_WINDOW_SECS", 900)?),
            smtp,
            mail: MailConfig {
                to: mail_to,
                from: mail_from,
                from_name: optional("MAIL_FROM_NAME").unwrap_or_else(|| "Portfolio Contact Form".into()),
                owner_name: optional("OWNER_NAME").unwrap_or_else(|| "Portfolio Owner".into()),
                send_auto_reply: parse_bool("SEND_AUTO_REPLY", false)?,
            },
            email_max_attempts: parse_or("EMAIL_MAX_ATTEMPTS", 5)?,
            email_retry_interval: Duration::from_secs(parse_or("EMAIL_RETRY_INTERVAL_SECS", 300)?),
        })
    }

    /// The socket address to bind, e.g. `0.0.0.0:8080`.
    pub fn bind_addr(&self) -> Result<SocketAddr, ConfigError> {
        format!("{}:{}", self.host, self.port)
            .parse()
            .map_err(|e| ConfigError::Invalid { key: "HOST/PORT", reason: format!("{e}") })
    }
}

// ── helpers ──────────────────────────────────────────────────────────────────

/// Reads a variable, treating empty / whitespace-only values as unset.
fn optional(key: &str) -> Option<String> {
    env::var(key).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

/// Parses a variable, falling back to `default` when unset.
fn parse_or<T>(key: &'static str, default: T) -> Result<T, ConfigError>
where
    T: FromStr,
    T::Err: fmt::Display,
{
    match optional(key) {
        None => Ok(default),
        Some(raw) => raw.parse().map_err(|e: T::Err| ConfigError::Invalid { key, reason: e.to_string() }),
    }
}

fn parse_bool(key: &'static str, default: bool) -> Result<bool, ConfigError> {
    match optional(key).map(|v| v.to_ascii_lowercase()) {
        None => Ok(default),
        Some(v) if ["1", "true", "yes", "on"].contains(&v.as_str()) => Ok(true),
        Some(v) if ["0", "false", "no", "off"].contains(&v.as_str()) => Ok(false),
        Some(v) => Err(ConfigError::Invalid { key, reason: format!("expected true/false, got `{v}`") }),
    }
}
