import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  detectPartitionFilesystem,
  extractPath,
  listDirectory,
  mbrTypeForFs,
  openAnyBrowse,
  readPath,
  resolvePath,
  type HfsplusBrowseSession
} from '../../src/main/imaging/fs/file-browse';
import { readUsedBlockIndexes } from '../../src/main/imaging/fs/used-blocks';
import {
  HFX_CASE_CONTENT,
  HFX_FRAGMENTED,
  HFX_HELLO,
  HFX_NOTES,
  buildHfsPlusFixture,
  hfsPlusFixtureReader
} from '../helpers/hfsplus-fixture';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

describe('HFS+/HFSX browsing, extraction and used blocks', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-hfsplus-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('detects and browses an HFS+ filesystem in an image', () => {
    const fx = buildHfsPlusFixture();
    const imagePath = path.join(dir, 'hfsplus.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);

    expect(mbrTypeForFs('HFS+')).toBe(0xaf);
    expect(mbrTypeForFs('HFSX')).toBe(0xaf);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'HFS+', browsable: true });

    const session = openAnyBrowse(imagePath, 0) as HfsplusBrowseSession;
    expect(session.filesystem).toBe('hfsplus');
    expect(session.volume.header.blockSize).toBe(4096);
    expect(listDirectory(session).map((n) => n.name)).toEqual([
      'CaseFile.txt',
      'docs',
      'fragmented.bin',
      'hello.txt',
      'link'
    ]);
    expect(listDirectory(session, 'docs').map((n) => n.name)).toEqual(['notes.txt']);

    expect(resolvePath(session, 'hello.txt')).toMatchObject({
      name: 'hello.txt',
      isDirectory: false,
      size: HFX_HELLO.length,
      id: 16,
      parentId: 2
    });
    expect(resolvePath(session, 'docs')).toMatchObject({ isDirectory: true, id: 17 });
    expect(resolvePath(session, 'docs/notes.txt')).toMatchObject({ name: 'notes.txt', size: HFX_NOTES.length });
    // HFS+ (as opposed to HFSX) is case-insensitive.
    expect(resolvePath(session, 'HELLO.TXT')).toMatchObject({ name: 'hello.txt', id: 16 });
    expect(resolvePath(session, 'casefile.TXT')).toMatchObject({ name: 'CaseFile.txt', id: 20 });
    expect(resolvePath(session, 'missing')).toBeNull();
    expect(resolvePath(session, 'hello.txt/child')).toBeNull();
    expect(() => listDirectory(session, 'hello.txt')).toThrow(/Directory not found/);
    expect(() => listDirectory(session, 'missing')).toThrow(/Directory not found/);

    expect(readPath(session, 'hello.txt').equals(HFX_HELLO)).toBe(true);
    expect(readPath(session, 'fragmented.bin').equals(HFX_FRAGMENTED)).toBe(true);
    expect(readPath(session, 'CaseFile.txt').equals(HFX_CASE_CONTENT)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(HFX_NOTES)).toBe(true);
    expect(() => readPath(session, 'docs')).toThrow(/Is a directory/);
    expect(() => readPath(session, 'link')).toThrow(/Not a regular file/);
    expect(() => readPath(session, 'missing')).toThrow(/File not found/);
  });

  it('extracts files and folders, skipping symlinks with a problem entry', () => {
    const fx = buildHfsPlusFixture();
    const imagePath = path.join(dir, 'hfsplus-extract.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const session = openAnyBrowse(imagePath, 0) as HfsplusBrowseSession;

    const single = path.join(dir, 'hello.txt');
    expect(extractPath(session, 'hello.txt', single)).toBe(1);
    expect(fs.readFileSync(single).equals(HFX_HELLO)).toBe(true);

    const docsOut = path.join(dir, 'docs-out');
    expect(extractPath(session, 'docs', docsOut)).toBe(1);
    expect(fs.readFileSync(path.join(docsOut, 'docs', 'notes.txt')).equals(HFX_NOTES)).toBe(true);

    const allOut = path.join(dir, 'all-out');
    const problems: Array<{ path: string; kind: string; reason: string }> = [];
    const count = extractPath(session, '', allOut, problems as never);
    expect(count).toBe(4);
    expect(fs.readFileSync(path.join(allOut, 'hello.txt')).equals(HFX_HELLO)).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'fragmented.bin')).equals(HFX_FRAGMENTED)).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'CaseFile.txt')).equals(HFX_CASE_CONTENT)).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'docs', 'notes.txt')).equals(HFX_NOTES)).toBe(true);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ path: '/link', kind: 'skipped' });
    expect(problems[0].reason).toMatch(/Symbolic links are not extracted/);

    expect(() => extractPath(session, 'link', path.join(dir, 'link-out'))).toThrow(/Symbolic links are not extracted/);
    expect(() => extractPath(session, 'missing', path.join(dir, 'missing-out'))).toThrow(/Path not found/);
  });

  it('browses HFSX with a two-level catalog tree and case-sensitive lookup', () => {
    const fx = buildHfsPlusFixture({ hfsx: true, twoLevelCatalog: true });
    const imagePath = path.join(dir, 'hfsx.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'HFSX', browsable: true });
    const session = openAnyBrowse(imagePath, 0) as HfsplusBrowseSession;
    expect(session.volume.caseSensitive).toBe(true);
    expect(session.volume.catalogTree.header.depth).toBe(2);
    expect(listDirectory(session).map((n) => n.name)).toEqual([
      'CaseFile.txt',
      'docs',
      'fragmented.bin',
      'hello.txt',
      'link'
    ]);
    expect(readPath(session, 'hello.txt').equals(HFX_HELLO)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(HFX_NOTES)).toBe(true);
    expect(resolvePath(session, 'hello.txt')).not.toBeNull();
    expect(resolvePath(session, 'HELLO.TXT')).toBeNull();
    expect(resolvePath(session, 'casefile.txt')).toBeNull();
    expect(resolvePath(session, 'CaseFile.txt')).not.toBeNull();
  });

  it('maps the HFS+ allocation bitmap to used capture blocks', () => {
    const fx = buildHfsPlusFixture();
    const used = readUsedBlockIndexes(hfsPlusFixtureReader(fx.data), fx.data.length, 4096);
    expect(used).not.toBeNull();
    expect([...used!].sort((a, b) => a - b)).toEqual(fx.usedBlocks);
  });

  it('reports an inconsistent HFS+ volume as present but not browsable', () => {
    const fx = buildHfsPlusFixture({ inconsistent: true });
    const imagePath = path.join(dir, 'hfsplus-bad.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const detected = detectPartitionFilesystem(imagePath, 0);
    expect(detected.fsType).toBe('HFS+');
    expect(detected.browsable).toBe(false);
    expect(detected.reason).toMatch(/inconsistent/);
    expect(() => openAnyBrowse(imagePath, 0)).toThrow(/inconsistent/);
  });
});
