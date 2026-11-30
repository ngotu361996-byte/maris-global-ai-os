import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MARIS_VERSION } from '@maris/contracts';

/**
 * Release preparation (spec Part 37, Phase 14): one version in every part, a server package that is
 * the same bytes for the same commit, and a release workflow that only builds a draft from a tag.
 */
const ROOT = join(__dirname, '..', '..', '..');
const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };

describe('Sprint 51: release preparation', () => {
  it('every part has the version of the root package.json', () => {
    expect(root.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(execFileSync('node', ['scripts/version.mjs', 'check'], { cwd: ROOT, encoding: 'utf8' })).toContain(root.version);
    expect(MARIS_VERSION).toBe(root.version);
    for (const d of ['apps/api', 'apps/web', 'apps/worker', 'apps/desktop', 'packages/contracts', 'packages/db', 'packages/sdk', 'packages/loadtest']) {
      expect([d, JSON.parse(readFileSync(join(ROOT, d, 'package.json'), 'utf8')).version]).toEqual([d, root.version]);
    }
    expect(readFileSync(join(ROOT, 'apps/worker/src/metrics.ts'), 'utf8')).toContain(`AGENT_VERSION = '${root.version}'`);
    expect(JSON.parse(readFileSync(join(ROOT, 'apps/desktop/src-tauri/tauri.conf.json'), 'utf8')).version).toBe(root.version);
  });

  it('the server package is the committed source, the same bytes each time, with its checksum', () => {
    const outs = [mkdtempSync(join(tmpdir(), 'maris-pkg-')), mkdtempSync(join(tmpdir(), 'maris-pkg-'))];
    try {
      const files = outs.map((o) => execFileSync('bash', ['deploy/package.sh', o], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
      expect(files.map((f) => f.split('/').pop())).toEqual([`maris-server-${root.version}.tar.gz`, `maris-server-${root.version}.tar.gz`]);
      const sums = files.map((f) => createHash('sha256').update(readFileSync(f)).digest('hex'));
      expect(sums[1]).toBe(sums[0]);
      expect(readFileSync(join(outs[0]!, `SHA256SUMS-server-${root.version}.txt`), 'utf8')).toBe(`${sums[0]}  maris-server-${root.version}.tar.gz\n`);
      const list = execFileSync('tar', ['-tzf', files[0]!], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).split('\n');
      expect(list).toEqual(expect.arrayContaining(['./deploy/maris.sh', './deploy/compose.yaml', './apps/api/package.json', './packages/db/migrations/']));
      expect(list.filter((p) => /(^|\/)(\.env|node_modules|\.git)(\/|$)/.test(p))).toEqual([]);
      expect(readdirSync(outs[0]!).sort()).toEqual([`SHA256SUMS-server-${root.version}.txt`, `maris-server-${root.version}.tar.gz`]);
    } finally {
      for (const o of outs) rmSync(o, { recursive: true, force: true });
    }
  });

  it('the release workflow runs only on a version tag and makes a draft, without signing keys', () => {
    const wf = readFileSync(join(ROOT, '.github/workflows/release.yml'), 'utf8');
    const on = wf.slice(wf.indexOf('\non:'), wf.indexOf('\npermissions:'));
    expect(on).toContain("tags: ['v*']");
    expect(on).not.toMatch(/branches|pull_request|workflow_dispatch|schedule/);
    expect(wf).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(wf.match(/contents: write/g)).toHaveLength(1);
    expect(wf).toContain('gh release create "$GITHUB_REF_NAME" out/* --draft');
    expect(wf).toContain('[ "$GITHUB_REF_NAME" = "v$v" ]');
    expect(wf).not.toMatch(/secrets\.(?!GITHUB_TOKEN)/);
  });
});
