import { describe, it, expect } from 'vitest';
import { BrowseSessionCache } from '../../src/main/imaging/fs/browse-session-cache';

describe('BrowseSessionCache', () => {
  it('keeps only the most recent session by default', () => {
    const cache = new BrowseSessionCache<string>();
    cache.set('image#0', 'mft-0');
    cache.set('image#2', 'mft-2');

    expect(cache.size).toBe(1);
    expect(cache.get('image#0')).toBeUndefined();
    expect(cache.get('image#2')).toBe('mft-2');
  });

  it('replaces an existing key without growing', () => {
    const cache = new BrowseSessionCache<string>();
    cache.set('image#0', 'first');
    cache.set('image#0', 'second');

    expect(cache.size).toBe(1);
    expect(cache.get('image#0')).toBe('second');
  });

  it('counts a get as recent use when evicting', () => {
    const cache = new BrowseSessionCache<string>(2);
    cache.set('a', 'A');
    cache.set('b', 'B');
    // Touch `a` so `b` becomes the least recently used entry.
    expect(cache.get('a')).toBe('A');
    cache.set('c', 'C');

    expect(cache.get('a')).toBe('A');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe('C');
  });

  it('supports delete and clear', () => {
    const cache = new BrowseSessionCache<string>(2);
    cache.set('a', 'A');
    cache.set('b', 'B');
    expect(cache.delete('a')).toBe(true);
    expect(cache.delete('a')).toBe(false);
    cache.clear();
    expect(cache.size).toBe(0);
    expect(cache.get('b')).toBeUndefined();
  });

  it('rejects a non-positive limit', () => {
    expect(() => new BrowseSessionCache<string>(0)).toThrow(/positive integer/);
    expect(() => new BrowseSessionCache<string>(1.5)).toThrow(/positive integer/);
  });
});
