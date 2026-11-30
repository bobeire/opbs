import { en, type MessageCatalog, type MessageKey, type PartialMessageCatalog } from './catalog';

/** Replace `{name}` placeholders; unknown names are left untouched. */
export function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Look a key up in an active catalog, falling back to English when the
 * language is missing it. Returns the key itself if neither has it, so a UI
 * never renders `undefined`.
 */
export function translate(
  catalog: PartialMessageCatalog,
  key: MessageKey,
  params?: Record<string, string | number>,
  fallback: MessageCatalog = en
): string {
  // An empty translation counts as missing: a partially filled catalog should
  // never blank a label just because someone saved an empty string.
  const localized = catalog[key];
  const template = localized ? localized : fallback[key] ?? key;
  return interpolate(template, params);
}

/**
 * Layer a language's translations over the English base. Empty strings are
 * treated as missing so an unfinished translation falls back to English
 * instead of blanking a label.
 */
export function mergeCatalog(base: MessageCatalog, overrides: PartialMessageCatalog): MessageCatalog {
  const merged: MessageCatalog = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === 'string' && value.length > 0) {
      merged[key as MessageKey] = value;
    }
  }
  return merged;
}
