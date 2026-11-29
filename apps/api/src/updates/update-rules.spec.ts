import type { UpdateChannel, UpdateComponent } from '@maris/contracts';
import {
  channelsFor,
  chooseOffers,
  compareSemver,
  feedUrlOf,
  downloadUrlOf,
  inRollout,
  publishBlockers,
  rolloutBucket,
  sbomFromPackageJsons,
  sbomHash,
  versionOfTag,
  type FeedPkg,
} from './update-rules';

const INSTALL = '11111111-1111-4111-8111-111111111111';
let n = 0;
function pkg(over: Partial<FeedPkg> = {}): FeedPkg {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    component: 'server' as UpdateComponent,
    name: 'server',
    version: '1.0.0',
    channel: 'stable' as UpdateChannel,
    status: 'published',
    compatibility: { minServerVersion: null, fromVersion: null, notes: '' },
    rolloutPercent: 100,
    canary: [],
    paused: false,
    ...over,
  };
}

describe('update rules', () => {
  it('orders versions by Semantic Versioning', () => {
    const sorted = ['1.0.0', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '0.9.9', '1.10.0', '1.2.0', '1.0.0-alpha.beta'].sort(compareSemver);
    expect(sorted).toEqual(['0.9.9', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.2.0', '1.10.0']);
    expect(compareSemver('1.0.0+build.5', '1.0.0')).toBe(0);
    expect(() => compareSemver('v1', '1.0.0')).toThrow();
    expect(versionOfTag('v0.3.1')).toBe('0.3.1');
    expect(versionOfTag('release-1')).toBeNull();
  });

  it('rolls out to canary installs first, then a stable share of the rest', () => {
    expect(channelsFor('beta')).toEqual(['beta', 'stable']);
    expect(channelsFor('demo')).toEqual(['demo']);
    const p = pkg({ rolloutPercent: 0 });
    expect(inRollout(p, INSTALL)).toBe(false);
    expect(inRollout({ ...p, canary: [INSTALL] }, INSTALL)).toBe(true);
    expect(inRollout({ ...p, canary: [INSTALL], paused: true }, INSTALL)).toBe(false);
    expect(inRollout({ ...p, rolloutPercent: 100 }, INSTALL)).toBe(true);
    // The same install always falls in the same bucket; about half of many installs get 50 %.
    expect(rolloutBucket(INSTALL, p.id)).toBe(rolloutBucket(INSTALL, p.id));
    const ids = Array.from({ length: 2000 }, (_, i) => `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`);
    const share = ids.filter((id) => inRollout({ ...p, rolloutPercent: 50 }, id)).length / ids.length;
    expect(share).toBeGreaterThan(0.45);
    expect(share).toBeLessThan(0.55);
  });

  it('offers the newest fitting version, or the one before a withdrawn version', () => {
    const list = [
      pkg({ version: '1.1.0' }),
      pkg({ version: '1.2.0' }),
      pkg({ version: '1.3.0-beta.1', channel: 'beta' }),
      pkg({ version: '1.4.0', rolloutPercent: 0 }),
      pkg({ version: '1.5.0', status: 'draft' }),
      pkg({ component: 'worker', name: 'worker', version: '3.0.0', compatibility: { minServerVersion: '1.2.0', fromVersion: null, notes: '' } }),
      pkg({ component: 'plugin', name: 'ghi-chu', version: '2.0.0', compatibility: { minServerVersion: null, fromVersion: '1.5.0', notes: '' } }),
    ];
    const pick = (installed: Record<string, string>, channel: UpdateChannel = 'stable') =>
      chooseOffers(list, { installed, channel, installationId: INSTALL }).map((o) => `${o.pkg.component}:${o.pkg.version}${o.rollback ? ' (rollback)' : ''}`);
    // Worker 3.0.0 needs server 1.2.0; the plugin is not installed yet, so it is offered as is.
    expect(pick({ 'server:server': '1.0.0' })).toEqual(['plugin:2.0.0', 'server:1.2.0']);
    expect(pick({ 'server:server': '1.2.0' })).toEqual(['plugin:2.0.0', 'worker:3.0.0']);
    expect(pick({ 'server:server': '1.2.0' }, 'beta')).toEqual(['plugin:2.0.0', 'server:1.3.0-beta.1', 'worker:3.0.0']);
    expect(pick({ 'server:server': '1.2.0' }, 'demo')).toEqual([]);
    // Plugin 2.0.0 updates only from 1.5.0 or later.
    expect(pick({ 'server:server': '1.2.0', 'plugin:ghi-chu': '1.4.0' })).toEqual(['worker:3.0.0']);
    expect(pick({ 'server:server': '1.2.0', 'plugin:ghi-chu': '1.6.0' })).toEqual(['plugin:2.0.0', 'worker:3.0.0']);

    const withdrawn = [...list.slice(0, 2), pkg({ version: '1.3.0', status: 'withdrawn', rolloutPercent: 0 })];
    const back = chooseOffers(withdrawn, { installed: { 'server:server': '1.3.0' }, channel: 'stable', installationId: INSTALL });
    expect(back.map((o) => [o.pkg.version, o.rollback])).toEqual([['1.2.0', true]]);
    // Not on the withdrawn version: business as usual.
    expect(chooseOffers(withdrawn, { installed: { 'server:server': '1.1.0' }, channel: 'stable', installationId: INSTALL }).map((o) => o.pkg.version)).toEqual(['1.2.0']);
  });

  it('builds a bill of materials from the package.json files', () => {
    const sbom = sbomFromPackageJsons([
      { path: 'package.json', text: JSON.stringify({ name: 'maris', version: '0.1.0', license: 'UNLICENSED', devDependencies: { turbo: '2.5.0' } }) },
      { path: 'apps/api/package.json', text: JSON.stringify({ name: '@maris/api', version: '0.1.0', dependencies: { zod: '4.1.12', '@maris/db': 'workspace:*' } }) },
      { path: 'apps/web/package.json', text: JSON.stringify({ name: '@maris/web', dependencies: { zod: '4.1.12' } }) },
      { path: 'broken/package.json', text: '{' },
    ]);
    expect(sbom).toEqual([
      { name: '@maris/api', version: '0.1.0', license: null },
      { name: '@maris/web', version: '0.0.0', license: null },
      { name: 'maris', version: '0.1.0', license: 'UNLICENSED' },
      { name: 'turbo', version: '2.5.0', license: null },
      { name: 'zod', version: '4.1.12', license: null },
    ]);
    expect(sbomHash(sbom)).toBe(sbomHash([...sbom]));
    expect(sbomHash(sbom)).not.toBe(sbomHash(sbom.slice(1)));
  });

  it('lists what a package still lacks before it is published', () => {
    const ok = { component: 'server' as const, version: '1.0.0', changelog: 'x', migrationPlan: 'x', rollbackPlan: 'x', testReport: 'x', sbom: [1], file: 'k' };
    expect(publishBlockers(ok)).toEqual([]);
    expect(publishBlockers({ ...ok, migrationPlan: '' })).toHaveLength(1);
    expect(publishBlockers({ ...ok, component: 'skill', migrationPlan: '' })).toEqual([]);
    expect(publishBlockers({ ...ok, file: null, sbom: [], testReport: ' ' })).toHaveLength(3);
  });

  it('finds the Release Server of a license', () => {
    expect(feedUrlOf('https://maris.vn/api/v1/license/check')).toBe('https://maris.vn/api/v1/updates/feed');
    expect(feedUrlOf(null)).toBeNull();
    expect(feedUrlOf(null, 'https://khac.vn/api/v1/updates/feed')).toBe('https://khac.vn/api/v1/updates/feed');
    expect(downloadUrlOf('https://maris.vn/api/v1/updates/feed', 'abc')).toBe('https://maris.vn/api/v1/updates/download/abc');
  });
});
