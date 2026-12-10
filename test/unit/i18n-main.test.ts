import { describe, it, expect } from 'vitest';
import { en } from '../../src/main/i18n/catalog';
import {
  getLanguage,
  interpolate,
  normalizeLanguage,
  resolveLanguage,
  setMainLanguage,
  t
} from '../../src/main/i18n';

describe('main-process translation', () => {
  it('interpolates named placeholders and leaves unknown ones alone', () => {
    expect(interpolate('{name} finished writing {mb} MB to {dir}', { name: 'Nightly', mb: '12.5' })).toBe(
      'Nightly finished writing 12.5 MB to {dir}'
    );
  });

  it('returns the English catalog text and interpolates it', () => {
    expect(t('main.menu.file')).toBe('File');
    expect(t('main.about.version', { version: '1.3.0' })).toBe('Version 1.3.0');
  });

  it('returns the key itself when it is unknown', () => {
    expect(t('main.missing.key' as never)).toBe('main.missing.key');
  });

  it('keeps every key in the main namespace', () => {
    for (const key of Object.keys(en)) {
      expect(key.startsWith('main.')).toBe(true);
    }
  });
});

describe('German main-process catalog', () => {
  const placeholders = (value: string): string[] =>
    [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

  it('only translates keys that exist in English', async () => {
    const { de } = await import('../../src/main/i18n/catalog.de');
    for (const key of Object.keys(de)) {
      expect(key in en, key).toBe(true);
    }
  });

  it('keeps every {placeholder} of the English source', async () => {
    const { de } = await import('../../src/main/i18n/catalog.de');
    for (const [key, value] of Object.entries(de)) {
      expect(placeholders(value!), key).toEqual(placeholders(en[key as keyof typeof en]));
    }
  });

  it('covers every English main-process key', async () => {
    const { de } = await import('../../src/main/i18n/catalog.de');
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('Simplified Chinese main-process catalog', () => {
  const placeholders = (value: string): string[] =>
    [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

  it('only translates keys that exist in English and keeps every placeholder', async () => {
    const { zh } = await import('../../src/main/i18n/catalog.zh');
    for (const [key, value] of Object.entries(zh)) {
      expect(key in en, key).toBe(true);
      expect(placeholders(value!), key).toEqual(placeholders(en[key as keyof typeof en]));
    }
  });

  it('covers every English main-process key', async () => {
    const { zh } = await import('../../src/main/i18n/catalog.zh');
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('Japanese main-process catalog', () => {
  const placeholders = (value: string): string[] =>
    [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

  it('only translates keys that exist in English and keeps every placeholder', async () => {
    const { ja } = await import('../../src/main/i18n/catalog.ja');
    for (const [key, value] of Object.entries(ja)) {
      expect(key in en, key).toBe(true);
      expect(placeholders(value!), key).toEqual(placeholders(en[key as keyof typeof en]));
    }
  });

  it('covers every English main-process key', async () => {
    const { ja } = await import('../../src/main/i18n/catalog.ja');
    expect(Object.keys(ja).sort()).toEqual(Object.keys(en).sort());
  });
});

describe('main-process language preference', () => {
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

  it('translates the main-process catalog into German', () => {
    expect(setMainLanguage('de', [])).toBe('de');
    expect(t('main.menu.file')).toBe('Datei');
    expect(t('main.about.version', { version: '1.4.1' })).toBe('Version 1.4.1');
    // Leave the module in its default state for the other tests.
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Spanish', () => {
    expect(setMainLanguage('es', [])).toBe('es');
    expect(t('main.menu.file')).toBe('Archivo');
    expect(t('main.about.version', { version: '1.5.0' })).toBe('Versión 1.5.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Chinese', () => {
    expect(setMainLanguage('zh', [])).toBe('zh');
    expect(t('main.menu.file')).toBe('文件');
    expect(t('main.about.version', { version: '1.6.0' })).toBe('版本 1.6.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into French', () => {
    expect(setMainLanguage('fr', [])).toBe('fr');
    expect(t('main.menu.file')).toBe('Fichier');
    expect(t('main.about.version', { version: '1.7.0' })).toBe('Version 1.7.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Portuguese', () => {
    expect(setMainLanguage('pt', [])).toBe('pt');
    expect(t('main.menu.file')).toBe('Arquivo');
    expect(t('main.about.version', { version: '1.7.0' })).toBe('Versão 1.7.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Japanese', () => {
    expect(setMainLanguage('ja', [])).toBe('ja');
    expect(t('main.menu.file')).toBe('ファイル');
    expect(t('main.about.version', { version: '1.8.0' })).toBe('バージョン 1.8.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Polish', () => {
    expect(setMainLanguage('pl', [])).toBe('pl');
    expect(t('main.menu.file')).toBe('Plik');
    expect(t('main.about.version', { version: '1.9.0' })).toBe('Wersja 1.9.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Irish', () => {
    expect(setMainLanguage('ga', [])).toBe('ga');
    expect(t('main.menu.file')).toBe('Comhad');
    expect(t('main.about.version', { version: '1.10.0' })).toBe('Leagan 1.10.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Russian', () => {
    expect(setMainLanguage('ru', [])).toBe('ru');
    expect(t('main.menu.file')).toBe('Файл');
    expect(t('main.about.version', { version: '1.11.0' })).toBe('Версия 1.11.0');
    setMainLanguage('en', []);
  });

  it('translates the main-process catalog into Italian', () => {
    expect(setMainLanguage('it', [])).toBe('it');
    expect(t('main.menu.restore')).toBe('Ripristina');
    expect(t('main.about.version', { version: '1.12.0' })).toBe('Versione 1.12.0');
    setMainLanguage('en', []);
  });

  it('applies a saved preference and reports the active language', () => {
    expect(setMainLanguage('en', [])).toBe('en');
    expect(getLanguage()).toBe('en');
  });
});
