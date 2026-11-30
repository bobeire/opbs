import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from 'react';
import { en, type MessageCatalog, type MessageKey, type PartialMessageCatalog } from './catalog';
import { normalizeLanguage, type AppLanguage, type LanguageCode } from './language';
import { loadCatalog, resolveLanguage } from './locales';
import { mergeCatalog, translate } from './translate';

interface I18nContextValue {
  /** Language actually displayed; English until another catalog ships. */
  language: LanguageCode;
  /** Stored preference: `'system'` follows the OS. */
  preference: AppLanguage;
  /** Change the preference. Persisting it is the Settings page's job. */
  setLanguage: (preference: AppLanguage) => void;
  /** Translate a key, with optional `{name}` interpolation. */
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

/** The OS language list, most preferred first. */
function systemLanguages(): string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? [...navigator.languages] : [navigator.language];
}

/**
 * Loads the catalog for the current language and provides translation.
 *
 * English is the base for every language, so a partial translation can never
 * blank a label. Loading is async and guarded by `alive`: switching languages
 * mid-load cannot apply a stale catalog.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<AppLanguage>('system');
  const [catalog, setCatalog] = useState<MessageCatalog>(en);
  const language = resolveLanguage(preference, systemLanguages());

  useEffect(() => {
    let alive = true;
    void loadCatalog(language).then((loaded: PartialMessageCatalog | null) => {
      if (!alive) return;
      setCatalog(loaded ? mergeCatalog(en, loaded) : en);
    });
    // Lets assistive tech and the browser know the page language.
    document.documentElement.lang = language;
    return () => {
      alive = false;
    };
  }, [language]);

  const setLanguage = useCallback((value: AppLanguage) => {
    setPreference(normalizeLanguage(value));
  }, []);

  const t = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => translate(catalog, key, params),
    [catalog]
  );

  const value = useMemo<I18nContextValue>(
    () => ({ language, preference, setLanguage, t }),
    [language, preference, setLanguage, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}
