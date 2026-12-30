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
  type BtrfsBrowseSession
} from '../../src/main/imaging/fs/file-browse';
import { readUsedBlockIndexes } from '../../src/main/imaging/fs/used-blocks';
import {
  BFX_COMPRESSED,
  BFX_HELLO_BUFFER,
  BFX_INLINE,
  BFX_NOTES,
  buildBtrfsFixture,
  btrfsFixtureReader,
  expectedBtrfsSparse
} from '../helpers/btrfs-fixture';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

describe('Btrfs browsing, extraction and fallback', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-btrfs-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('detects and browses a Btrfs filesystem in an image', () => {
    const fx = buildBtrfsFixture();
    const imagePath = path.join(dir, 'btrfs.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);

    expect(mbrTypeForFs('Btrfs')).toBe(0x83);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'Btrfs', browsable: true });

    const session = openAnyBrowse(imagePath, 0) as BtrfsBrowseSession;
    expect(session.filesystem).toBe('btrfs');
    expect(session.volume.rootId).toBe(5);
    expect(listDirectory(session).map((n) => n.name)).toEqual([
      'compressed.bin',
      'docs',
      'hello.txt',
      'inline.txt',
      'link',
      'sparse.bin'
    ]);
    expect(listDirectory(session, 'docs').map((n) => n.name)).toEqual(['notes.txt']);

    expect(resolvePath(session, 'hello.txt')).toMatchObject({
      name: 'hello.txt',
      isDirectory: false,
      size: BFX_HELLO_BUFFER.length,
      id: 257,
      parentId: 256
    });
    expect(resolvePath(session, 'docs')).toMatchObject({ isDirectory: true, id: 261 });
    expect(resolvePath(session, 'docs/notes.txt')).toMatchObject({ name: 'notes.txt', size: BFX_NOTES.length });
    expect(resolvePath(session, 'missing')).toBeNull();
    expect(resolvePath(session, 'hello.txt/child')).toBeNull();
    expect(() => listDirectory(session, 'hello.txt')).toThrow(/Directory not found/);
    expect(() => listDirectory(session, 'missing')).toThrow(/Directory not found/);

    expect(readPath(session, 'hello.txt').equals(BFX_HELLO_BUFFER)).toBe(true);
    expect(readPath(session, 'inline.txt').equals(BFX_INLINE)).toBe(true);
    expect(readPath(session, 'sparse.bin').equals(expectedBtrfsSparse())).toBe(true);
    expect(readPath(session, 'compressed.bin').equals(BFX_COMPRESSED)).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(BFX_NOTES)).toBe(true);
    expect(() => readPath(session, 'docs')).toThrow(/Is a directory/);
    expect(() => readPath(session, 'link')).toThrow(/Not a regular file/);
    expect(() => readPath(session, 'missing')).toThrow(/File not found/);
  });

  it('extracts files and folders, skipping symlinks with a problem entry', () => {
    const fx = buildBtrfsFixture({ defaultSubvol: true });
    const imagePath = path.join(dir, 'btrfs-subvol.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const session = openAnyBrowse(imagePath, 0) as BtrfsBrowseSession;
    expect(session.volume.rootId).toBe(257);

    const single = path.join(dir, 'hello.txt');
    expect(extractPath(session, 'hello.txt', single)).toBe(1);
    expect(fs.readFileSync(single).equals(BFX_HELLO_BUFFER)).toBe(true);

    const docsOut = path.join(dir, 'docs-out');
    expect(extractPath(session, 'docs', docsOut)).toBe(1);
    expect(fs.readFileSync(path.join(docsOut, 'docs', 'notes.txt')).equals(BFX_NOTES)).toBe(true);

    const allOut = path.join(dir, 'all-out');
    const problems: Array<{ path: string; kind: string; reason: string }> = [];
    const count = extractPath(session, '', allOut, problems as never);
    expect(count).toBe(5);
    expect(fs.readFileSync(path.join(allOut, 'hello.txt')).equals(BFX_HELLO_BUFFER)).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'inline.txt')).equals(BFX_INLINE)).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'sparse.bin')).equals(expectedBtrfsSparse())).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'compressed.bin')).equals(BFX_COMPRESSED)).toBe(true);
    expect(fs.readFileSync(path.join(allOut, 'docs', 'notes.txt')).equals(BFX_NOTES)).toBe(true);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ path: '/link', kind: 'skipped' });
    expect(problems[0].reason).toMatch(/Symbolic links are not extracted/);

    expect(() => extractPath(session, 'link', path.join(dir, 'link-out'))).toThrow(/Symbolic links are not extracted/);
    expect(() => extractPath(session, 'missing', path.join(dir, 'missing-out'))).toThrow(/Path not found/);
  });

  it('browses a two-level Btrfs FS tree through an image', () => {
    const fx = buildBtrfsFixture({ twoLevelFsTree: true, distinctMetadataUuid: true });
    const imagePath = path.join(dir, 'btrfs-level1.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    expect(detectPartitionFilesystem(imagePath, 0)).toEqual({ fsType: 'Btrfs', browsable: true });
    const session = openAnyBrowse(imagePath, 0) as BtrfsBrowseSession;
    expect(session.volume.fsRoot.level).toBe(1);
    expect(readPath(session, 'hello.txt').equals(BFX_HELLO_BUFFER)).toBe(true);
    expect(readPath(session, 'sparse.bin').equals(expectedBtrfsSparse())).toBe(true);
    expect(readPath(session, 'docs/notes.txt').equals(BFX_NOTES)).toBe(true);
  });

  it('falls back to full capture for used-blocks-only (no Btrfs allocation map yet)', () => {
    const fx = buildBtrfsFixture();
    expect(readUsedBlockIndexes(btrfsFixtureReader(fx.data), fx.data.length, 4096)).toBeNull();
  });

  it('reports an unsupported Btrfs volume as present but not browsable', () => {
    const fx = buildBtrfsFixture({ numDevices: 2 });
    const imagePath = path.join(dir, 'btrfs-multi.opbs');
    writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
    const detected = detectPartitionFilesystem(imagePath, 0);
    expect(detected.fsType).toBe('Btrfs');
    expect(detected.browsable).toBe(false);
    expect(detected.reason).toMatch(/multi-device/);
    expect(() => openAnyBrowse(imagePath, 0)).toThrow(/multi-device/);
  });
});
