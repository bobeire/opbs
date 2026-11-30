# i18n (Phase 1 scaffold)

English is the source catalog and the fallback for every language. No other
translations ship yet, and English behavior/text is unchanged.

## Files

- `catalog.ts` — the English catalog and `MessageKey`. Add new user-facing
  strings here as `area.thing` keys, with `{name}` placeholders for values.
- `translate.ts` — interpolation, lookup with English fallback, and catalog
  merging. Empty translations count as missing.
- `language.ts` — `AppLanguage` (`'system' | 'en'`) and normalization of saved
  values.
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

## Adding a language

1. Add the code to `LanguageCode` in `language.ts` and to `language` in
   `src/main/utils/settings-manager.ts`.
2. Create `locales/<code>.ts` exporting a `PartialMessageCatalog`.
3. Add a loader entry in `locales.ts`.
4. Add the option to the Language select in `Settings.tsx`.

Unlisted keys fall back to English automatically. Keep logs, CLI output, file
extensions, disk/partition terms, product names and error codes English.
