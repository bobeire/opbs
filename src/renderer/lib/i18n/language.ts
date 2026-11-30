/**
 * Languages the renderer can display.
 *
 * English is always present because it is the source catalog and the fallback
 * for every other language. Add a code here (and to the main-process
 * AppSettings type) when a translation ships.
 */
export type LanguageCode = 'en';

/**
 * The persisted language preference. `'system'` follows the OS; any concrete
 * code forces that language. English-only for now, so the picker offers
 * System default and English.
 */
export type AppLanguage = 'system' | LanguageCode;

/** Unknown or malformed values fall back to following the OS. */
export function normalizeLanguage(value: unknown): AppLanguage {
  return value === 'en' ? 'en' : 'system';
}
