/**
 * Main-process translation lookup.
 *
 * Mirrors the renderer's language model (`'system' | 'en'`) so a saved
 * preference behaves the same in native UI. Only English ships today, but the
 * resolution path is in place for the first translated main-process catalog.
 */
import { en, type MessageKey } from './catalog';

export type LanguageCode = 'en';
export type AppLanguage = 'system' | LanguageCode;

const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['en'];

/** Unknown or malformed values fall back to following the OS. */
export function normalizeLanguage(value: unknown): AppLanguage {
  return value === 'en' ? 'en' : 'system';
}

function baseLanguage(tag: string): string {
  return tag.toLowerCase().split(/[-_]/)[0] ?? '';
}

/** Pick the first displayable language from the preference or OS list. */
export function resolveLanguage(
  preference: AppLanguage,
  systemLanguages: readonly string[]
): LanguageCode {
  const candidates = preference === 'system' ? systemLanguages : [preference];
  for (const tag of candidates) {
    const match = SUPPORTED_LANGUAGES.find((code) => code === baseLanguage(tag));
    if (match) return match;
  }
  return 'en';
}

let language: LanguageCode = 'en';

/**
 * Apply a saved preference. Native menus are built from this language, so
 * callers that change it at runtime must rebuild the menu afterwards.
 */
export function setMainLanguage(
  preference: unknown,
  systemLanguages: readonly string[] = []
): LanguageCode {
  language = resolveLanguage(normalizeLanguage(preference), systemLanguages);
  return language;
}

export function getLanguage(): LanguageCode {
  return language;
}

/** Replace `{name}` placeholders; unknown names are left untouched. */
export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Look up a main-process message. Returns the key when it is unknown. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template: string = en[key] ?? key;
  return interpolate(template, params);
}
