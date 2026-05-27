import { createTransport, type Transporter } from "nodemailer";
import { logger } from "../lib/logger.js";

// ─────────────────────────────────────────────────────────────────────────────
// Config — read from env at call time so changes take effect without restart
// ─────────────────────────────────────────────────────────────────────────────
function getConfig() {
  return {
    resendApiKey: process.env["RESEND_API_KEY"],
    smtpHost: process.env["SMTP_HOST"],
    smtpPort: parseInt(process.env["SMTP_PORT"] ?? "587"),
    smtpUser: process.env["SMTP_USER"],
    smtpPass: process.env["SMTP_PASS"],
    smtpFrom: process.env["SMTP_FROM"] ?? process.env["SMTP_USER"] ?? "noreply@termuxhost.local",
    appName: process.env["APP_NAME"] ?? "TermuxHost",
    appUrl: process.env["APP_URL"] ?? "http://localhost",
  };
}

function isEmailConfigured(): boolean {
  const cfg = getConfig();
  return Boolean(cfg.resendApiKey || cfg.smtpHost);
}

function createTransporter(): Transporter | null {
  const cfg = getConfig();

  if (cfg.resendApiKey) {
    // Resend SMTP bridge
    return createTransport({
      host: "smtp.resend.com",
      port: 465,
      secure: true,
      auth: { user: "resend", pass: cfg.resendApiKey },
    });
  }

  if (cfg.smtpHost) {
    return createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpPort === 465,
      auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
    });
  }

  return null;
}

export interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendEmail(opts: EmailOptions): Promise<boolean> {
  const cfg = getConfig();
  const transporter = createTransporter();

  if (!transporter) {
    logger.warn({ to: opts.to, subject: opts.subject }, "Email not configured — skipping send");
    return false;
  }

  try {
    await transporter.sendMail({
      from: `"${cfg.appName}" <${cfg.smtpFrom}>`,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
    });
    logger.info({ to: opts.to, subject: opts.subject }, "Email sent");
    return true;
  } catch (err) {
    logger.error({ err, to: opts.to }, "Failed to send email");
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Email templates
// ─────────────────────────────────────────────────────────────────────────────
function baseTemplate(title: string, body: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: 'Courier New', monospace; background: #0d0d0d; color: #e0e0e0; margin: 0; padding: 0; }
    .container { max-width: 560px; margin: 40px auto; background: #1a1a1a; border: 1px solid #00cc6640; border-radius: 8px; overflow: hidden; }
    .header { background: #111; padding: 24px 32px; border-bottom: 2px solid #00cc66; }
    .header h1 { margin: 0; color: #00cc66; font-size: 20px; letter-spacing: 2px; }
    .body { padding: 32px; }
    .code { background: #0d0d0d; border: 1px solid #00cc6640; border-radius: 6px; padding: 20px; text-align: center; font-size: 32px; letter-spacing: 8px; color: #00cc66; font-weight: bold; margin: 24px 0; }
    .btn { display: inline-block; background: #00cc66; color: #000; padding: 12px 32px; border-radius: 6px; text-decoration: none; font-weight: bold; letter-spacing: 1px; margin: 16px 0; }
    .footer { padding: 16px 32px; border-top: 1px solid #333; font-size: 12px; color: #666; }
    p { line-height: 1.6; color: #ccc; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header"><h1>⟩ TermuxHost</h1></div>
    <div class="body">
      <h2 style="color:#00cc66;margin-top:0">${title}</h2>
      ${body}
    </div>
    <div class="footer">This email was sent by TermuxHost. If you didn't request this, ignore this email.</div>
  </div>
</body>
</html>`;
}

export async function sendVerificationEmail(
  to: string,
  username: string,
  code: string
): Promise<boolean> {
  const cfg = getConfig();
  const verifyUrl = `${cfg.appUrl}/verify-email?code=${code}`;

  return sendEmail({
    to,
    subject: `[TermuxHost] Verify your email`,
    html: baseTemplate(
      "Verify your email",
      `<p>Hey <strong>${username}</strong>, welcome to TermuxHost!</p>
       <p>Enter this code to verify your email address:</p>
       <div class="code">${code}</div>
       <p>Or click the button below:</p>
       <a class="btn" href="${verifyUrl}">Verify Email</a>
       <p style="color:#666;font-size:13px">This code expires in 24 hours.</p>`
    ),
    text: `Welcome to TermuxHost, ${username}!\n\nYour verification code: ${code}\n\nOr visit: ${verifyUrl}\n\nExpires in 24 hours.`,
  });
}

export async function sendPasswordResetEmail(
  to: string,
  username: string,
  code: string
): Promise<boolean> {
  const cfg = getConfig();
  const resetUrl = `${cfg.appUrl}/reset-password?code=${code}`;

  return sendEmail({
    to,
    subject: `[TermuxHost] Password reset`,
    html: baseTemplate(
      "Reset your password",
      `<p>Hey <strong>${username}</strong>,</p>
       <p>You requested a password reset. Use this code:</p>
       <div class="code">${code}</div>
       <p>Or click the button below:</p>
       <a class="btn" href="${resetUrl}">Reset Password</a>
       <p style="color:#666;font-size:13px">This code expires in 1 hour. If you didn't request this, ignore this email.</p>`
    ),
    text: `Password reset requested.\n\nYour reset code: ${code}\n\nOr visit: ${resetUrl}\n\nExpires in 1 hour.`,
  });
}

export { isEmailConfigured };
