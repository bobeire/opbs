/**
 * Languages the renderer can display.
 *
 * English is always present because it is the source catalog and the fallback
 * for every other language. Add a code here (and to the main-process
 * AppSettings type) when a translation ships.
 */
export type LanguageCode = 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt' | 'ja' | 'pl' | 'ga' | 'ru' | 'it';

const LANGUAGE_CODES: readonly LanguageCode[] = ['en', 'de', 'es', 'zh', 'fr', 'pt', 'ja', 'pl', 'ga', 'ru', 'it'];

/**
 * The persisted language preference. `'system'` follows the OS; any concrete
 * code forces that language.
 */
export type AppLanguage = 'system' | LanguageCode;

/** Unknown or malformed values fall back to following the OS. */
export function normalizeLanguage(value: unknown): AppLanguage {
  return typeof value === 'string' && (LANGUAGE_CODES as readonly string[]).includes(value)
    ? (value as LanguageCode)
    : 'system';
}
