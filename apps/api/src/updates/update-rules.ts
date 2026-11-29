import { createHash } from 'node:crypto';
import { SEMVER, type SbomComponent, type UpdateChannel, type UpdateCompatibility, type UpdateComponent } from '@maris/contracts';
import { canonical } from '../license/license-rules';

/**
 * Rules of the Release Server (spec Part 37), kept apart so they can be tested on their own:
 * versions, channels, staged rollout, which package an install is offered, the SBOM and what
 * blocks a package from being published.
 */

/** Semantic Versioning precedence: <0, 0, >0. Build metadata is ignored. */
export function compareSemver(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) throw new Error(`not a semantic version: ${!pa ? a : b}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return Math.sign(d);
  }
  const ra = pa[4];
  const rb = pb[4];
  if (!ra || !rb) return ra === rb ? 0 : ra ? -1 : 1;
  const xa = ra.split('.');
  const xb = rb.split('.');
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    const x = xa[i];
    const y = xb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny && Number(x) !== Number(y)) return Math.sign(Number(x) - Number(y));
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** A tag like v1.2.3 as a version. */
export const versionOfTag = (tag: string): string | null => {
  const v = tag.replace(/^v/i, '');
  return SEMVER.test(v) ? v : null;
};

/** Which channels an install on a channel takes: beta also takes stable; DEMO only DEMO. */
export function channelsFor(channel: UpdateChannel): UpdateChannel[] {
  return channel === 'beta' ? ['beta', 'stable'] : [channel];
}

export const componentKey = (component: string, name: string) => `${component}:${name}`;

/** A stable bucket 0–99 for an install and a package: the same install stays in or out. */
export function rolloutBucket(installationId: string, packageId: string): number {
  return createHash('sha256').update(`${installationId}:${packageId}`).digest().readUInt32BE(0) % 100;
}

export interface RolloutPkg {
  id: string;
  rolloutPercent: number;
  canary: string[];
  paused: boolean;
}

/** Whether a published package reaches an install now: canary installs first, then a share of the rest. */
export function inRollout(p: RolloutPkg, installationId: string): boolean {
  if (p.paused) return false;
  if (p.canary.includes(installationId)) return true;
  return rolloutBucket(installationId, p.id) < p.rolloutPercent;
}

export interface FeedPkg extends RolloutPkg {
  component: UpdateComponent;
  name: string;
  version: string;
  channel: UpdateChannel;
  status: 'draft' | 'published' | 'withdrawn';
  compatibility: UpdateCompatibility;
}

/**
 * What an install is offered, one package per component: the newest published version above the
 * installed one in its rollout; or, when the installed version was withdrawn, the newest published
 * version below it (a rollback, offered to every install on it whatever the rollout).
 */
export function chooseOffers<T extends FeedPkg>(
  pkgs: T[],
  o: { installed: Record<string, string>; channel: UpdateChannel; installationId: string },
): { pkg: T; rollback: boolean }[] {
  const channels = channelsFor(o.channel);
  const server = o.installed[componentKey('server', 'server')];
  const fits = (p: T, current: string | undefined) =>
    (!p.compatibility.minServerVersion || (server !== undefined && compareSemver(server, p.compatibility.minServerVersion) >= 0)) &&
    (!p.compatibility.fromVersion || current === undefined || compareSemver(current, p.compatibility.fromVersion) >= 0);
  const groups = new Map<string, T[]>();
  for (const p of pkgs) {
    if (!channels.includes(p.channel)) continue;
    const k = componentKey(p.component, p.name);
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  const out: { pkg: T; rollback: boolean }[] = [];
  for (const [k, list] of groups) {
    const current = o.installed[k];
    const published = list.filter((p) => p.status === 'published').sort((a, b) => compareSemver(b.version, a.version));
    const withdrawn = current !== undefined && list.some((p) => p.status === 'withdrawn' && p.version === current) && !published.some((p) => p.version === current);
    if (withdrawn) {
      const back = published.find((p) => compareSemver(p.version, current) < 0 && fits(p, undefined));
      if (back) out.push({ pkg: back, rollback: true });
      continue;
    }
    const next = published.find((p) => (current === undefined || compareSemver(p.version, current) > 0) && inRollout(p, o.installationId) && fits(p, current));
    if (next) out.push({ pkg: next, rollback: false });
  }
  return out.sort((a, b) => componentKey(a.pkg.component, a.pkg.name).localeCompare(componentKey(b.pkg.component, b.pkg.name)));
}

/**
 * A bill of materials from the package.json files of a release: each workspace package with its
 * licence, then the dependencies it declares (as declared; the lockfile pins the exact versions).
 */
export function sbomFromPackageJsons(files: { path: string; text: string }[]): SbomComponent[] {
  const seen = new Map<string, SbomComponent>();
  for (const f of files) {
    let j: Record<string, unknown>;
    try {
      j = JSON.parse(f.text) as Record<string, unknown>;
    } catch {
      continue;
    }
    if (typeof j.name === 'string' && j.name) {
      seen.set(`${j.name}@${String(j.version ?? '0.0.0')}`, { name: j.name, version: String(j.version ?? '0.0.0'), license: typeof j.license === 'string' ? j.license : null });
    }
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      const deps = j[field];
      if (!deps || typeof deps !== 'object') continue;
      for (const [name, version] of Object.entries(deps as Record<string, unknown>)) {
        if (typeof version !== 'string' || version.startsWith('workspace:')) continue;
        const key = `${name}@${version}`;
        if (!seen.has(key)) seen.set(key, { name, version: version.slice(0, 100), license: null });
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

export const sbomHash = (sbom: SbomComponent[]): string => createHash('sha256').update(canonical(sbom)).digest('hex');

/** What still stops a package from being published (spec Part 37: what every release carries). */
export function publishBlockers(p: {
  component: UpdateComponent;
  version: string;
  changelog: string;
  migrationPlan: string;
  rollbackPlan: string;
  testReport: string;
  sbom: unknown[];
  file: unknown;
}): string[] {
  const b: string[] = [];
  if (!p.file) b.push('Chưa có tệp của gói');
  if (!p.changelog.trim()) b.push('Chưa có nhật ký thay đổi');
  if (p.component === 'server' && !p.migrationPlan.trim()) b.push('Gói máy chủ cần phương án migration (ghi “Không có migration” nếu không đổi database)');
  if (!p.rollbackPlan.trim()) b.push('Chưa có phương án hoàn tác');
  if (!p.testReport.trim()) b.push('Chưa có báo cáo kiểm thử');
  if (!p.sbom.length) b.push('Chưa có danh mục thành phần phần mềm (SBOM)');
  return b;
}

/** The Release Server of a license: its check URL with /license/check replaced. */
export function feedUrlOf(checkUrl: string | null, override?: string): string | null {
  if (override?.trim()) return override.trim();
  if (!checkUrl) return null;
  return checkUrl.replace(/\/license\/check$/, '/updates/feed');
}

/** The download address beside a feed URL. */
export const downloadUrlOf = (feedUrl: string, packageId: string) => feedUrl.replace(/\/updates\/feed$/, `/updates/download/${packageId}`);
