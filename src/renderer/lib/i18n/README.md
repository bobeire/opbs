# i18n

English is the source catalog and the fallback for every language. German,
Spanish, Simplified Chinese and French are complete and Portuguese (Brazil) is
in progress; untranslated keys stay English.

## Files

- `catalog.ts` — the English catalog and `MessageKey`. Add new user-facing
  strings here as `area.thing` keys, with `{name}` placeholders for values.
- `catalog.de.ts`, `catalog.es.ts`, `catalog.zh.ts`, `catalog.fr.ts`,
  `catalog.pt.ts` — the translations, a `PartialMessageCatalog` layered over
  English. Keep placeholders identical to `catalog.ts`.
- `translate.ts` — interpolation, lookup with English fallback, and catalog
  merging. Empty translations count as missing.
- `language.ts` — `AppLanguage`
  (`'system' | 'en' | 'de' | 'es' | 'zh' | 'fr' | 'pt'`) and normalization of
  saved values.
- `locales.ts` — the explicit locale registry, OS-language resolution, and
  lazy catalog loading. English has no loader because it is built in.
- `I18nProvider.tsx` — provider/hook exposing `{ language, preference,
  setLanguage, t }`; sets `document.documentElement.lang`.

## Using it

```tsx
const { t } = useI18n();
<h1>{t('settings.title')}</h1>;
```

The provider wraps `<App />` in `main.tsx`. `App` applies the saved
`language` setting after `getSettings`; `Settings` applies it on save.

## Main process

Native UI — the application menu, quit dialog, About window, file dialogs,
Explorer verbs and desktop notifications — lives in the Electron main process.
It cannot import this catalog (`tsconfig.main.json` pins `rootDir` to
`src/main`), so it has its own English catalog in `src/main/i18n/catalog.ts`
with the same key and `{name}` conventions. `setMainLanguage()` in
`src/main/index.ts` applies the saved preference at startup and when the
setting changes; changing it rebuilds the native menu.

## Adding a language

1. Add the code to `LanguageCode` in `language.ts`, to `LanguageCode` in
   `src/main/i18n/index.ts`, and to `language` in
   `src/main/utils/settings-manager.ts`.
2. Create `catalog.<code>.ts` in this folder exporting a
   `PartialMessageCatalog`, and the matching main-process translations in
   `src/main/i18n/catalog.<code>.ts`.
3. Add a loader entry in `locales.ts` and the catalog to `catalogs` in
   `src/main/i18n/index.ts`.
4. Add the option to the Language select in `Settings.tsx` (and its English
   label key in `catalog.ts`).

Unlisted keys fall back to English automatically. Keep logs, CLI output, file
extensions, disk/partition terms, product names and error codes English.
