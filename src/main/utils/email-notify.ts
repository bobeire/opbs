import nodemailer from 'nodemailer';
import { logger } from './logger';
import type { EmailNotificationSettings } from './settings-manager';
import type { NotifyPayload } from './notify';

/** True when email is switched on and has the minimum fields to deliver. */
export function emailConfigured(email?: EmailNotificationSettings | null): boolean {
  return Boolean(
    email?.enabled &&
      String(email.smtpHost ?? '').trim() &&
      String(email.to ?? '').trim() &&
      (String(email.from ?? '').trim() || String(email.username ?? '').trim())
  );
}

/**
 * IPC input is arbitrary JSON: fill the shape and coerce every field before
 * using it (a missing host must be an error message, not a TypeError).
 */
function normalizeEmail(raw: Partial<EmailNotificationSettings> | undefined): EmailNotificationSettings {
  return {
    enabled: Boolean(raw?.enabled),
    smtpHost: String(raw?.smtpHost ?? '').trim(),
    smtpPort: Number(raw?.smtpPort) || 587,
    secure: Boolean(raw?.secure),
    username: String(raw?.username ?? ''),
    password: String(raw?.password ?? ''),
    from: String(raw?.from ?? '').trim(),
    to: String(raw?.to ?? '').trim()
  };
}

function transportFor(email: EmailNotificationSettings) {
  const auth =
    email.username.trim() || email.password
      ? { user: email.username.trim(), pass: email.password }
      : undefined;
  return nodemailer.createTransport({
    host: email.smtpHost.trim(),
    port: Number(email.smtpPort) || 587,
    // `secure: true` is implicit TLS (usually 465). With false, nodemailer
    // upgrades via STARTTLS when the server offers it.
    secure: Boolean(email.secure),
    auth
  });
}

function fromAddress(email: EmailNotificationSettings): string {
  return email.from.trim() || email.username.trim();
}

/**
 * Best-effort email delivery of a notification. Never throws: a mail server
 * being down must not turn a completed backup into a failure.
 */
export async function sendEmailNotification(
  email: EmailNotificationSettings | undefined,
  payload: NotifyPayload
): Promise<void> {
  if (!emailConfigured(email) || !email) return;
  try {
    await transportFor(email).sendMail({
      from: fromAddress(email),
      to: email.to.trim(),
      subject: payload.title,
      text: payload.body
    });
  } catch (error) {
    logger.warn(`Email notification failed: ${error instanceof Error ? error.message : error}`);
  }
}

/** Deliver a real message so the Settings page can prove the configuration. */
export async function sendTestEmail(
  rawEmail: Partial<EmailNotificationSettings> | undefined
): Promise<{ ok: boolean; error?: string }> {
  const email = normalizeEmail(rawEmail);
  if (!email.smtpHost) return { ok: false, error: 'SMTP host is required' };
  if (!email.to) return { ok: false, error: 'Recipient address is required' };
  if (!fromAddress(email)) return { ok: false, error: 'Sender address is required' };
  try {
    await transportFor(email).sendMail({
      from: fromAddress(email),
      to: email.to.trim(),
      subject: 'OPBS test email',
      text: 'This is a test message from OPBS. Email notifications are working.'
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
