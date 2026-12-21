'use strict';

// Verifies the restored target disk of a Linux rescue smoke test:
// an MBR signature + non-empty partition entry at the start, and the fixture's
// expected bytes at the captured partition offset.
//
// Usage: node scripts/linux-rescue/verify-target.js <target.img> <fixture-dir>

const fs = require('fs');
const path = require('path');

const [targetPath, fixtureDir] = process.argv.slice(2);
if (!targetPath || !fixtureDir) {
  console.error('usage: verify-target.js <target.img> <fixture-dir>');
  process.exit(2);
}

const fixture = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'fixture.json'), 'utf8'));
const expected = fs.readFileSync(path.join(fixtureDir, 'expected.bin'));

const fd = fs.openSync(targetPath, 'r');
const read = (offset, length) => {
  const buf = Buffer.alloc(length);
  fs.readSync(fd, buf, 0, length, offset);
  return buf;
};

try {
  const mbr = read(0, 512);
  if (mbr[510] !== 0x55 || mbr[511] !== 0xaa) {
    throw new Error(
      `no MBR signature on the restored target (got ${mbr[510].toString(16)} ${mbr[511].toString(16)})`
    );
  }
  if (mbr.subarray(446, 462).every((b) => b === 0)) {
    throw new Error('MBR has no partition entry');
  }
  const got = read(fixture.partitionOffset, expected.length);
  if (!got.equals(expected)) {
    throw new Error('restored bytes do not match the fixture');
  }
  console.log(
    `verified MBR + ${expected.length} restored bytes at offset ${fixture.partitionOffset}`
  );
} finally {
  fs.closeSync(fd);
}
