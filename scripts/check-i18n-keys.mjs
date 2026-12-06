#!/usr/bin/env node
/**
 * i18n key coverage for both catalogs.
 *
 * - Main (`src/main/i18n/catalog.ts`): every `main.*` key must be both defined
 *   and referenced. Fails on drift in either direction.
 * - Renderer (`src/renderer/lib/i18n/catalog.ts`): every key must be referenced
 *   from renderer source and every referenced key must exist.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MAIN_CATALOG = 'src/main/i18n/catalog.ts';
const RENDERER_CATALOG = 'src/renderer/lib/i18n/catalog.ts';

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function definedKeys(catalogFile, prefix) {
  const source = fs.readFileSync(path.join(root, catalogFile), 'utf8');
  return new Set(
    [...source.matchAll(/'([^']+)':/g)]
      .map((match) => match[1])
      .filter((key) => key.startsWith(prefix))
  );
}

function sourceFiles(dir, catalogFile) {
  const catalogPath = path.join(root, catalogFile);
  return walk(path.join(root, dir)).filter((file) => path.resolve(file) !== path.resolve(catalogPath));
}

function quotedStrings(files) {
  const found = new Set();
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/'([^'\n]+)'|"([^"\n]+)"/g)) {
      found.add(match[1] ?? match[2]);
    }
  }
  return found;
}

function directCalls(files) {
  const found = new Set();
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*'([^']+)'|\bt\(\s*"([^"]+)"/g)) {
      found.add(match[1] ?? match[2]);
    }
  }
  return found;
}

let failed = false;

function report(label, defined, used, { failOnUnused }) {
  const missing = [...used].filter((key) => !defined.has(key)).sort();
  const unused = [...defined].filter((key) => !used.has(key)).sort();
  console.log(`\n[${label}] defined ${defined.size}, used ${used.size}`);
  console.log(`  missing: ${missing.length ? missing.join(', ') : 'none'}`);
  console.log(`  unused:  ${unused.length ? unused.join(', ') : 'none'}`);
  if (missing.length) failed = true;
  if (failOnUnused && unused.length) failed = true;
}

const mainDefined = definedKeys(MAIN_CATALOG, 'main.');
const mainFiles = sourceFiles('src/main', MAIN_CATALOG);
const mainQuoted = quotedStrings(mainFiles);
const mainUsed = new Set([...mainDefined].filter((key) => mainQuoted.has(key)));
report('main', mainDefined, new Set([...mainUsed, ...directCalls(mainFiles)]), { failOnUnused: true });

const rendererDefined = definedKeys(RENDERER_CATALOG, '');
const rendererFiles = sourceFiles('src/renderer', RENDERER_CATALOG);
const rendererQuoted = quotedStrings(rendererFiles);
const rendererUsed = new Set(
  [...rendererDefined].filter((key) => rendererQuoted.has(key))
);
report('renderer', rendererDefined, new Set([...rendererUsed, ...directCalls(rendererFiles)]), {
  failOnUnused: true
});

if (failed) {
  console.error('\ni18n key check failed');
  process.exit(1);
}
console.log('\ni18n key check passed');
