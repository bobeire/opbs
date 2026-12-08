import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  emailConfigured,
  sendEmailNotification,
  sendTestEmail
} from '../../src/main/utils/email-notify';
import type { EmailNotificationSettings } from '../../src/main/utils/settings-manager';

const { sendMailMock, createTransportMock } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return { sendMailMock: sendMail, createTransportMock: createTransport };
});

vi.mock('nodemailer', () => ({
  default: { createTransport: createTransportMock }
}));

const settings = (overrides: Partial<EmailNotificationSettings> = {}): EmailNotificationSettings => ({
  enabled: true,
  smtpHost: 'smtp.example.com',
  smtpPort: 587,
  secure: false,
  username: 'user@example.com',
  password: 'secret',
  from: 'opbs@example.com',
  to: 'admin@example.com',
  ...overrides
});

describe('email notifications', () => {
  beforeEach(() => {
    sendMailMock.mockReset();
    sendMailMock.mockResolvedValue(undefined);
    createTransportMock.mockClear();
  });

  it('is configured only when enabled and addressable', () => {
    expect(emailConfigured(settings())).toBe(true);
    expect(emailConfigured(undefined)).toBe(false);
    expect(emailConfigured(settings({ enabled: false }))).toBe(false);
    expect(emailConfigured(settings({ smtpHost: ' ' }))).toBe(false);
    expect(emailConfigured(settings({ to: '' }))).toBe(false);
    expect(emailConfigured(settings({ from: '', username: '' }))).toBe(false);
  });

  it('does not touch the network when email is not configured', async () => {
    await sendEmailNotification(settings({ enabled: false }), {
      title: 'OPBS backup completed',
      body: 'ok',
      severity: 'success'
    });
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('sends the notification with its title and body', async () => {
    await sendEmailNotification(settings(), {
      title: 'OPBS backup completed',
      body: 'Backup completed - 12 MB written.',
      severity: 'success'
    });

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'smtp.example.com', port: 587, secure: false })
    );
    expect(sendMailMock).toHaveBeenCalledWith({
      from: 'opbs@example.com',
      to: 'admin@example.com',
      subject: 'OPBS backup completed',
      text: 'Backup completed - 12 MB written.'
    });
  });

  it('never throws when the mail server rejects the message', async () => {
    sendMailMock.mockRejectedValue(new Error('connection refused'));
    await expect(
      sendEmailNotification(settings(), { title: 't', body: 'b', severity: 'error' })
    ).resolves.toBeUndefined();
  });

  it('validates a test email before connecting', async () => {
    expect(await sendTestEmail(undefined)).toEqual({
      ok: false,
      error: 'SMTP host is required'
    });
    expect(await sendTestEmail(settings({ smtpHost: '' }))).toEqual({
      ok: false,
      error: 'SMTP host is required'
    });
    expect(await sendTestEmail(settings({ to: '' }))).toEqual({
      ok: false,
      error: 'Recipient address is required'
    });
    expect(await sendTestEmail(settings({ from: '', username: '' }))).toEqual({
      ok: false,
      error: 'Sender address is required'
    });
    expect(createTransportMock).not.toHaveBeenCalled();
  });

  it('reports a successful test email', async () => {
    expect(await sendTestEmail(settings())).toEqual({ ok: true });
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'OPBS test email', to: 'admin@example.com' })
    );
  });

  it('reports the SMTP error from a failed test email', async () => {
    sendMailMock.mockRejectedValue(new Error('535 authentication failed'));
    expect(await sendTestEmail(settings())).toEqual({ ok: false, error: '535 authentication failed' });
  });
});
