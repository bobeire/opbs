import { logger } from './logger';
import { tryNotify, type NotifyPayload } from './notify';
import type { NotificationSettings } from './settings-manager';
import { t } from '../i18n';

export type OperationNotificationKind = 'success' | 'failure';
export type NotifySender = (
  payload: NotifyPayload,
  webhookUrl?: string,
  email?: NotificationSettings['email']
) => Promise<void>;

/** Success/failure toasts use the same toggles as scheduled backup alerts. */
export function shouldNotify(
  settings: NotificationSettings,
  kind: OperationNotificationKind
): boolean {
  if (!settings.enabled) return false;
  return kind === 'success' ? settings.notifyOnSuccess : settings.notifyOnFailure;
}

/**
 * Best-effort completion alert for an interactive operation. Never throws: a
 * desktop/webhook notification must not turn a completed backup into a failure.
 */
export async function notifyOperationResult(
  settings: NotificationSettings,
  kind: OperationNotificationKind,
  title: string,
  body: string,
  send: NotifySender = tryNotify
): Promise<void> {
  if (!shouldNotify(settings, kind)) return;
  try {
    await send(
      { title, body, severity: kind === 'success' ? 'success' : 'error' },
      settings.webhookUrl || '',
      settings.email
    );
  } catch (err) {
    logger.warn(`Operation notification failed: ${err instanceof Error ? err.message : err}`);
  }
}

/** Result-object IPC handlers report failures in-band instead of throwing. */
export function failureMessageFromResult(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined;
  const candidate = result as { ok?: unknown; error?: unknown };
  if (candidate.ok !== false) return undefined;
  return typeof candidate.error === 'string' && candidate.error.trim()
    ? candidate.error
    : t('main.notify.unknownError');
}

export function formatNotificationBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Keep long engine error text usable in a desktop toast. */
export function clipForNotification(text: string, max = 400): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(0, max - 1))}…`;
}
