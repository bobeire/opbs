import { describe, it, expect } from 'vitest';
import {
  forEachHfsPlusFileChunk,
  listHfsPlusDirectory,
  parseHfsPlusVolume,
  readHfsPlusFileData,
  readHfsPlusUsedBlocks
} from '../../src/main/imaging/fs/hfsplus';
import {
  HFX_BLOCK_SIZE,
  HFX_CASE_CONTENT,
  HFX_FRAGMENTED,
  HFX_HELLO,
  HFX_MTIME_UNIX,
  HFX_NOTES,
  HFX_SYMLINK_TARGET,
  buildHfsPlusFixture,
  hfsPlusFixtureReader
} from '../helpers/hfsplus-fixture';

function names(volume: ReturnType<typeof parseHfsPlusVolume>, cnid: number): string[] {
  return listHfsPlusDirectory(volume, cnid)
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function entryFor(volume: ReturnType<typeof parseHfsPlusVolume>, parent: number, name: string) {
  const found = listHfsPlusDirectory(volume, parent).find((entry) => entry.name === name);
  if (!found) throw new Error(`fixture entry not found: ${name}`);
  return found;
}

describe('HFS+/HFSX read-only parser', () => {
  it('parses the volume header, catalog and extents overflow trees', () => {
    const fx = buildHfsPlusFixture();
    const volume = parseHfsPlusVolume(hfsPlusFixtureReader(fx.data));
    expect(volume.header).toMatchObject({
      signature: 0x482b,
      version: 4,
      blockSize: HFX_BLOCK_SIZE,
      totalBlocks: fx.totalBlocks,
      freeBlocks: fx.freeBlocks
    });
    expect(volume.caseSensitive).toBe(false);
    expect(volume.rootEntry).toMatchObject({ cnid: 2, kind: 'dir' });
    expect(names(volume, 2)).toEqual(['CaseFile.txt', 'docs', 'fragmented.bin', 'hello.txt', 'link']);
    expect(names(volume, 17)).toEqual(['notes.txt']);
  });

  it('reads regular, fragmented (extents overflow) and nested files', () => {
    const volume = parseHfsPlusVolume(hfsPlusFixtureReader(buildHfsPlusFixture().data));
    const hello = entryFor(volume, 2, 'hello.txt');
    expect(hello).toMatchObject({
      cnid: 16,
      parentId: 2,
      kind: 'file',
      size: HFX_HELLO.length,
      mtimeUnixSeconds: HFX_MTIME_UNIX
    });
    expect(readHfsPlusFileData(volume, hello).equals(HFX_HELLO)).toBe(true);

    const fragmented = entryFor(volume, 2, 'fragmented.bin');
    expect(fragmented.kind).toBe('file');
    expect(readHfsPlusFileData(volume, fragmented).equals(HFX_FRAGMENTED)).toBe(true);

    const notes = entryFor(volume, 17, 'notes.txt');
    expect(readHfsPlusFileData(volume, notes).equals(HFX_NOTES)).toBe(true);

    const link = entryFor(volume, 2, 'link');
    expect(link.kind).toBe('symlink');
    expect(link.size).toBe(HFX_SYMLINK_TARGET.length);

    // Streaming in small pieces follows the same fork extents.
    const chunks: Buffer[] = [];
    forEachHfsPlusFileChunk(volume, hello, (chunk) => chunks.push(Buffer.from(chunk)), 777);
    expect(Buffer.concat(chunks).equals(HFX_HELLO)).toBe(true);
    expect(chunks.length).toBeGreaterThan(1);
  });

  it('handles HFSX case-sensitive catalogs', () => {
    const fx = buildHfsPlusFixture({ hfsx: true });
    const volume = parseHfsPlusVolume(hfsPlusFixtureReader(fx.data));
    expect(volume.header.signature).toBe(0x4858);
    expect(volume.header.version).toBe(5);
    expect(volume.caseSensitive).toBe(true);
    const caseFile = entryFor(volume, 2, 'CaseFile.txt');
    expect(readHfsPlusFileData(volume, caseFile).equals(HFX_CASE_CONTENT)).toBe(true);
  });

  it('traverses a two-level catalog tree and linked leaves', () => {
    const fx = buildHfsPlusFixture({ twoLevelCatalog: true });
    const volume = parseHfsPlusVolume(hfsPlusFixtureReader(fx.data));
    expect(volume.catalogTree.header.depth).toBe(2);
    expect(volume.catalogTree.header.leafCount).toBe(2);
    expect(names(volume, 2)).toEqual(['CaseFile.txt', 'docs', 'fragmented.bin', 'hello.txt', 'link']);
    expect(names(volume, 17)).toEqual(['notes.txt']);
    expect(readHfsPlusFileData(volume, entryFor(volume, 2, 'hello.txt')).equals(HFX_HELLO)).toBe(true);
    expect(readHfsPlusFileData(volume, entryFor(volume, 2, 'fragmented.bin')).equals(HFX_FRAGMENTED)).toBe(true);
    expect(readHfsPlusFileData(volume, entryFor(volume, 17, 'notes.txt')).equals(HFX_NOTES)).toBe(true);
  });

  it('maps the allocation file to used capture blocks', () => {
    const fx = buildHfsPlusFixture();
    const used = readHfsPlusUsedBlocks(hfsPlusFixtureReader(fx.data), fx.data.length, HFX_BLOCK_SIZE);
    expect(used).not.toBeNull();
    expect([...used!].sort((a, b) => a - b)).toEqual(fx.usedBlocks);

    // A smaller capture block size marks every capture block touching an
    // allocated HFS+ block.
    const small = readHfsPlusUsedBlocks(hfsPlusFixtureReader(fx.data), fx.data.length, 1024);
    expect(small).not.toBeNull();
    expect(small!.size).toBe(fx.usedBlocks.length * 4);
    expect(small!.has(fx.usedBlocks[0] * 4)).toBe(true);
    expect(small!.has(fx.usedBlocks[fx.usedBlocks.length - 1] * 4 + 3)).toBe(true);
  });

  it('refuses inconsistent volumes and corrupt catalog nodes', () => {
    const inconsistent = buildHfsPlusFixture({ inconsistent: true });
    expect(() => parseHfsPlusVolume(hfsPlusFixtureReader(inconsistent.data))).toThrow(/inconsistent/);

    const corrupt = buildHfsPlusFixture({ corruptCatalogNode: true });
    const volume = parseHfsPlusVolume(hfsPlusFixtureReader(corrupt.data));
    expect(() => listHfsPlusDirectory(volume, 2)).toThrow(/not a leaf or index node/);
  });
});
