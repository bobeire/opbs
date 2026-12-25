'use strict';

// Builds the small synthetic backup used by the Linux rescue payload proof:
//   image.opbs    - two 16 KiB blocks captured from a mocked source disk
//   expected.bin  - the bytes that must land at the target partition offset
//   restore.json  - the staged restore config the guest runs
//   fixture.json  - offsets/sizes for the host verifier
//
// Usage:
//   node scripts/linux-rescue/make-test-image.js <outdir> [imagePathInGuest]
//
// Requires a built `dist/` (npm run build:main). The backup uses a mocked
// native readBlocks, so no source disk is needed; compression is disabled.

const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.resolve(process.argv[2] || '.');
const IMAGE_PATH_IN_GUEST = process.argv[3] || '/restore/image.opbs';

const BLOCK = 16 * 1024;
const BLOCKS = 2;
const PARTITION_INDEX = 2;
// Far enough into a 128 MiB test disk that the partition sits after any
// partition-table area (same placement the restore-to-file test uses).
const PARTITION_OFFSET = 122683392;
const SEED = 3;

function blockPattern(seed, size) {
  const buf = Buffer.alloc(size);
  for (let i = 0; i < size; i++) {
    buf[i] = (seed * 31 + i * 7) & 0xff;
  }
  return buf;
}

async function main() {
  const { runBackupJob } = require(path.join(REPO_ROOT, 'dist', 'helper', 'job-runner.js'));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'opbs-rescue-fixture-'));
  try {
    const workImage = path.join(work, 'image.opbs');
    const jobPath = path.join(work, 'backup-job.json');
    const resultPath = path.join(work, 'backup-result.json');
    const progressPath = path.join(work, 'backup-progress.json');
    const cancelPath = path.join(work, 'cancel');

    fs.writeFileSync(
      jobPath,
      JSON.stringify({
        type: 'backup',
        imagePath: workImage,
        blockSize: BLOCK,
        compressionLevel: 0,
        verificationEnabled: false,
        // No VSS in the Linux rescue/CI environment: the synthetic fixture is
        // an explicit live capture, so the image carries the inconsistent flag.
        allowInconsistentCapture: true,
        partitions: [
          {
            diskIndex: 0,
            partitionIndex: PARTITION_INDEX,
            size: BLOCK * BLOCKS,
            offset: PARTITION_OFFSET,
            label: `Partition ${PARTITION_INDEX}`,
            readSource: 'physical'
          }
        ]
      })
    );

    const mockNative = {
      createSnapshot: () => ({ id: 'snap', devicePath: '/dev/opbs-mock' }),
      deleteSnapshot: () => true,
      getPhysicalDrivePath: (diskIndex) => `/dev/opbs-mock${diskIndex}`,
      writeBlocks: () => 0,
      readBlocks: (_device, _offset, length) => blockPattern(SEED, Number(length))
    };

    await runBackupJob(jobPath, resultPath, progressPath, cancelPath, mockNative);
    const result = JSON.parse(fs.readFileSync(resultPath, 'utf-8'));
    if (!result.ok) {
      throw new Error(`synthetic backup failed: ${result.error ?? 'unknown error'}`);
    }
    if (!fs.existsSync(workImage)) {
      throw new Error(`synthetic backup wrote no image at ${workImage}`);
    }

    const imagePath = path.join(OUT_DIR, 'image.opbs');
    fs.copyFileSync(workImage, imagePath);

    const blockBytes = blockPattern(SEED, BLOCK);
    const expected = Buffer.concat(Array.from({ length: BLOCKS }, () => blockBytes));
    fs.writeFileSync(path.join(OUT_DIR, 'expected.bin'), expected);

    fs.writeFileSync(
      path.join(OUT_DIR, 'restore.json'),
      JSON.stringify(
        {
          imagePath: IMAGE_PATH_IN_GUEST,
          targetDiskIndex: 0,
          targetPartitions: [PARTITION_INDEX],
          tableScheme: 'mbr',
          verifyBeforeWrite: false,
          verifyAfterRestore: true,
          validateAfterWrite: true
        },
        null,
        2
      ) + '\n'
    );

    fs.writeFileSync(
      path.join(OUT_DIR, 'fixture.json'),
      JSON.stringify(
        {
          blockSize: BLOCK,
          blocks: BLOCKS,
          partitionIndex: PARTITION_INDEX,
          partitionOffset: PARTITION_OFFSET,
          bytes: expected.length,
          imageBytes: fs.statSync(imagePath).size
        },
        null,
        2
      ) + '\n'
    );

    console.log(`wrote fixture to ${OUT_DIR} (${fs.statSync(imagePath).size} byte image, ${expected.length} expected bytes)`);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exit(1);
});
