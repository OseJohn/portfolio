//! Email delivery over SMTP (Lettre).
//!
//! - `send_notification` → emails YOU every new inquiry (plain-text + HTML).
//!   Reply-To is the visitor, so hitting "Reply" in your mail app answers them.
//! - `send_auto_reply`   → optional "thanks, I got your message" to the visitor
//!   (enable with SEND_AUTO_REPLY=true).
//!
//! To restyle the email, edit `notification_html` below (inline CSS only —
//! most email clients ignore <style> blocks).

use std::time::Duration;

use lettre::{
    Address, AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, MultiPart},
    transport::smtp::authentication::Credentials,
};

use crate::{
    config::{MailConfig, SmtpConfig, SmtpSecurity},
    models::ContactMessage,
};

#[derive(Debug, thiserror::Error)]
pub enum MailerError {
    #[error("invalid email address `{address}`: {source}")]
    Address { address: String, source: lettre::address::AddressError },
    #[error("could not build email: {0}")]
    Build(#[from] lettre::error::Error),
    #[error("SMTP error: {0}")]
    Smtp(#[from] lettre::transport::smtp::Error),
}

pub struct Mailer {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
    to: Mailbox,
    owner_name: String,
    send_auto_reply: bool,
}

impl Mailer {
    pub fn new(smtp: &SmtpConfig, mail: &MailConfig) -> Result<Self, MailerError> {
        let builder = match smtp.security {
            SmtpSecurity::Tls => AsyncSmtpTransport::<Tokio1Executor>::relay(&smtp.host)?,
            SmtpSecurity::StartTls => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&smtp.host)?,
            SmtpSecurity::None => AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&smtp.host),
        };
        let mut builder = builder.port(smtp.port).timeout(Some(Duration::from_secs(20)));
        if let (Some(user), Some(pass)) = (&smtp.username, &smtp.password) {
            builder = builder.credentials(Credentials::new(user.clone(), pass.clone()));
        }

        Ok(Self {
            transport: builder.build(),
            from: Mailbox::new(Some(mail.from_name.clone()), parse_address(&mail.from)?),
            to: Mailbox::new(Some(mail.owner_name.clone()), parse_address(&mail.to)?),
            owner_name: mail.owner_name.clone(),
            send_auto_reply: mail.send_auto_reply,
        })
    }

    /// Opens a connection and authenticates — used once at startup so a wrong
    /// password shows up in the logs immediately rather than on the first message.
    pub async fn test_connection(&self) -> Result<bool, MailerError> {
        Ok(self.transport.test_connection().await?)
    }

    pub fn auto_reply_enabled(&self) -> bool {
        self.send_auto_reply
    }

    /// Emails a new inquiry to the portfolio owner.
    pub async fn send_notification(&self, msg: &ContactMessage) -> Result<(), MailerError> {
        let reply_to = Mailbox::new(Some(msg.name.clone()), parse_address(&msg.email)?);
        let subject = format!(
            "📬 New portfolio inquiry: {} — from {}",
            msg.subject.as_deref().unwrap_or("No subject"),
            msg.name
        );

        let email = Message::builder()
            .from(self.from.clone())
            .reply_to(reply_to)
            .to(self.to.clone())
            .subject(subject)
            .multipart(MultiPart::alternative_plain_html(notification_text(msg), notification_html(msg)))?;

        self.transport.send(email).await?;
        Ok(())
    }

    /// Sends the visitor a short acknowledgement (only if SEND_AUTO_REPLY=true).
    pub async fn send_auto_reply(&self, msg: &ContactMessage) -> Result<(), MailerError> {
        let first_name = msg.name.split_whitespace().next().unwrap_or(&msg.name);
        let text = format!(
            "Hi {first_name},\n\n\
             Thanks for reaching out through my portfolio! I've received your message and \
             will get back to you within 24 hours.\n\n\
             For reference, here's what you sent:\n\n{}\n\n\
             Best regards,\n{}\n",
            quote(&msg.message),
            self.owner_name
        );

        let email = Message::builder()
            .from(self.from.clone())
            .reply_to(self.to.clone())
            .to(Mailbox::new(Some(msg.name.clone()), parse_address(&msg.email)?))
            .subject(format!("Thanks for your message, {first_name}!"))
            .body(text)?;

        self.transport.send(email).await?;
        Ok(())
    }
}

fn parse_address(raw: &str) -> Result<Address, MailerError> {
    raw.parse::<Address>().map_err(|source| MailerError::Address { address: raw.to_string(), source })
}

/// Prefixes every line with "> " like a classic email quote.
fn quote(text: &str) -> String {
    text.lines().map(|l| format!("> {l}")).collect::<Vec<_>>().join("\n")
}

/// Escapes user input before it goes into HTML — never skip this.
fn escape_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

// ── Email templates ──────────────────────────────────────────────────────────

fn notification_text(msg: &ContactMessage) -> String {
    format!(
        "New message from your portfolio contact form\n\
         ============================================\n\n\
         Name:     {}\n\
         Email:    {}\n\
         Subject:  {}\n\
         Budget:   {}\n\
         Received: {}\n\
         ID:       {}\n\n\
         Message:\n\
         --------\n\
         {}\n\n\
         — Reply to this email to answer {} directly.\n",
        msg.name,
        msg.email,
        msg.subject.as_deref().unwrap_or("—"),
        msg.budget.as_deref().unwrap_or("—"),
        msg.created_at.format("%A, %B %-d %Y at %H:%M UTC"),
        msg.id,
        msg.message,
        msg.name,
    )
}

fn notification_html(msg: &ContactMessage) -> String {
    let row = |label: &str, value: &str| {
        format!(
            r#"<tr><td style="padding:10px 0;color:#8b93b0;font-size:13px;width:110px;vertical-align:top;">{label}</td>
               <td style="padding:10px 0;color:#e8ebf7;font-size:15px;">{value}</td></tr>"#
        )
    };
    let email = escape_html(&msg.email);

    format!(
        r#"<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#05060f;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#05060f;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#0d1024;border:1px solid #1e2340;border-radius:16px;overflow:hidden;">
        <tr><td style="height:4px;background:linear-gradient(90deg,#22d3ee,#8b5cf6,#ec4899);"></td></tr>
        <tr><td style="padding:32px 32px 8px;">
          <p style="margin:0;color:#22d3ee;font-family:monospace;font-size:12px;letter-spacing:2px;text-transform:uppercase;">New inquiry</p>
          <h1 style="margin:8px 0 0;color:#ffffff;font-size:24px;line-height:1.3;">{subject}</h1>
        </td></tr>
        <tr><td style="padding:16px 32px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #1e2340;border-bottom:1px solid #1e2340;">
            {name_row}
            {email_row}
            {budget_row}
            {date_row}
          </table>
        </td></tr>
        <tr><td style="padding:8px 32px 24px;">
          <p style="margin:0 0 10px;color:#8b93b0;font-size:13px;">Message</p>
          <div style="padding:18px 20px;background:#080a18;border:1px solid #1e2340;border-radius:12px;color:#e8ebf7;font-size:15px;line-height:1.7;">{message}</div>
        </td></tr>
        <tr><td style="padding:0 32px 32px;">
          <a href="mailto:{email}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#22d3ee;color:#05060f;font-weight:600;font-size:14px;text-decoration:none;">Reply to {first_name}</a>
        </td></tr>
        <tr><td style="padding:16px 32px;background:#080a18;color:#5d6585;font-size:12px;">
          Sent by your portfolio contact form · Message ID {id}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>"#,
        subject = escape_html(msg.subject.as_deref().unwrap_or("New message from your portfolio")),
        name_row = row("From", &escape_html(&msg.name)),
        email_row = row("Email", &format!(r#"<a href="mailto:{email}" style="color:#22d3ee;">{email}</a>"#)),
        budget_row = row("Budget", &escape_html(msg.budget.as_deref().unwrap_or("—"))),
        date_row = row("Received", &msg.created_at.format("%b %-d, %Y · %H:%M UTC").to_string()),
        message = escape_html(&msg.message).replace('\n', "<br>"),
        first_name = escape_html(msg.name.split_whitespace().next().unwrap_or(&msg.name)),
        id = msg.id,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_template_escapes_user_input() {
        let msg = ContactMessage {
            id: uuid::Uuid::nil(),
            name: "<script>alert(1)</script>".into(),
            email: "a@example.com".into(),
            subject: Some("\"quoted\" & <b>bold</b>".into()),
            budget: None,
            message: "line one\n<img src=x onerror=alert(1)>".into(),
            created_at: chrono::Utc::now(),
        };
        let html = notification_html(&msg);
        assert!(!html.contains("<script>"));
        assert!(!html.contains("<img src=x"));
        assert!(html.contains("&lt;script&gt;"));
        assert!(html.contains("line one<br>"));
    }
}
