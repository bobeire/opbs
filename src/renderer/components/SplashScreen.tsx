import { useI18n } from '../lib/i18n/I18nProvider';

function SplashScreen() {
  const { t } = useI18n();
  return (
    <div className="splash-screen">
      <div className="splash-card">
        <div className="splash-logo">OPBS</div>
        <p className="splash-subtitle">Open Pickle Backup System</p>
        <div className="splash-spinner" />
        <p className="splash-status">{t('splash.status')}</p>
      </div>
    </div>
  );
}

export default SplashScreen;
