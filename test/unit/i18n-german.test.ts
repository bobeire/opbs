import { describe, it, expect } from 'vitest';
import { en } from '../../src/renderer/lib/i18n/catalog';
import { de } from '../../src/renderer/lib/i18n/catalog.de';

const placeholders = (value: string): string[] =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('German renderer catalog', () => {
  it('only translates keys that exist in English', () => {
    for (const key of Object.keys(de)) {
      expect(key in en, key).toBe(true);
    }
  });

  it('keeps every {placeholder} of the English source', () => {
    for (const [key, value] of Object.entries(de)) {
      expect(placeholders(value!), key).toEqual(placeholders(en[key as keyof typeof en]));
    }
  });

  it('has no empty translations', () => {
    for (const [key, value] of Object.entries(de)) {
      expect(value!.length, key).toBeGreaterThan(0);
    }
  });

  it('covers every English key', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });
});
