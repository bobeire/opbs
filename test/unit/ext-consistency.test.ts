import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { checkExtConsistency } from '../../src/main/imaging/fs/ext-consistency';
import {
  checkFilesystemConsistency,
  checkImageConsistency,
  describeConsistency
} from '../../src/main/imaging/fs/fs-consistency';
import { buildExtResizeFixture, extResizeReader } from '../helpers/ext-resize-fixture';
import { writeImageFromBytes } from '../helpers/opbs-image';
import { COMPRESSION_NONE } from '../../src/main/imaging/image-format';

describe('ext allocation-map consistency', () => {
  it('passes a volume whose inodes and block bitmaps agree', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const report = checkExtConsistency(extResizeReader(fx.data));
    expect(report.truncated).toBeUndefined();
    expect(report.filesystem).toBe('ext');
    expect(report.ok).toBe(true);
    expect(report.recordsChecked).toBeGreaterThanOrEqual(2);
    expect(report.claimedButFree).toEqual([]);
    expect(report.doubleClaimed).toEqual([]);
    // Filesystem metadata (superblocks, GDT, bitmap blocks, inode tables) is
    // allocated but not owned by a parsed inode: informational only.
    expect(report.unreferencedClusterCount).toBeGreaterThan(0);
    expect(describeConsistency(report)).toContain('inode(s) agree with the block allocation map');
    expect(describeConsistency(report)).toContain('allocated block(s) claimed by no inode');
  });

  it('finds a file block marked free in the block bitmap', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const data = Buffer.from(fx.data);
    const group0 = fx.groups[0];
    const local = fx.helloDataBlock - group0.start;
    const bitmapOffset = group0.blockBitmap * fx.blockSize;
    data[bitmapOffset + (local >> 3)] &= ~(1 << (local & 7));

    const report = checkExtConsistency(extResizeReader(data));
    expect(report.ok).toBe(false);
    expect(report.claimedButFree.some((i) => i.cluster === fx.helloDataBlock && i.recordNumber === 3)).toBe(true);
    expect(describeConsistency(report)).toContain('block(s) are allocated to an inode but marked free');
    expect(describeConsistency(report)).toContain('should not be relied on');
  });

  it('finds a block claimed by two inodes', () => {
    const fx = buildExtResizeFixture({ groupCount: 2 });
    const data = Buffer.from(fx.data);
    // Point hello.txt's sole extent at the root directory's data block.
    const inodeOffset = fx.groups[0].inodeTable * fx.blockSize + (3 - 1) * fx.inodeSize;
    data.writeUInt32LE(fx.rootDataBlock, inodeOffset + 0x3c);

    const report = checkExtConsistency(extResizeReader(data));
    expect(report.ok).toBe(false);
    // Root inode 2 is walked first, so inode 3 is the second claimant.
    expect(report.doubleClaimed.some((i) => i.cluster === fx.rootDataBlock && i.recordNumber === 3)).toBe(true);
    expect(describeConsistency(report)).toContain('block(s) are claimed by more than one inode');
  });

  it('reports a non-ext volume as not checked instead of OK', () => {
    const report = checkExtConsistency(extResizeReader(Buffer.alloc(4096)));
    expect(report.ok).toBe(true);
    expect(report.truncated).toContain('not an ext2/3/4 volume');
    expect(describeConsistency(report)).toContain('could not be checked');

    const dispatched = checkFilesystemConsistency(extResizeReader(Buffer.alloc(4096)));
    expect(dispatched.truncated).toContain('not an NTFS');
  });

  describe('through an image', () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-ext-consistency-'));
    });
    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it('checks an ext4 partition inside a .opbs image', () => {
      const fx = buildExtResizeFixture({ groupCount: 2 });
      const imagePath = path.join(dir, 'ext.opbs');
      writeImageFromBytes(imagePath, fx.data, 4096, COMPRESSION_NONE);
      const report = checkImageConsistency(imagePath, 0);
      expect(report?.filesystem).toBe('ext');
      expect(report?.ok).toBe(true);
    });

    it('reports an inconsistent ext image through the same entry point', () => {
      const fx = buildExtResizeFixture({ groupCount: 2 });
      const corrupt = Buffer.from(fx.data);
      const local = fx.helloDataBlock - fx.groups[0].start;
      corrupt[fx.groups[0].blockBitmap * fx.blockSize + (local >> 3)] &= ~(1 << (local & 7));
      const imagePath = path.join(dir, 'ext-bad.opbs');
      writeImageFromBytes(imagePath, corrupt, 4096, COMPRESSION_NONE);
      const report = checkImageConsistency(imagePath, 0);
      expect(report?.ok).toBe(false);
      expect(report?.claimedButFree.some((i) => i.recordNumber === 3)).toBe(true);
    });
  });
});
