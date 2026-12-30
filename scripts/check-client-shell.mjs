#!/usr/bin/env node
// Budgets the JavaScript every page under the Milo shell downloads before
// its own route code: the client entry, the root route and the Milo layout,
// each with its static imports. A barrel import in the shell or an eager
// Sentry integration shows up here as a jump in gzipped size (#964).
//
// Reads React Router's client manifest from the build, whose `imports` list
// is already the full set of statically imported chunks for each module.
// Dynamic imports are not counted, since they load later.
//
// Usage: node scripts/check-client-shell.mjs [client-build-dir]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

// Measured at 526.9 KB after #964. Raise it only with a reason in the PR.
const BUDGET_KB = 545;
const LAYOUT_ROUTE_ID = 'layouts/milo.layout';

const clientDir = path.resolve(process.argv[2] ?? 'build/client');
const assetsDir = path.join(clientDir, 'assets');

function readManifest() {
  const file = readdirSync(assetsDir).find((name) => /^manifest-.*\.js$/.test(name));
  if (!file) {
    throw new Error(`No React Router manifest in ${assetsDir}. Run \`pnpm build\` first.`);
  }
  const source = readFileSync(path.join(assetsDir, file), 'utf8');
  const json = source.replace(/^window\.__reactRouterManifest=/, '').replace(/;\s*$/, '');
  return JSON.parse(json);
}

function chunksOf(entry, label) {
  if (!entry?.module) throw new Error(`Manifest has no module for ${label}.`);
  return [entry.module, ...(entry.imports ?? [])];
}

const sizeCache = new Map();
function gzipBytes(chunk) {
  if (!sizeCache.has(chunk)) {
    const file = path.join(clientDir, chunk.replace(/^\//, ''));
    sizeCache.set(chunk, gzipSync(readFileSync(file)).length);
  }
  return sizeCache.get(chunk);
}

const sum = (chunks) => chunks.reduce((total, chunk) => total + gzipBytes(chunk), 0);
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

const manifest = readManifest();
const groups = [
  ['entry', chunksOf(manifest.entry, 'entry')],
  ['root', chunksOf(manifest.routes.root, 'root')],
  ['milo layout', chunksOf(manifest.routes[LAYOUT_ROUTE_ID], LAYOUT_ROUTE_ID)],
];

// Each group is shown with its own static imports, then the total counts
// every chunk once, the way the browser downloads it.
const seen = new Set();
for (const [label, chunks] of groups) {
  const added = chunks.filter((chunk) => !seen.has(chunk));
  added.forEach((chunk) => seen.add(chunk));
  console.log(
    `${label.padEnd(12)} ${kb(sum(chunks)).padStart(10)} with imports, ${kb(sum(added)).padStart(10)} not already loaded`
  );
}

const total = sum([...seen]);
console.log(`${'total'.padEnd(12)} ${kb(total).padStart(10)} gzip across ${seen.size} chunks`);
console.log(`${'budget'.padEnd(12)} ${kb(BUDGET_KB * 1024).padStart(10)}`);

if (total > BUDGET_KB * 1024) {
  console.error(
    `\nThe Milo shell loads ${kb(total)} of JS before any route code, over the ${BUDGET_KB} KB budget.` +
      '\nLook for a barrel import or an eagerly loaded library in the entry, root or layout. See #964.'
  );
  process.exit(1);
}
