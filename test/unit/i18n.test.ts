import { describe, it, expect } from 'vitest';
import { en } from '../../src/renderer/lib/i18n/catalog';
import { normalizeLanguage } from '../../src/renderer/lib/i18n/language';
import { loadCatalog, resolveLanguage } from '../../src/renderer/lib/i18n/locales';
import { interpolate, mergeCatalog, translate } from '../../src/renderer/lib/i18n/translate';

describe('translation helpers', () => {
  it('interpolates named placeholders and leaves unknown ones alone', () => {
    expect(interpolate('Backup {name} on {disk}', { name: 'Nightly', disk: 2 })).toBe(
      'Backup Nightly on 2'
    );
    expect(interpolate('Hello {name}', {})).toBe('Hello {name}');
  });

  it('uses the active catalog, then English, then the key', () => {
    expect(translate({ 'nav.logs': 'Protokolle' }, 'nav.logs')).toBe('Protokolle');
    expect(translate({}, 'nav.logs')).toBe(en['nav.logs']);
    // A key neither catalog knows is returned as-is instead of `undefined`.
    expect(translate({}, 'missing.key' as never)).toBe('missing.key');
  });

  it('treats an empty translation as missing', () => {
    expect(translate({ 'nav.logs': '' }, 'nav.logs')).toBe(en['nav.logs']);
  });

  it('layers partial catalogs over English without blanking keys', () => {
    const merged = mergeCatalog(en, { 'nav.logs': 'Protokolle', 'nav.home': '' });
    expect(merged['nav.logs']).toBe('Protokolle');
    expect(merged['nav.home']).toBe(en['nav.home']);
    expect(Object.keys(merged).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('language preference', () => {
  it('normalizes unknown values to the OS preference', () => {
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('de')).toBe('de');
    expect(normalizeLanguage('es')).toBe('es');
    expect(normalizeLanguage('zh')).toBe('zh');
    expect(normalizeLanguage('fr')).toBe('fr');
    expect(normalizeLanguage('pt')).toBe('pt');
    expect(normalizeLanguage('ja')).toBe('ja');
    expect(normalizeLanguage('pl')).toBe('pl');
    expect(normalizeLanguage('ga')).toBe('ga');
    expect(normalizeLanguage('ru')).toBe('ru');
    expect(normalizeLanguage('it')).toBe('it');
    expect(normalizeLanguage('ko')).toBe('system');
    expect(normalizeLanguage(undefined)).toBe('system');
  });

  it('resolves the OS language list to a supported language', () => {
    expect(resolveLanguage('system', ['ko-KR', 'en-GB'])).toBe('en');
    expect(resolveLanguage('system', ['de-DE'])).toBe('de');
    expect(resolveLanguage('system', ['es-ES'])).toBe('es');
    expect(resolveLanguage('system', ['zh-CN'])).toBe('zh');
    expect(resolveLanguage('system', ['fr-FR'])).toBe('fr');
    expect(resolveLanguage('system', ['pt-BR'])).toBe('pt');
    expect(resolveLanguage('system', ['ja-JP'])).toBe('ja');
    expect(resolveLanguage('system', ['pl-PL'])).toBe('pl');
    expect(resolveLanguage('system', ['ga-IE'])).toBe('ga');
    expect(resolveLanguage('system', ['ru-RU'])).toBe('ru');
    expect(resolveLanguage('system', ['it-IT'])).toBe('it');
    expect(resolveLanguage('en', [])).toBe('en');
  });

  it('has no separate English catalog to download', async () => {
    // English is the built-in base; a missing loader means "use English".
    await expect(loadCatalog('en')).resolves.toBeNull();
  });

  it('loads the German, Spanish, Chinese, French, Portuguese and Japanese catalogs on demand', async () => {
    await expect(loadCatalog('de')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('es')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('zh')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('fr')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('pt')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('ja')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('pl')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('ga')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('ru')).resolves.toEqual(expect.any(Object));
    await expect(loadCatalog('it')).resolves.toEqual(expect.any(Object));
  });
});
