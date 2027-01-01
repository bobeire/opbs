import { useState, useEffect, useCallback, useRef } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';

interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'update';
  title: string;
  body: string;
  /** Optional click action; plain toasts dismiss on click. */
  action?: 'install' | 'open-release';
  version?: string;
}

interface UpdateStatus {
  status: string;
  version?: string;
  message?: string;
  manual?: boolean;
  url?: string;
}

/** Payload of the 'activity' event (subset of ActivityEvent in main's scheduler, as used here). */
interface ActivityEvent {
  kind: 'success' | 'failure';
  title: string;
  body: string;
}

let nextId = 1;

function ToastHost() {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const show = useCallback(
    (toast: Omit<Toast, 'id'>) => {
      const id = nextId++;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      // 'update' toasts must stay until the user acts on them — an earlier
      // setTimeout(..., 0) dismissed them instantly, making the updater look
      // dead even when an update had been downloaded.
      if (toast.kind !== 'update') {
        timers.current.set(id, setTimeout(() => dismiss(id), 6000));
      }
    },
    [dismiss]
  );

  useEffect(() => {
    const offActivity = window.electronAPI.onActivity((ev: ActivityEvent) => {
      show({
        kind: ev.kind === 'success' ? 'success' : 'error',
        title: ev.title,
        body: ev.body
      });
    });
    const offUpdate = window.electronAPI.onUpdateStatus((status: UpdateStatus) => {
      switch (status.status) {
        case 'checking':
          // Only for explicit "Check for updates" clicks, not startup checks.
          if (status.manual) {
            show({ kind: 'info', title: t('toast.checking.title'), body: t('toast.checking.body') });
          }
          break;
        case 'available':
          show({
            kind: 'info',
            title: t('toast.available.title', { version: status.version ?? '' }),
            body: t('toast.available.body')
          });
          break;
        case 'portable-available':
          // Portable copies never install updates; clicking opens the release
          // page where the new portable build can be downloaded.
          show({
            kind: 'info',
            title: t('toast.available.title', { version: status.version ?? '' }),
            body: t('toast.available.portableBody'),
            action: 'open-release',
            version: status.version
          });
          break;
        case 'not-available':
          if (status.manual) {
            show({
              kind: 'info',
              title: t('toast.upToDate.title'),
              body: t('toast.upToDate.body', { version: status.version ?? '' })
            });
          }
          break;
        case 'downloaded':
          show({
            kind: 'update',
            title: t('toast.downloaded.title'),
            body: t('toast.downloaded.body', { version: status.version ?? '' }),
            action: 'install'
          });
          break;
        case 'error':
          show({
            kind: 'error',
            title: t('toast.error.title'),
            body: status.message || t('toast.error.body')
          });
          break;
      }
    });
    return () => {
      offActivity();
      offUpdate();
    };
  }, [show, t]);

  const kit = (kind: Toast['kind']): string => {
    switch (kind) {
      case 'success': return 'toast-success';
      case 'error': return 'toast-error';
      case 'update': return 'toast-update';
      default: return 'toast-info';
    }
  };

  const activate = (toast: Toast): void => {
    if (toast.action === 'install') {
      void window.electronAPI.installUpdate();
      return;
    }
    if (toast.action === 'open-release') {
      void window.electronAPI.openUpdatePage(toast.version);
    }
    dismiss(toast.id);
  };

  return (
    <div className="toast-host">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${kit(toast.kind)}`} onClick={() => activate(toast)}>
          <div className="toast-title">{toast.title}</div>
          <div className="toast-body">{toast.body}</div>
          <button className="toast-close" onClick={(e) => { e.stopPropagation(); dismiss(toast.id); }}>
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

export default ToastHost;