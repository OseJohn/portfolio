//! Data models and validation for the contact form.
//!
//! Validation rules here are the source of truth. The frontend mirrors them
//! (frontend/assets/js/main.js → initContactForm) for instant feedback, so if
//! you change a limit here, change it there too — and in the SQL migration
//! if it affects a column size.

use chrono::{DateTime, Utc};
use lettre::Address;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::FieldErrors;

// ── Limits (characters, not bytes) ───────────────────────────────────────────
pub const NAME_MIN: usize = 2;
pub const NAME_MAX: usize = 100;
pub const EMAIL_MAX: usize = 254;
pub const SUBJECT_MAX: usize = 150;
pub const BUDGET_MAX: usize = 50;
pub const MESSAGE_MIN: usize = 10;
pub const MESSAGE_MAX: usize = 5000;

/// JSON body sent by the contact form. Every field defaults to empty so a
/// missing field produces a friendly validation error instead of a 400.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
pub struct ContactRequest {
    pub name: String,
    pub email: String,
    pub subject: Option<String>,
    pub budget: Option<String>,
    pub message: String,
    /// Honeypot. Hidden from humans; if a bot fills it in we silently drop the message.
    pub website: Option<String>,
}

/// A submission that passed validation — trimmed and normalised.
#[derive(Debug, Clone)]
pub struct ValidContact {
    pub name: String,
    pub email: String,
    pub subject: Option<String>,
    pub budget: Option<String>,
    pub message: String,
}

/// A stored message, as read back from PostgreSQL.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct ContactMessage {
    pub id: Uuid,
    pub name: String,
    pub email: String,
    pub subject: Option<String>,
    pub budget: Option<String>,
    pub message: String,
    pub created_at: DateTime<Utc>,
}

/// Success response returned to the browser.
#[derive(Debug, Serialize)]
pub struct ContactResponse {
    pub success: bool,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<Uuid>,
}

impl ContactRequest {
    /// True when the honeypot field was filled in (almost certainly a bot).
    pub fn is_spam(&self) -> bool {
        self.website.as_deref().is_some_and(|v| !v.trim().is_empty())
    }

    /// Validates and normalises the submission, collecting *all* field errors
    /// so the visitor can fix everything in one go.
    pub fn validate(self) -> Result<ValidContact, FieldErrors> {
        let mut errors = FieldErrors::new();

        // Name — single line, 2..=100 chars
        let name = collapse_spaces(&self.name);
        let name_len = name.chars().count();
        if name_len < NAME_MIN {
            errors.insert("name", format!("Please enter your name (at least {NAME_MIN} characters)."));
        } else if name_len > NAME_MAX {
            errors.insert("name", format!("Name must be {NAME_MAX} characters or less."));
        } else if has_control_chars(&name) {
            errors.insert("name", "Name contains invalid characters.".into());
        }

        // Email — must parse as a real mailbox and have a dotted domain
        let email = self.email.trim().to_string();
        if email.is_empty() {
            errors.insert("email", "Please enter your email address.".into());
        } else if email.chars().count() > EMAIL_MAX || !is_valid_email(&email) {
            errors.insert("email", "Please enter a valid email address.".into());
        }

        // Subject — optional, single line
        let subject = self.subject.as_deref().map(collapse_spaces).filter(|s| !s.is_empty());
        if let Some(s) = &subject {
            if s.chars().count() > SUBJECT_MAX {
                errors.insert("subject", format!("Subject must be {SUBJECT_MAX} characters or less."));
            } else if has_control_chars(s) {
                errors.insert("subject", "Subject contains invalid characters.".into());
            }
        }

        // Budget — optional, short free text from the <select>
        let budget = self.budget.as_deref().map(collapse_spaces).filter(|s| !s.is_empty());
        if let Some(b) = &budget {
            if b.chars().count() > BUDGET_MAX || has_control_chars(b) {
                errors.insert("budget", "Please choose a budget from the list.".into());
            }
        }

        // Message — multi-line, 10..=5000 chars
        let message = clean_multiline(&self.message);
        let message_len = message.chars().count();
        if message_len < MESSAGE_MIN {
            errors.insert("message", format!("Your message should be at least {MESSAGE_MIN} characters."));
        } else if message_len > MESSAGE_MAX {
            errors.insert("message", format!("Message must be {MESSAGE_MAX} characters or less."));
        }

        if errors.is_empty() {
            Ok(ValidContact { name, email, subject, budget, message })
        } else {
            Err(errors)
        }
    }
}

// ── helpers ──────────────────────────────────────────────────────────────────

/// Trims and collapses runs of whitespace into single spaces ("  John   A " → "John A").
fn collapse_spaces(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Any control character (newlines, NUL, escape codes...). Single-line fields
/// must not contain these — it also blocks email header injection attempts.
fn has_control_chars(s: &str) -> bool {
    s.chars().any(char::is_control)
}

/// Normalises line endings and strips control characters except newlines/tabs.
fn clean_multiline(s: &str) -> String {
    s.replace("\r\n", "\n")
        .replace('\r', "\n")
        .chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\t')
        .collect::<String>()
        .trim()
        .to_string()
}

fn is_valid_email(email: &str) -> bool {
    email.parse::<Address>().is_ok_and(|addr| {
        let domain = addr.domain();
        domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.')
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn valid_request() -> ContactRequest {
        ContactRequest {
            name: "  Ada   Lovelace ".into(),
            email: "ada@example.com".into(),
            subject: Some("Project inquiry".into()),
            budget: Some("".into()),
            message: "Hello! I'd love to work with you.\r\nThanks.".into(),
            website: None,
        }
    }

    #[test]
    fn accepts_and_normalises_valid_input() {
        let v = valid_request().validate().expect("should be valid");
        assert_eq!(v.name, "Ada Lovelace");
        assert_eq!(v.budget, None);
        assert!(v.message.contains("you.\nThanks"));
    }

    #[test]
    fn reports_every_invalid_field() {
        let req = ContactRequest { name: "A".into(), email: "nope".into(), message: "short".into(), ..Default::default() };
        let errors = req.validate().unwrap_err();
        assert!(errors.contains_key("name"));
        assert!(errors.contains_key("email"));
        assert!(errors.contains_key("message"));
    }

    #[test]
    fn rejects_header_injection_in_subject() {
        let mut req = valid_request();
        req.subject = Some("Hi\u{0}Bcc: victim@example.com".into());
        assert!(req.validate().unwrap_err().contains_key("subject"));
    }

    #[test]
    fn rejects_email_without_dotted_domain() {
        let mut req = valid_request();
        req.email = "user@localhost".into();
        assert!(req.validate().unwrap_err().contains_key("email"));
    }

    #[test]
    fn honeypot_detection() {
        let mut req = valid_request();
        assert!(!req.is_spam());
        req.website = Some("http://spam.example".into());
        assert!(req.is_spam());
    }
}
