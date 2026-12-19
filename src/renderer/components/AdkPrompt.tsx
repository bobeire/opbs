import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n/I18nProvider';

/**
 * Startup preflight: if the Windows ADK (WinPE component) is not installed,
 * offer to download and silently install it behind a single UAC confirmation.
 */
type Phase = 'checking' | 'missing' | 'installing' | 'installed' | 'dismissed' | 'error';

function AdkPrompt() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>('checking');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    void window.electronAPI
      .getSettings()
      .then((s) => (cancelled || s?.adkPromptDisabled ? null : window.electronAPI.mediaCheck()))
      .then((report) => {
        // null = suppressed by settings; keep the prompt hidden either way.
        if (cancelled || !report) return;
        // Recovery media is a Windows/WinPE feature - nothing to install here.
        if ((report as { supported?: boolean }).supported === false) return;
        setPhase(report.ok ? 'installed' : 'missing');
      })
      .catch(() => {
        // Same as before: a failed check leaves the prompt hidden.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const install = useCallback(async () => {
    setPhase('installing');
    setError('');
    try {
      const result = await window.electronAPI.adkInstall({});
      setPhase(result.ok ? 'installed' : 'error');
      if (!result.ok) setError(result.error ?? t('adkPrompt.error.install'));
    } catch (e) {
      setError(e instanceof Error ? e.message : t('adkPrompt.error.install'));
      setPhase('error');
    }
  }, [t]);

  const dismissForever = useCallback(async () => {
    try {
      await window.electronAPI.updateSettings({ adkPromptDisabled: true });
    } catch {
      // Fall back to a plain dismissal — the prompt may return next launch.
    }
    setPhase('dismissed');
  }, []);

  if (phase === 'checking' || phase === 'installed' || phase === 'dismissed') return null;

  return (
    <div className="modal-overlay">
      <div className="modal-card">
        <h2>{t('adkPrompt.title')}</h2>
        <p>{t('adkPrompt.body')}</p>
        {phase === 'installing' && (
          <p className="modal-note">{t('adkPrompt.installing.body')}</p>
        )}
        {phase === 'error' && <p className="modal-error">{error}</p>}
        <div className="modal-actions">
          {phase === 'missing' && (
            <>
              <button className="btn-primary" onClick={() => void install()}>
                {t('adkPrompt.install')}
              </button>
              <button className="btn-secondary" onClick={() => void dismissForever()}>
                {t('adkPrompt.dontShowAgain')}
              </button>
              <button className="btn-secondary" onClick={() => setPhase('dismissed')}>
                {t('adkPrompt.later')}
              </button>
            </>
          )}
          {phase === 'installing' && (
            <button className="btn-secondary" disabled>{t('adkPrompt.installing')}</button>
          )}
          {phase === 'error' && (
            <>
              <button className="btn-primary" onClick={() => void install()}>
                {t('adkPrompt.retry')}
              </button>
              <button className="btn-secondary" onClick={() => setPhase('dismissed')}>
                {t('adkPrompt.later')}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default AdkPrompt;