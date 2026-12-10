/**
 * Main-process translation lookup.
 *
 * Mirrors the renderer's language model so a saved preference behaves the same
 * in native UI. English is the base catalog; other languages are partial and
 * fall back per key.
 */
import { en, type MessageKey } from './catalog';
import { de } from './catalog.de';
import { es } from './catalog.es';
import { zh } from './catalog.zh';
import { fr } from './catalog.fr';
import { pt } from './catalog.pt';
import { ja } from './catalog.ja';
import { pl } from './catalog.pl';
import { ga } from './catalog.ga';
import { ru } from './catalog.ru';
import { it } from './catalog.it';

export type LanguageCode = 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt' | 'ja' | 'pl' | 'ga' | 'ru' | 'it';
export type AppLanguage = 'system' | LanguageCode;

const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['en', 'de', 'es', 'zh', 'fr', 'pt', 'ja', 'pl', 'ga', 'ru', 'it'];

const catalogs: Record<LanguageCode, Partial<Record<MessageKey, string>>> = {
  en,
  de,
  es,
  zh,
  fr,
  pt,
  ja,
  pl,
  ga,
  ru,
  it
};

/** Unknown or malformed values fall back to following the OS. */
export function normalizeLanguage(value: unknown): AppLanguage {
  return typeof value === 'string' && (SUPPORTED_LANGUAGES as readonly string[]).includes(value)
    ? (value as LanguageCode)
    : 'system';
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
  const template: string = catalogs[language][key] ?? en[key] ?? key;
  return interpolate(template, params);
}
