import type { PartialMessageCatalog } from './catalog';
import type { AppLanguage, LanguageCode } from './language';

const SUPPORTED_LANGUAGES: readonly LanguageCode[] = ['en', 'de', 'es', 'zh', 'fr', 'pt', 'ja', 'pl', 'ga', 'ru', 'it'];

/**
 * Translation catalogs loaded on demand.
 *
 * English is built in (it is the fallback), so it has no entry. A new language
 * ships by adding its code here and returning a partial catalog; untranslated
 * keys fall back to English. Keeping this an explicit registry means a locale
 * is only downloaded when it exists — no glob of half-written files.
 */
const localeLoaders: Partial<Record<LanguageCode, () => Promise<PartialMessageCatalog>>> = {
  de: () => import('./catalog.de').then((module) => module.de),
  es: () => import('./catalog.es').then((module) => module.es),
  zh: () => import('./catalog.zh').then((module) => module.zh),
  fr: () => import('./catalog.fr').then((module) => module.fr),
  pt: () => import('./catalog.pt').then((module) => module.pt),
  ja: () => import('./catalog.ja').then((module) => module.ja),
  pl: () => import('./catalog.pl').then((module) => module.pl),
  ga: () => import('./catalog.ga').then((module) => module.ga),
  ru: () => import('./catalog.ru').then((module) => module.ru),
  it: () => import('./catalog.it').then((module) => module.it)
};

/** `en-GB` and `EN_us` both match the `en` catalog. */
function baseLanguage(tag: string): string {
  return tag.toLowerCase().split('-')[0];
}

/**
 * Pick the first displayable language from the preference (or the OS language
 * list when the preference is `'system'`). Falls back to English.
 */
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

/** Load a locale catalog, or null when the language has no translation yet. */
export async function loadCatalog(language: LanguageCode): Promise<PartialMessageCatalog | null> {
  const loader = localeLoaders[language];
  return loader ? loader() : null;
}
