#!/usr/bin/env node
/**
 * One version for every part of MARIS (spec Part 37: one release, one number).
 *
 *   node scripts/version.mjs check          # every place agrees with package.json (exit 1 otherwise)
 *   node scripts/version.mjs set 1.0.1      # write the version everywhere
 *
 * The places: the root package.json (the source), every workspace package.json, the version plugins
 * are checked against (contracts MARIS_VERSION), the Worker's own version, the Desktop app (Tauri
 * config, Cargo workspace and lock file).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** [file, pattern whose group 1 is the version] */
const PLACES = [
  ['package.json', /^ {2}"version": "([^"]+)"/m],
  ...['apps/api', 'apps/web', 'apps/worker', 'apps/desktop', 'packages/contracts', 'packages/db', 'packages/sdk', 'packages/loadtest'].map((d) => [
    `${d}/package.json`,
    /^ {2}"version": "([^"]+)"/m,
  ]),
  ['packages/contracts/src/plugins.ts', /^export const MARIS_VERSION = '([^']+)';/m],
  ['apps/worker/src/metrics.ts', /^export const AGENT_VERSION = '([^']+)';/m],
  ['apps/desktop/src-tauri/tauri.conf.json', /^ {2}"version": "([^"]+)"/m],
  ['apps/desktop/Cargo.toml', /^version = "([^"]+)"/m],
  ['apps/desktop/Cargo.lock', /^name = "maris-desktop"\nversion = "([^"]+)"/m],
  ['apps/desktop/Cargo.lock', /^name = "maris-desktop-core"\nversion = "([^"]+)"/m],
];

export function read() {
  return PLACES.map(([file, re]) => {
    const m = readFileSync(join(ROOT, file), 'utf8').match(re);
    if (!m) throw new Error(`không tìm thấy số phiên bản trong ${file}`);
    return { file, version: m[1] };
  });
}

export function check() {
  const all = read();
  const want = all[0].version;
  return { version: want, wrong: all.filter((p) => p.version !== want) };
}

function set(v) {
  if (!SEMVER.test(v)) throw new Error(`phiên bản không hợp lệ: ${v} (dạng 1.2.3)`);
  for (const [file, re] of PLACES) {
    const path = join(ROOT, file);
    const text = readFileSync(path, 'utf8');
    writeFileSync(path, text.replace(re, (whole, old) => whole.replace(old, v)));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'set') {
    set(arg ?? '');
    console.log(`Đã đặt phiên bản ${arg}`);
  } else if (cmd === 'check') {
    const { version, wrong } = check();
    if (wrong.length) {
      console.error(`Phiên bản không khớp với ${version}:`);
      for (const w of wrong) console.error(`  ${w.file}: ${w.version}`);
      process.exit(1);
    }
    console.log(`Mọi phần đều ở phiên bản ${version}`);
  } else {
    console.error('Dùng: node scripts/version.mjs check | set <phiên bản>');
    process.exit(2);
  }
}
