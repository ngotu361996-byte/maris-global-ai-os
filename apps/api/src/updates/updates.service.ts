import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  SEMVER,
  updatePackageCreateSchema,
  updateRolloutSchema,
  updateSettingsSchema,
  updateWithdrawSchema,
  type LicensePayload,
  type SbomComponent,
  type UpdateBusy,
  type UpdateChannel,
  type UpdateComponent,
  type UpdateDownload,
  type UpdateFeed,
  type UpdateFeedRequest,
  type UpdateInstallation,
  type UpdateManifest,
  type UpdateOffer,
  type UpdatePackage,
  type UpdatePackageCreateInput,
  type UpdateRolloutInput,
  type UpdateSettingsInput,
  type UpdateStatus,
  type UpdateWithdrawInput,
} from '@maris/contracts';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { DevService } from '../dev/dev.service';
import { ReleasesService } from '../dev/releases.service';
import { FileTooLargeError, LocalFileStorage } from '../files/file-storage';
import { GRACE_DAYS, verifySigned } from '../license/license-rules';
import { LicenseService } from '../license/license.service';
import {
  chooseOffers,
  compareSemver,
  componentKey,
  downloadUrlOf,
  feedUrlOf,
  publishBlockers,
  sbomFromPackageJsons,
  sbomHash,
  versionOfTag,
} from './update-rules';

const { aiTasks, devTasks, licenseIssued, tenants, updateClient, updateDownloads, updateInstallations, updatePackages, users, workerJobs, workflowRuns } = schema;
type PkgRow = typeof updatePackages.$inferSelect;
type DownloadRow = typeof updateDownloads.$inferSelect;
interface Ctx {
  tenantId: string;
  userId: string;
  ip: string | null;
}

const CHECK_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 30 * 60_000;
const DAY = 86_400_000;

function packageVersion(): string {
  try {
    const v = (JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')) as { version?: string }).version;
    return v && SEMVER.test(v) ? v : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/**
 * Release Server and update client (spec Part 37).
 *
 * The system owner's install (no trusted license key) is the Release Server: it builds packages
 * (from a release in Release Manager, or an uploaded file), signs each manifest with its license
 * issuer key and rolls them out on a channel. A licensed install asks the issuer named in its
 * license, accepts only answers and manifests signed with a key it trusts, downloads a package and
 * checks its SHA-256 before it is kept. Getting a package ready to install refuses while critical
 * work runs; the running server's version shows when it is installed.
 */
@Injectable()
export class UpdatesService {
  private readonly log = new Logger(UpdatesService.name);
  private readonly storage: LocalFileStorage;
  readonly serverVersion: string;

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly license: LicenseService,
    private readonly dev: DevService,
    private readonly releases: ReleasesService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.storage = new LocalFileStorage(join(config.FILE_STORAGE_DIR, 'updates'));
    this.serverVersion = config.MARIS_VERSION ?? packageVersion();
  }

  // ---------------------------------------------------------------- Release Server

  async create(ctx: Ctx, input: UpdatePackageCreateInput): Promise<UpdatePackage> {
    this.license.assertIssuer();
    const body = updatePackageCreateSchema.parse(input);
    const component = body.component;
    let name = body.name ?? (component === 'plugin' || component === 'skill' ? undefined : component);
    if (!name) throw new BadRequestException({ code: 'UPDATE_NAME_REQUIRED', message: 'Plugin và Skill cần tên gói' });
    let version = body.version;
    let changelog = body.changelog;
    let testReport = body.testReport;
    let sbom: SbomComponent[] = body.sbom;
    let file: { name: string; size: number; sha256: string; key: string } | null = null;
    let releaseId: string | null = null;
    if (body.fromReleaseId) {
      if (component !== 'server') throw new BadRequestException({ code: 'UPDATE_RELEASE_SERVER_ONLY', message: 'Chỉ gói máy chủ được tạo từ bản phát hành' });
      name = 'server';
      const r = await this.releases.releaseOne(ctx, body.fromReleaseId);
      if (r.status !== 'released') throw new ConflictException({ code: 'UPDATE_RELEASE_ROLLED_BACK', message: 'Bản phát hành này đã bị hoàn tác' });
      version ??= versionOfTag(r.version) ?? undefined;
      releaseId = r.id;
      if (!changelog) changelog = r.notes;
      if (!testReport) {
        const checks = (r.manifest.checks ?? {}) as Record<string, string>;
        testReport = [
          `Bản phát hành ${r.version} (${r.repoName}, commit ${r.commit.slice(0, 12)}), chữ ký phát hành ${r.verified ? 'hợp lệ' : 'KHÔNG khớp'}.`,
          ...Object.entries(checks).map(([k, v]) => `- ${k}: ${v}`),
        ].join('\n');
      }
      if (!sbom.length) sbom = sbomFromPackageJsons(await this.dev.packageFiles(ctx, r.repoId, r.commit));
      if (!version) throw new BadRequestException({ code: 'UPDATE_VERSION_REQUIRED', message: 'Thẻ phát hành không phải dạng X.Y.Z; nhập phiên bản' });
      const key = `${ctx.tenantId}/${uuidv7()}`;
      const staged = await this.receive(key, await this.dev.archive(ctx, r.repoId, r.commit));
      await staged.commit();
      file = { name: `maris-server-${version}.tar.gz`, size: staged.size, sha256: staged.sha256, key };
    }
    if (!version) throw new BadRequestException({ code: 'UPDATE_VERSION_REQUIRED', message: 'Nhập phiên bản (X.Y.Z)' });
    const id = uuidv7();
    try {
      await this.db.withContext(ctx, async (tx) => {
        await tx.insert(updatePackages).values({
          id,
          tenantId: ctx.tenantId,
          component,
          name: name!,
          version: version!,
          channel: body.channel,
          status: 'draft',
          changelog,
          compatibility: body.compatibility,
          migrationPlan: body.migrationPlan,
          rollbackPlan: body.rollbackPlan,
          testReport,
          sbom,
          fileName: file?.name ?? null,
          fileSize: file?.size ?? null,
          fileSha256: file?.sha256 ?? null,
          storageKey: file?.key ?? null,
          releaseId,
          createdBy: ctx.userId,
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'updates.package_created',
          targetType: 'update_package',
          targetId: id,
          metadata: { component, name, version, channel: body.channel, releaseId, sha256: file?.sha256 ?? null },
          ip: ctx.ip ?? null,
        });
      });
    } catch (e) {
      if (file) await this.storage.remove(file.key).catch(() => undefined);
      const err = e as { code?: string; cause?: { code?: string } };
      if ((err.code ?? err.cause?.code) === '23505')
        throw new ConflictException({ code: 'UPDATE_VERSION_EXISTS', message: `Đã có ${name} ${version} trên kênh này` });
      throw e;
    }
    return this.one(ctx, id);
  }

  /** The package's file, uploaded as the request body (drafts not built from a release). */
  async upload(ctx: Ctx, id: string, fileName: string, body: Readable): Promise<UpdatePackage> {
    this.license.assertIssuer();
    const name = fileName.replace(/[\\/\0]/g, '_').trim().slice(0, 200);
    if (!name) throw new BadRequestException({ code: 'FILE_BAD_REQUEST', message: 'Thiếu tên tệp' });
    const p = await this.db.withContext(ctx, (tx) => this.row(tx, ctx.tenantId, id));
    if (p.status !== 'draft') throw new ConflictException({ code: 'UPDATE_NOT_DRAFT', message: 'Chỉ sửa được bản nháp' });
    if (p.releaseId) throw new ConflictException({ code: 'UPDATE_FROM_RELEASE', message: 'Gói tạo từ bản phát hành đã có tệp' });
    const key = `${ctx.tenantId}/${uuidv7()}`;
    const staged = await this.receive(key, body);
    if (!staged.size) {
      await staged.discard();
      throw new BadRequestException({ code: 'FILE_EMPTY', message: 'Tệp rỗng' });
    }
    await staged.commit();
    const old = await this.db.withContext(ctx, async (tx) => {
      const cur = await this.row(tx, ctx.tenantId, id, true);
      if (cur.status !== 'draft') throw new ConflictException({ code: 'UPDATE_NOT_DRAFT', message: 'Chỉ sửa được bản nháp' });
      await tx.update(updatePackages).set({ fileName: name, fileSize: staged.size, fileSha256: staged.sha256, storageKey: key }).where(eq(updatePackages.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.file_uploaded',
        targetType: 'update_package',
        targetId: id,
        metadata: { fileName: name, size: staged.size, sha256: staged.sha256 },
        ip: ctx.ip ?? null,
      });
      return cur.storageKey;
    }).catch(async (e) => {
      await this.storage.remove(key).catch(() => undefined);
      throw e;
    });
    if (old) await this.storage.remove(old).catch(() => undefined);
    return this.one(ctx, id);
  }

  async remove(ctx: Ctx, id: string): Promise<void> {
    this.license.assertIssuer();
    const key = await this.db.withContext(ctx, async (tx) => {
      const p = await this.row(tx, ctx.tenantId, id, true);
      if (p.status !== 'draft') throw new ConflictException({ code: 'UPDATE_NOT_DRAFT', message: 'Chỉ xóa được bản nháp; gói đã phát hành thì rút lại' });
      await tx.delete(updatePackages).where(eq(updatePackages.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.package_deleted',
        targetType: 'update_package',
        targetId: id,
        metadata: { component: p.component, name: p.name, version: p.version },
        ip: ctx.ip ?? null,
      });
      return p.storageKey;
    });
    if (key) await this.storage.remove(key).catch(() => undefined);
  }

  async publish(ctx: Ctx, id: string, input: UpdateRolloutInput): Promise<UpdatePackage> {
    this.license.assertIssuer();
    const r = updateRolloutSchema.parse(input);
    await this.db.withContext(ctx, async (tx) => {
      const p = await this.row(tx, ctx.tenantId, id, true);
      if (p.status !== 'draft') throw new ConflictException({ code: 'UPDATE_NOT_DRAFT', message: 'Gói này đã phát hành' });
      const blockers = publishBlockers({ ...p, component: p.component as UpdateComponent, file: p.storageKey });
      if (blockers.length) throw new ConflictException({ code: 'UPDATE_BLOCKED', message: blockers.join('. '), details: blockers });
      const others = await tx
        .select({ version: updatePackages.version })
        .from(updatePackages)
        .where(
          and(
            eq(updatePackages.tenantId, ctx.tenantId),
            eq(updatePackages.component, p.component),
            eq(updatePackages.name, p.name),
            eq(updatePackages.channel, p.channel),
            inArray(updatePackages.status, ['published', 'withdrawn']),
          ),
        );
      const last = others.map((o) => o.version).sort(compareSemver).pop();
      if (last && compareSemver(p.version, last) <= 0)
        throw new ConflictException({ code: 'UPDATE_VERSION_OLD', message: `Phiên bản phải sau ${last} (đã phát hành trên kênh này)` });
      const [t] = await tx.select({ name: tenants.name }).from(tenants).where(eq(tenants.id, ctx.tenantId));
      const now = new Date();
      const manifest: UpdateManifest = {
        format: 'maris-update/1',
        id: p.id,
        publisher: ctx.tenantId,
        publisherName: t?.name ?? '',
        component: p.component as UpdateComponent,
        name: p.name,
        version: p.version,
        channel: p.channel as UpdateChannel,
        fileName: p.fileName!,
        size: p.fileSize!,
        sha256: p.fileSha256!,
        changelog: p.changelog,
        compatibility: p.compatibility,
        migrationPlan: p.migrationPlan,
        rollbackPlan: p.rollbackPlan,
        testReport: p.testReport,
        sbomSha256: sbomHash(p.sbom),
        sbomCount: p.sbom.length,
        publishedAt: now.toISOString(),
      };
      const signed = await this.license.signAsIssuer(tx, ctx.tenantId, manifest);
      await tx
        .update(updatePackages)
        .set({
          status: 'published',
          manifest: manifest as unknown as Record<string, unknown>,
          signature: signed.signature,
          keyFingerprint: signed.keyFingerprint,
          rolloutPercent: r.rolloutPercent,
          canary: [...new Set(r.canary)],
          paused: r.paused,
          publishedAt: now,
          publishedBy: ctx.userId,
        })
        .where(eq(updatePackages.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.published',
        targetType: 'update_package',
        targetId: id,
        metadata: { component: p.component, name: p.name, version: p.version, channel: p.channel, sha256: p.fileSha256, rolloutPercent: r.rolloutPercent, canary: r.canary.length },
        ip: ctx.ip ?? null,
      });
    });
    return this.one(ctx, id);
  }

  /** Changes who receives a published package (not signed: it never changes what is installed). */
  async rollout(ctx: Ctx, id: string, input: UpdateRolloutInput): Promise<UpdatePackage> {
    this.license.assertIssuer();
    const r = updateRolloutSchema.parse(input);
    await this.db.withContext(ctx, async (tx) => {
      const p = await this.row(tx, ctx.tenantId, id, true);
      if (p.status !== 'published') throw new ConflictException({ code: 'UPDATE_NOT_PUBLISHED', message: 'Gói chưa phát hành hoặc đã rút' });
      await tx.update(updatePackages).set({ rolloutPercent: r.rolloutPercent, canary: [...new Set(r.canary)], paused: r.paused }).where(eq(updatePackages.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.rollout_changed',
        targetType: 'update_package',
        targetId: id,
        metadata: { from: { rolloutPercent: p.rolloutPercent, paused: p.paused, canary: p.canary.length }, to: { rolloutPercent: r.rolloutPercent, paused: r.paused, canary: r.canary.length } },
        ip: ctx.ip ?? null,
      });
    });
    return this.one(ctx, id);
  }

  /** Withdraws a published package: installs on it are offered the version before it. */
  async withdraw(ctx: Ctx, id: string, input: UpdateWithdrawInput): Promise<UpdatePackage> {
    this.license.assertIssuer();
    const body = updateWithdrawSchema.parse(input);
    await this.db.withContext(ctx, async (tx) => {
      const p = await this.row(tx, ctx.tenantId, id, true);
      if (p.status !== 'published') throw new ConflictException({ code: 'UPDATE_NOT_PUBLISHED', message: 'Gói chưa phát hành hoặc đã rút' });
      await tx
        .update(updatePackages)
        .set({ status: 'withdrawn', withdrawnAt: new Date(), withdrawnBy: ctx.userId, withdrawReason: body.reason })
        .where(eq(updatePackages.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.withdrawn',
        targetType: 'update_package',
        targetId: id,
        metadata: { component: p.component, name: p.name, version: p.version, reason: body.reason },
        ip: ctx.ip ?? null,
      });
    });
    return this.one(ctx, id);
  }

  async list(ctx: Ctx): Promise<UpdatePackage[]> {
    this.license.assertIssuer();
    const rows = await this.db.withContext(ctx, (tx) =>
      tx.select().from(updatePackages).where(eq(updatePackages.tenantId, ctx.tenantId)).orderBy(desc(updatePackages.createdAt)).limit(500),
    );
    return this.out(ctx, rows);
  }

  async one(ctx: Ctx, id: string): Promise<UpdatePackage> {
    this.license.assertIssuer();
    const p = await this.db.withContext(ctx, (tx) => this.row(tx, ctx.tenantId, id));
    return (await this.out(ctx, [p]))[0]!;
  }

  async installations(ctx: Ctx): Promise<UpdateInstallation[]> {
    this.license.assertIssuer();
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select({ i: updateInstallations, customer: licenseIssued.customer })
        .from(updateInstallations)
        .leftJoin(licenseIssued, eq(licenseIssued.id, updateInstallations.licenseId))
        .where(eq(updateInstallations.tenantId, ctx.tenantId))
        .orderBy(desc(updateInstallations.lastSeen))
        .limit(1000);
      return rows.map(({ i, customer }) => ({
        installationId: i.installationId,
        customer: customer ?? '',
        licenseId: i.licenseId,
        channel: i.channel as UpdateChannel,
        versions: i.versions,
        lastSeen: i.lastSeen.toISOString(),
      }));
    });
  }

  /** The licensed install asking: the license must be the publisher's, valid and for this install. */
  private async licensed(tx: Tx, publisher: string, licenseId: string, installationId: string): Promise<void> {
    const [l] = await tx.select().from(licenseIssued).where(and(eq(licenseIssued.tenantId, publisher), eq(licenseIssued.id, licenseId)));
    if (!l) throw new NotFoundException({ code: 'LICENSE_NOT_FOUND', message: 'Máy chủ này không cấp bản quyền đó' });
    if (l.status === 'revoked') throw new ForbiddenException({ code: 'UPDATE_LICENSE_REVOKED', message: 'Bản quyền đã bị thu hồi' });
    const p = l.payload as unknown as LicensePayload;
    if (p.expiresAt && Date.parse(p.expiresAt) + GRACE_DAYS * DAY < Date.now())
      throw new ForbiddenException({ code: 'UPDATE_LICENSE_EXPIRED', message: 'Bản quyền đã hết hạn' });
    if (p.installationId && p.installationId !== installationId)
      throw new ForbiddenException({ code: 'UPDATE_WRONG_INSTALLATION', message: 'Bản quyền cấp cho bản cài khác' });
  }

  /** The signed list of packages an install is offered (public; the license is the credential). */
  async feed(input: UpdateFeedRequest): Promise<{ feed: UpdateFeed; signature: string; keyFingerprint: string }> {
    this.license.assertIssuer();
    const body = input;
    return this.db.withContext({ tenantId: body.issuer }, async (tx) => {
      await this.licensed(tx, body.issuer, body.licenseId, body.installationId);
      const rows = await tx
        .select()
        .from(updatePackages)
        .where(and(eq(updatePackages.tenantId, body.issuer), inArray(updatePackages.status, ['published', 'withdrawn'])));
      const chosen = chooseOffers(
        rows.map((r) => ({ ...r, component: r.component as UpdateComponent, channel: r.channel as UpdateChannel })),
        { installed: body.installed, channel: body.channel, installationId: body.installationId },
      );
      const offers: UpdateOffer[] = chosen.map(({ pkg, rollback }) => ({
        manifest: pkg.manifest as unknown as UpdateManifest,
        signature: pkg.signature!,
        rollback,
        sbom: pkg.sbom,
      }));
      const now = new Date();
      await tx
        .insert(updateInstallations)
        .values({
          tenantId: body.issuer,
          installationId: body.installationId,
          licenseId: body.licenseId,
          channel: body.channel,
          versions: body.installed,
          offered: offers.map((o) => o.manifest.id),
          firstSeen: now,
          lastSeen: now,
        })
        .onConflictDoUpdate({
          target: [updateInstallations.tenantId, updateInstallations.installationId],
          set: { licenseId: body.licenseId, channel: body.channel, versions: body.installed, offered: offers.map((o) => o.manifest.id), lastSeen: now },
        });
      const feed: UpdateFeed = { format: 'maris-update-feed/1', installationId: body.installationId, channel: body.channel, offers, checkedAt: now.toISOString() };
      const signed = await this.license.signAsIssuer(tx, body.issuer, feed);
      return { feed, ...signed };
    });
  }

  /** A package's file, for an install it was offered to. */
  async downloadFor(q: { issuer: string; licenseId: string; installationId: string; packageId: string }): Promise<{ stream: Readable; size: number; fileName: string; sha256: string }> {
    this.license.assertIssuer();
    const p = await this.db.withContext({ tenantId: q.issuer }, async (tx) => {
      await this.licensed(tx, q.issuer, q.licenseId, q.installationId);
      const [i] = await tx
        .select({ offered: updateInstallations.offered })
        .from(updateInstallations)
        .where(and(eq(updateInstallations.tenantId, q.issuer), eq(updateInstallations.installationId, q.installationId)));
      const [p] = await tx.select().from(updatePackages).where(and(eq(updatePackages.tenantId, q.issuer), eq(updatePackages.id, q.packageId)));
      if (!p || p.status !== 'published' || !p.storageKey || !i?.offered.includes(p.id))
        throw new NotFoundException({ code: 'UPDATE_NOT_OFFERED', message: 'Gói này không được cấp cho bản cài của bạn' });
      return p;
    });
    const { stream, size } = await this.storage.open(p.storageKey!);
    return { stream, size, fileName: p.fileName!, sha256: p.fileSha256! };
  }

  // ---------------------------------------------------------------- Client

  private async clientRow(tx: Tx, tenantId: string) {
    const [c] = await tx.select().from(updateClient).where(eq(updateClient.tenantId, tenantId));
    return c ?? null;
  }

  /** A stored feed, only if its signature still checks out against a trusted key. */
  private trustedFeed(c: { feed: Record<string, unknown> | null; feedSignature: string | null } | null, tenantId: string): UpdateFeed | null {
    if (!c?.feed || !c.feedSignature) return null;
    const keys = this.license.trustedKeys();
    const feed = c.feed as unknown as UpdateFeed;
    if (feed.format !== 'maris-update-feed/1' || feed.installationId !== tenantId) return null;
    return keys.some((k) => verifySigned(k, feed, c.feedSignature!)) ? feed : null;
  }

  manifestTrusted(m: UpdateManifest, signature: string): boolean {
    return m.format === 'maris-update/1' && this.license.trustedKeys().some((k) => verifySigned(k, m, signature));
  }

  private async mode(tx: Tx, tenantId: string): Promise<{ mode: UpdateStatus['mode']; payload: LicensePayload | null; feedUrl: string | null }> {
    if (!this.license.trustedKeys().length) return { mode: 'unmanaged', payload: null, feedUrl: null };
    const a = await this.license.activeLicense(tx, tenantId);
    const feedUrl = a ? feedUrlOf(a.payload.checkUrl, this.config.MARIS_UPDATE_URL) : null;
    if (!a || a.revoked || !feedUrl) return { mode: 'none', payload: a?.payload ?? null, feedUrl: null };
    return { mode: 'client', payload: a.payload, feedUrl };
  }

  /** Installed versions: the running server's, and other components marked installed here. */
  private async installed(tx: Tx, tenantId: string): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    const rows = await tx
      .select({ manifest: updateDownloads.manifest })
      .from(updateDownloads)
      .where(and(eq(updateDownloads.tenantId, tenantId), eq(updateDownloads.status, 'installed')))
      .orderBy(updateDownloads.installedAt);
    for (const r of rows) {
      const m = r.manifest as unknown as UpdateManifest;
      if (m.component !== 'server') out[componentKey(m.component, m.name)] = m.version;
    }
    out[componentKey('server', 'server')] = this.serverVersion;
    return out;
  }

  private async busy(tx: Tx, tenantId: string): Promise<UpdateBusy> {
    const n = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
    const count = sql<number>`count(*)::int`;
    return {
      aiTasks: await n(tx.select({ n: count }).from(aiTasks).where(and(eq(aiTasks.tenantId, tenantId), eq(aiTasks.status, 'running')))),
      workflowRuns: await n(tx.select({ n: count }).from(workflowRuns).where(and(eq(workflowRuns.tenantId, tenantId), eq(workflowRuns.status, 'running')))),
      workerJobs: await n(tx.select({ n: count }).from(workerJobs).where(and(eq(workerJobs.tenantId, tenantId), eq(workerJobs.status, 'running')))),
      devTasks: await n(tx.select({ n: count }).from(devTasks).where(and(eq(devTasks.tenantId, tenantId), eq(devTasks.status, 'running')))),
    };
  }

  async status(ctx: Ctx): Promise<UpdateStatus> {
    return this.db.withContext(ctx, async (tx) => {
      const m = await this.mode(tx, ctx.tenantId);
      // The server shows as installed once it runs the version of a package made ready.
      await tx
        .update(updateDownloads)
        .set({ status: 'installed', installedAt: new Date() })
        .where(
          and(
            eq(updateDownloads.tenantId, ctx.tenantId),
            inArray(updateDownloads.status, ['verified', 'ready']),
            sql`${updateDownloads.manifest}->>'component' = 'server'`,
            sql`${updateDownloads.manifest}->>'version' = ${this.serverVersion}`,
          ),
        );
      const c = await this.clientRow(tx, ctx.tenantId);
      const feed = this.trustedFeed(c, ctx.tenantId);
      const downloads = await tx.select().from(updateDownloads).where(eq(updateDownloads.tenantId, ctx.tenantId)).orderBy(desc(updateDownloads.downloadedAt)).limit(100);
      return {
        mode: m.mode,
        feedUrl: m.feedUrl,
        channel: (c?.channel ?? 'stable') as UpdateChannel,
        autoDownload: c?.autoDownload ?? false,
        installed: await this.installed(tx, ctx.tenantId),
        offers: m.mode === 'client' && feed ? feed.offers.map((o) => ({ ...o, verified: this.manifestTrusted(o.manifest, o.signature) })) : [],
        downloads: await this.downloadsOut(tx, downloads),
        lastCheck: c?.checkedAt ? { at: c.checkedAt.toISOString(), ok: !!c.checkOk, message: c.checkMessage } : null,
        busy: await this.busy(tx, ctx.tenantId),
      };
    });
  }

  async settings(ctx: Ctx, input: UpdateSettingsInput): Promise<UpdateStatus> {
    const body = updateSettingsSchema.parse(input);
    await this.db.withContext(ctx, async (tx) => {
      const c = await this.clientRow(tx, ctx.tenantId);
      await tx
        .insert(updateClient)
        .values({ tenantId: ctx.tenantId, channel: body.channel, autoDownload: body.autoDownload })
        .onConflictDoUpdate({
          target: updateClient.tenantId,
          // Another channel means another list: the old one no longer applies.
          set: { channel: body.channel, autoDownload: body.autoDownload, updatedAt: new Date(), ...(c && c.channel !== body.channel ? { feed: null, feedSignature: null } : {}) },
        });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.settings_changed',
        targetType: 'tenant',
        targetId: ctx.tenantId,
        metadata: { from: c ? { channel: c.channel, autoDownload: c.autoDownload } : null, to: body },
        ip: ctx.ip ?? null,
      });
    });
    return this.status(ctx);
  }

  /** Asks the Release Server; keeps the answer only if it is signed by a trusted key. */
  async check(ctx: Ctx): Promise<UpdateStatus> {
    const prep = await this.db.withContext(ctx, async (tx) => {
      const m = await this.mode(tx, ctx.tenantId);
      if (m.mode === 'unmanaged') throw new BadRequestException({ code: 'UPDATE_UNMANAGED', message: 'Đây là bản cài của chủ hệ thống: nơi phát hành cập nhật, không nhận cập nhật' });
      if (m.mode === 'none')
        throw new BadRequestException({ code: 'UPDATE_NO_SERVER', message: 'Cần một bản quyền trực tuyến còn hiệu lực để biết máy chủ cập nhật' });
      const c = await this.clientRow(tx, ctx.tenantId);
      return { ...m, channel: (c?.channel ?? 'stable') as UpdateChannel, autoDownload: c?.autoDownload ?? false, installed: await this.installed(tx, ctx.tenantId) };
    });
    let feed: UpdateFeed | null = null;
    let signature: string | null = null;
    let message: string | null = null;
    try {
      const res = await fetch(prep.feedUrl!, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ licenseId: prep.payload!.id, issuer: prep.payload!.issuer, installationId: ctx.tenantId, channel: prep.channel, installed: prep.installed }),
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
        redirect: 'error',
      });
      const json = (await res.json().catch(() => null)) as { feed?: UpdateFeed; signature?: string; error?: { message?: string } } | null;
      if (!res.ok) message = json?.error?.message ?? `Máy chủ cập nhật trả lỗi ${res.status}`;
      else if (!json?.feed || !json.signature || !this.trustedFeed({ feed: json.feed as unknown as Record<string, unknown>, feedSignature: json.signature }, ctx.tenantId) || json.feed.channel !== prep.channel)
        message = 'Câu trả lời của máy chủ cập nhật không có chữ ký hợp lệ';
      else {
        feed = json.feed;
        signature = json.signature;
      }
    } catch (e) {
      message = `Không liên lạc được máy chủ cập nhật: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    }
    await this.db.withContext(ctx, async (tx) => {
      const now = new Date();
      await tx
        .insert(updateClient)
        .values({ tenantId: ctx.tenantId, channel: prep.channel, autoDownload: prep.autoDownload, feed: feed as unknown as Record<string, unknown> | null, feedSignature: signature, checkedAt: now, checkOk: !!feed, checkMessage: message })
        .onConflictDoUpdate({
          target: updateClient.tenantId,
          set: { checkedAt: now, checkOk: !!feed, checkMessage: message, ...(feed ? { feed: feed as unknown as Record<string, unknown>, feedSignature: signature } : {}) },
        });
    });
    if (feed && prep.autoDownload) {
      const have = await this.db.withContext(ctx, (tx) =>
        tx.select({ p: updateDownloads.packageId }).from(updateDownloads).where(and(eq(updateDownloads.tenantId, ctx.tenantId), inArray(updateDownloads.status, ['verified', 'ready', 'installed']))),
      );
      for (const o of feed.offers)
        if (!have.some((h) => h.p === o.manifest.id)) await this.download(ctx, o.manifest.id).catch((e: unknown) => this.log.warn(`Auto download failed: ${String(e)}`));
    }
    return this.status(ctx);
  }

  /** Downloads an offered package and keeps it only if its signature and SHA-256 check out. */
  async download(ctx: Ctx, packageId: string): Promise<UpdateDownload> {
    const prep = await this.db.withContext(ctx, async (tx) => {
      const m = await this.mode(tx, ctx.tenantId);
      if (m.mode !== 'client') throw new BadRequestException({ code: 'UPDATE_NO_SERVER', message: 'Bản cài này không nhận cập nhật' });
      const feed = this.trustedFeed(await this.clientRow(tx, ctx.tenantId), ctx.tenantId);
      const offer = feed?.offers.find((o) => o.manifest.id === packageId);
      if (!offer) throw new NotFoundException({ code: 'UPDATE_NOT_OFFERED', message: 'Gói này không có trong danh sách cập nhật đã kiểm tra' });
      return { ...m, offer, installed: await this.installed(tx, ctx.tenantId) };
    });
    const { offer } = prep;
    const m = offer.manifest;
    const key = `${ctx.tenantId}/${uuidv7()}`;
    let error: string | null = null;
    let kept = false;
    if (!this.manifestTrusted(m, offer.signature)) error = 'Chữ ký của gói không hợp lệ: không tải';
    else if (sbomHash(offer.sbom) !== m.sbomSha256) error = 'Danh mục thành phần (SBOM) không khớp bản kê đã ký';
    else {
      try {
        const url = `${downloadUrlOf(prep.feedUrl!, m.id)}?${new URLSearchParams({ issuer: prep.payload!.issuer, licenseId: prep.payload!.id, installationId: ctx.tenantId })}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS), redirect: 'error' });
        if (!res.ok || !res.body) error = `Máy chủ cập nhật trả lỗi ${res.status}`;
        else {
          const staged = await this.receive(key, Readable.fromWeb(res.body as unknown as WebReadableStream));
          if (staged.sha256 !== m.sha256 || staged.size !== m.size) {
            await staged.discard();
            error = `Checksum không khớp (SHA-256 ${staged.sha256.slice(0, 16)}…, cần ${m.sha256.slice(0, 16)}…): tệp đã bị bỏ`;
          } else {
            await staged.commit();
            kept = true;
          }
        }
      } catch (e) {
        error = e instanceof HttpException ? String((e.getResponse() as { message?: string }).message ?? e.message) : `Tải không được: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
      }
    }
    const id = uuidv7();
    await this.db.withContext(ctx, async (tx) => {
      await tx.insert(updateDownloads).values({
        id,
        tenantId: ctx.tenantId,
        packageId: m.id,
        manifest: m as unknown as Record<string, unknown>,
        signature: offer.signature,
        storageKey: kept ? key : null,
        status: kept ? 'verified' : 'failed',
        error,
        rollback: offer.rollback,
        previousVersion: prep.installed[componentKey(m.component, m.name)] ?? null,
        downloadedBy: ctx.userId,
      });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: kept ? 'updates.downloaded' : 'updates.download_failed',
        targetType: 'update_download',
        targetId: id,
        metadata: { packageId: m.id, component: m.component, name: m.name, version: m.version, sha256: m.sha256, rollback: offer.rollback, error },
        ip: ctx.ip ?? null,
      });
    });
    return this.downloadOne(ctx, id);
  }

  /**
   * Gets a verified package ready to install, checking its file again first. Refused while AI
   * tasks, workflow runs, worker jobs or coding tasks run (spec Part 37).
   */
  async ready(ctx: Ctx, id: string): Promise<UpdateDownload> {
    const d = await this.db.withContext(ctx, async (tx) => {
      const d = await this.downloadRow(tx, ctx.tenantId, id);
      if (d.status !== 'verified') throw new ConflictException({ code: 'UPDATE_NOT_VERIFIED', message: 'Chỉ gói đã tải và xác minh mới chuẩn bị cài được' });
      const busy = await this.busy(tx, ctx.tenantId);
      if (Object.values(busy).some((n) => n > 0))
        throw new ConflictException({ code: 'UPDATE_BUSY', message: 'Đang có công việc quan trọng chạy; chờ xong rồi cài', details: busy });
      return d;
    });
    const m = d.manifest as unknown as UpdateManifest;
    const sha = await this.hashOf(d.storageKey!);
    const ok = sha === m.sha256 && this.manifestTrusted(m, d.signature);
    await this.db.withContext(ctx, async (tx) => {
      await tx
        .update(updateDownloads)
        .set(ok ? { status: 'ready', readyAt: new Date(), readyBy: ctx.userId } : { status: 'failed', error: 'Tệp đã đổi sau khi tải: SHA-256 không còn khớp' })
        .where(eq(updateDownloads.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: ok ? 'updates.ready' : 'updates.verify_failed',
        targetType: 'update_download',
        targetId: id,
        metadata: { component: m.component, name: m.name, version: m.version, sha256: sha },
        ip: ctx.ip ?? null,
      });
    });
    if (!ok) throw new ConflictException({ code: 'UPDATE_CHECKSUM', message: 'Tệp đã đổi sau khi tải: SHA-256 không còn khớp' });
    return this.downloadOne(ctx, id);
  }

  /** A person confirms a desktop, worker, plugin or skill package was installed (the server's own shows by itself). */
  async markInstalled(ctx: Ctx, id: string): Promise<UpdateDownload> {
    await this.db.withContext(ctx, async (tx) => {
      const d = await this.downloadRow(tx, ctx.tenantId, id);
      const m = d.manifest as unknown as UpdateManifest;
      if (m.component === 'server') throw new BadRequestException({ code: 'UPDATE_SERVER_AUTO', message: 'Phiên bản máy chủ được nhận ra khi máy chủ chạy bản mới' });
      if (d.status !== 'ready') throw new ConflictException({ code: 'UPDATE_NOT_READY', message: 'Chuẩn bị cài gói này trước' });
      await tx.update(updateDownloads).set({ status: 'installed', installedAt: new Date() }).where(eq(updateDownloads.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'updates.installed',
        targetType: 'update_download',
        targetId: id,
        metadata: { component: m.component, name: m.name, version: m.version, previous: d.previousVersion, rollback: d.rollback },
        ip: ctx.ip ?? null,
      });
    });
    return this.downloadOne(ctx, id);
  }

  /** The verified file, for whoever installs it. */
  async file(ctx: Ctx, id: string): Promise<{ stream: Readable; size: number; fileName: string }> {
    const d = await this.db.withContext(ctx, (tx) => this.downloadRow(tx, ctx.tenantId, id));
    if (!d.storageKey || d.status === 'failed') throw new NotFoundException({ code: 'UPDATE_NO_FILE', message: 'Không có tệp đã xác minh' });
    const { stream, size } = await this.storage.open(d.storageKey);
    return { stream, size, fileName: (d.manifest as unknown as UpdateManifest).fileName };
  }

  /** A stored, verified package file (used for Desktop updates). */
  openStored(storageKey: string) {
    return this.storage.open(storageKey);
  }

  // ---------------------------------------------------------------- helpers

  private async receive(key: string, body: Readable) {
    try {
      return await this.storage.putStream(key, body, this.config.UPDATE_MAX_MB * 1024 * 1024);
    } catch (e) {
      if (e instanceof FileTooLargeError) throw new PayloadTooLargeException({ code: 'FILE_TOO_LARGE', message: `Gói lớn hơn ${this.config.UPDATE_MAX_MB} MB` });
      throw e;
    }
  }

  private hashOf(key: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const h = createHash('sha256');
      createReadStream(this.storage.filePath(key))
        .on('data', (c) => h.update(c))
        .on('end', () => resolve(h.digest('hex')))
        .on('error', reject);
    });
  }

  private async row(tx: Tx, tenantId: string, id: string, lock = false): Promise<PkgRow> {
    const q = tx.select().from(updatePackages).where(and(eq(updatePackages.tenantId, tenantId), eq(updatePackages.id, id)));
    const [p] = lock ? await q.for('update') : await q;
    if (!p) throw new NotFoundException({ code: 'UPDATE_NOT_FOUND', message: 'Không tìm thấy gói cập nhật' });
    return p;
  }

  private async downloadRow(tx: Tx, tenantId: string, id: string): Promise<DownloadRow> {
    const [d] = await tx
      .select()
      .from(updateDownloads)
      .where(and(eq(updateDownloads.tenantId, tenantId), eq(updateDownloads.id, id)))
      .for('update');
    if (!d) throw new NotFoundException({ code: 'UPDATE_DOWNLOAD_NOT_FOUND', message: 'Không tìm thấy gói đã tải' });
    return d;
  }

  private async downloadOne(ctx: Ctx, id: string): Promise<UpdateDownload> {
    return this.db.withContext(ctx, async (tx) => (await this.downloadsOut(tx, [await this.downloadRow(tx, ctx.tenantId, id)]))[0]!);
  }

  private async names(tx: Tx, ids: (string | null)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((i): i is string => !!i))];
    if (!list.length) return new Map();
    return new Map((await tx.select({ id: users.id, n: users.displayName }).from(users).where(inArray(users.id, list))).map((u) => [u.id, u.n]));
  }

  private async downloadsOut(tx: Tx, rows: DownloadRow[]): Promise<UpdateDownload[]> {
    const names = await this.names(tx, rows.map((r) => r.readyBy));
    return rows.map((r) => ({
      id: r.id,
      packageId: r.packageId,
      manifest: r.manifest as unknown as UpdateManifest,
      status: r.status,
      error: r.error,
      rollback: r.rollback,
      previousVersion: r.previousVersion,
      downloadedAt: r.downloadedAt.toISOString(),
      readyAt: r.readyAt?.toISOString() ?? null,
      readyByName: r.readyBy ? (names.get(r.readyBy) ?? '') : null,
      installedAt: r.installedAt?.toISOString() ?? null,
    }));
  }

  private async out(ctx: Ctx, rows: PkgRow[]): Promise<UpdatePackage[]> {
    if (!rows.length) return [];
    return this.db.withContext(ctx, async (tx) => {
      const names = await this.names(tx, rows.map((r) => r.createdBy));
      const releaseIds = [...new Set(rows.map((r) => r.releaseId).filter((x): x is string => !!x))];
      const rel = releaseIds.length
        ? new Map((await tx.select({ id: schema.devReleases.id, v: schema.devReleases.version }).from(schema.devReleases).where(inArray(schema.devReleases.id, releaseIds))).map((r) => [r.id, r.v]))
        : new Map<string, string>();
      const inst = await tx.select({ versions: updateInstallations.versions, offered: updateInstallations.offered }).from(updateInstallations).where(eq(updateInstallations.tenantId, ctx.tenantId));
      return rows.map((r) => {
        const key = componentKey(r.component, r.name);
        return {
          id: r.id,
          component: r.component as UpdateComponent,
          name: r.name,
          version: r.version,
          channel: r.channel as UpdateChannel,
          status: r.status,
          changelog: r.changelog,
          compatibility: r.compatibility,
          migrationPlan: r.migrationPlan,
          rollbackPlan: r.rollbackPlan,
          testReport: r.testReport,
          sbom: r.sbom,
          file: r.fileName ? { name: r.fileName, size: r.fileSize ?? 0, sha256: r.fileSha256 ?? '' } : null,
          releaseId: r.releaseId,
          releaseVersion: r.releaseId ? (rel.get(r.releaseId) ?? null) : null,
          manifest: r.manifest as unknown as UpdateManifest | null,
          signature: r.signature,
          keyFingerprint: r.keyFingerprint,
          rolloutPercent: r.rolloutPercent,
          canary: r.canary,
          paused: r.paused,
          blockers: r.status === 'draft' ? publishBlockers({ ...r, component: r.component as UpdateComponent, file: r.storageKey }) : [],
          withdrawnAt: r.withdrawnAt?.toISOString() ?? null,
          withdrawReason: r.withdrawReason,
          installed: inst.filter((i) => i.versions[key] === r.version).length,
          offered: inst.filter((i) => i.offered.includes(r.id)).length,
          createdByName: names.get(r.createdBy) ?? '',
          createdAt: r.createdAt.toISOString(),
          publishedAt: r.publishedAt?.toISOString() ?? null,
        };
      });
    });
  }
}
