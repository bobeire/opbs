import { describe, it, expect } from 'vitest';
import { en } from '../../src/renderer/lib/i18n/catalog';
// `it` collides with vitest's test function, so the catalog is aliased.
import { it as itCatalog } from '../../src/renderer/lib/i18n/catalog.it';

const placeholders = (value: string): string[] =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('Italian renderer catalog', () => {
  it('only translates keys that exist in English', () => {
    for (const key of Object.keys(itCatalog)) {
      expect(key in en, key).toBe(true);
    }
  });

  it('keeps every {placeholder} of the English source', () => {
    for (const [key, value] of Object.entries(itCatalog)) {
      expect(placeholders(value!), key).toEqual(placeholders(en[key as keyof typeof en]));
    }
  });

  it('has no empty translations', () => {
    for (const [key, value] of Object.entries(itCatalog)) {
      expect(value!.length, key).toBeGreaterThan(0);
    }
  });

  it('covers every English key', () => {
    expect(Object.keys(itCatalog).sort()).toEqual(Object.keys(en).sort());
  });
});
