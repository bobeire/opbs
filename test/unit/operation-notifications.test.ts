import { describe, expect, it, vi } from 'vitest';
import {
  clipForNotification,
  failureMessageFromResult,
  formatNotificationBytes,
  notifyOperationResult,
  shouldNotify,
  type NotifySender
} from '../../src/main/utils/operation-notify';
import type { NotificationSettings } from '../../src/main/utils/settings-manager';

const enabled: NotificationSettings = {
  enabled: true,
  webhookUrl: 'https://example.test/hook',
  notifyOnFailure: true,
  notifyOnSuccess: true,
  email: {
    enabled: false,
    smtpHost: '',
    smtpPort: 587,
    secure: false,
    username: '',
    password: '',
    from: '',
    to: ''
  }
};

describe('interactive operation notifications', () => {
  it('honors the existing notification toggles', () => {
    expect(shouldNotify(enabled, 'success')).toBe(true);
    expect(shouldNotify(enabled, 'failure')).toBe(true);
    expect(shouldNotify({ ...enabled, enabled: false }, 'success')).toBe(false);
    expect(shouldNotify({ ...enabled, notifyOnSuccess: false }, 'success')).toBe(false);
    expect(shouldNotify({ ...enabled, notifyOnFailure: false }, 'failure')).toBe(false);
  });

  it('sends severity and webhook URL for allowed completions', async () => {
    const send = vi.fn<NotifySender>().mockResolvedValue(undefined);

    await notifyOperationResult(
      enabled,
      'success',
      'OPBS backup completed',
      'Backup completed — 1.5 MB written.',
      send
    );

    expect(send).toHaveBeenCalledWith(
      {
        title: 'OPBS backup completed',
        body: 'Backup completed — 1.5 MB written.',
        severity: 'success'
      },
      'https://example.test/hook',
      enabled.email
    );
  });

  it('does not call the sender when the matching toggle is off', async () => {
    const send = vi.fn<NotifySender>().mockResolvedValue(undefined);

    await notifyOperationResult(
      { ...enabled, notifyOnFailure: false },
      'failure',
      'OPBS restore failed',
      'Disk busy',
      send
    );

    expect(send).not.toHaveBeenCalled();
  });

  it('never rejects the operation when notification delivery fails', async () => {
    const send = vi.fn<NotifySender>().mockRejectedValue(new Error('toast unavailable'));

    await expect(
      notifyOperationResult(enabled, 'failure', 'OPBS backup failed', 'Disk busy', send)
    ).resolves.toBeUndefined();
  });

  it('extracts in-band failures from result-object IPC handlers', () => {
    expect(failureMessageFromResult({ ok: false, error: 'Bad image' })).toBe('Bad image');
    expect(failureMessageFromResult({ ok: false })).toBe('Unknown error');
    expect(failureMessageFromResult({ ok: true })).toBeUndefined();
    expect(failureMessageFromResult(undefined)).toBeUndefined();
  });

  it('formats and clips notification text', () => {
    expect(formatNotificationBytes(0)).toBe('0 MB');
    expect(formatNotificationBytes(1024 * 1024 * 1.5)).toBe('1.5 MB');
    expect(clipForNotification('  a\n  b ')).toBe('a b');
    expect(clipForNotification('x'.repeat(500), 10)).toBe('xxxxxxxxx…');
  });
});
