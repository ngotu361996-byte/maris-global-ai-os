import { BadRequestException, ConflictException, ForbiddenException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { and, desc, eq, gte, gt, inArray, isNull, ne, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  licenseActivateSchema,
  licenseCheckSchema,
  licenseIssueSchema,
  licenseRevokeSchema,
  type IssuedLicense,
  type LicenseActivateInput,
  type LicenseCheckAnswer,
  type LicenseCheckInput,
  type LicenseIssueInput,
  type LicenseIssuer,
  type LicenseLimits,
  type LicenseModule,
  type LicensePayload,
  type LicenseRevokeInput,
  type LicenseState,
  type LicenseStatus,
  type LicenseUsage,
} from '@maris/contracts';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import {
  canonical,
  decodeLicense,
  effective,
  encodeLicense,
  fingerprint,
  licenseState,
  parseTrustedKeys,
  trustedSigner,
  usableState,
  verifySigned,
  type LicenseDoc,
} from './license-rules';

const { aiFiles, aiProviderCalls, b2bDocuments, contentAssets, contentItemVersions, devices, invitations, licenseActivations, licenseIssued, licenseIssuerKeys, tenantMembers, users } = schema;
type ActivationRow = typeof licenseActivations.$inferSelect;
type IssuedRow = typeof licenseIssued.$inferSelect;
type KeyRow = typeof licenseIssuerKeys.$inferSelect;
interface Ctx {
  tenantId: string;
  userId: string;
  ip?: string | null;
}

const KEY_SCOPE = 'license.issuer_key';
const CACHE_MS = 15_000;
const CHECK_EVERY_MS = 24 * 3600_000;
const CHECK_TIMEOUT_MS = 10_000;
const GB = 1024 ** 3;

export interface Effective {
  state: LicenseState;
  limits: LicenseLimits;
  modules: LicenseModule[];
}

/**
 * License Engine (spec Part 35).
 *
 * On a licensed install (MARIS_LICENSE_PUBLIC_KEYS set), one activated license per tenant decides
 * which modules open (TenantGuard drops the permissions of the others) and the limits on users,
 * devices, AI spending and stored files. Without a usable license only the install's own
 * management works. On the system owner's install (no trusted keys) nothing is limited, and the
 * owner can issue licenses: signed with the tenant's Ed25519 key, sealed in the Secret Vault.
 */
@Injectable()
export class LicenseService {
  private readonly log = new Logger(LicenseService.name);
  private readonly cache = new Map<string, { at: number; value: Effective }>();
  private readonly checking = new Set<string>();

  constructor(
    private readonly db: DbService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  trustedKeys(): string[] {
    return parseTrustedKeys(this.config.MARIS_LICENSE_PUBLIC_KEYS);
  }

  // ----------------------------------------------------------------------------- this install

  /** What applies to a tenant now (cached for a few seconds; every request asks). */
  async effective(tenantId: string): Promise<Effective> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    const value = await this.db.withContext({ tenantId }, async (tx) => this.compute(tenantId, await this.active(tx, tenantId)));
    this.cache.set(tenantId, { at: Date.now(), value });
    return value;
  }

  private compute(tenantId: string, a: ActivationRow | null): Effective {
    const trusted = this.trustedKeys();
    const p = a && trustedSigner({ payload: a.payload as unknown as LicensePayload, signature: a.signature, keyFingerprint: a.keyFingerprint }, trusted) ? (a.payload as unknown as LicensePayload) : null;
    const { state } = licenseState(p, { managed: trusted.length > 0, revoked: !!a?.revokedAt, installationId: tenantId });
    return { state, ...effective(state, p) };
  }

  private async active(tx: Tx, tenantId: string): Promise<ActivationRow | null> {
    const [a] = await tx
      .select()
      .from(licenseActivations)
      .where(and(eq(licenseActivations.tenantId, tenantId), eq(licenseActivations.status, 'active')));
    return a ?? null;
  }

  async status(ctx: Ctx): Promise<LicenseStatus> {
    const out = await this.db.withContext(ctx, async (tx) => {
      const a = await this.active(tx, ctx.tenantId);
      const e = this.compute(ctx.tenantId, a);
      const payload = a ? (a.payload as unknown as LicensePayload) : null;
      const signed = !!a && e.state !== 'missing';
      const [by] = a ? await tx.select({ n: users.displayName }).from(users).where(eq(users.id, a.activatedBy)) : [];
      return {
        status: {
          state: e.state,
          usable: usableState(e.state),
          installationId: ctx.tenantId,
          license: signed && payload ? { ...payload, keyFingerprint: a.keyFingerprint, activatedAt: a.activatedAt.toISOString(), activatedByName: by?.n ?? '' } : null,
          limits: e.limits,
          modules: e.modules,
          usage: await this.usage(tx, ctx.tenantId),
          daysLeft: payload ? licenseState(payload, { managed: true, revoked: false, installationId: ctx.tenantId }).daysLeft : null,
          lastCheck: a?.checkedAt ? { at: a.checkedAt.toISOString(), ok: !!a.checkOk, message: a.checkMessage } : null,
          trustedKeys: this.trustedKeys().map(fingerprint),
        } satisfies LicenseStatus,
        due: !!a && !!payload?.checkUrl && !a.revokedAt && (!a.checkedAt || Date.now() - a.checkedAt.getTime() > CHECK_EVERY_MS),
      };
    });
    // An online license checks in once a day, in the background of a status read.
    if (out.due) void this.refresh(ctx).catch((e: unknown) => this.log.warn(`License check failed: ${String(e)}`));
    return out.status;
  }

  async usage(tx: Tx, tenantId: string): Promise<LicenseUsage> {
    const month = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    const [m] = await tx.select({ n: sql<number>`count(*)::int` }).from(tenantMembers).where(eq(tenantMembers.tenantId, tenantId));
    const [d] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(devices)
      .where(and(eq(devices.tenantId, tenantId), ne(devices.status, 'revoked')));
    const [ai] = await tx
      .select({ n: sql<string>`coalesce(sum(${aiProviderCalls.costUsd}), 0)` })
      .from(aiProviderCalls)
      .where(and(eq(aiProviderCalls.tenantId, tenantId), gte(aiProviderCalls.createdAt, month)));
    const bytes = await this.storedBytes(tx, tenantId);
    return { users: m?.n ?? 0, devices: d?.n ?? 0, aiUsdThisMonth: Math.round(Number(ai?.n ?? 0) * 10_000) / 10_000, storageGb: Math.round((bytes / GB) * 1000) / 1000 };
  }

  private async storedBytes(tx: Tx, tenantId: string): Promise<number> {
    const sum = async (q: Promise<{ n: string | null }[]>) => Number((await q)[0]?.n ?? 0);
    return (
      (await sum(tx.select({ n: sql<string>`coalesce(sum(${aiFiles.sizeBytes}), 0)` }).from(aiFiles).where(eq(aiFiles.tenantId, tenantId)))) +
      (await sum(tx.select({ n: sql<string>`coalesce(sum(${contentAssets.sizeBytes}), 0)` }).from(contentAssets).where(eq(contentAssets.tenantId, tenantId)))) +
      (await sum(tx.select({ n: sql<string>`coalesce(sum(${contentItemVersions.sizeBytes}), 0)` }).from(contentItemVersions).where(eq(contentItemVersions.tenantId, tenantId)))) +
      (await sum(tx.select({ n: sql<string>`coalesce(sum(${b2bDocuments.sizeBytes}), 0)` }).from(b2bDocuments).where(eq(b2bDocuments.tenantId, tenantId))))
    );
  }

  private limitHit(what: string, limit: number, e: Effective): never {
    const usable = usableState(e.state);
    throw new HttpException(
      {
        code: usable ? 'LICENSE_LIMIT' : 'LICENSE_REQUIRED',
        message: usable ? `Đã đạt giới hạn bản quyền: ${what} tối đa ${limit}. Liên hệ nhà cung cấp để nâng gói.` : 'Bản cài này chưa có bản quyền dùng được. Kích hoạt ở trang Bản quyền.',
      },
      402,
    );
  }

  /** One more member (invitation or acceptance); pending invitations count when inviting. */
  async assertUsers(tx: Tx, tenantId: string, opts: { countPending: boolean }): Promise<void> {
    const e = await this.effective(tenantId);
    const max = e.limits.users;
    if (max === null) return;
    const [m] = await tx.select({ n: sql<number>`count(*)::int` }).from(tenantMembers).where(eq(tenantMembers.tenantId, tenantId));
    let n = m?.n ?? 0;
    if (opts.countPending) {
      const [p] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(invitations)
        .where(and(eq(invitations.tenantId, tenantId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt), gt(invitations.expiresAt, new Date())));
      n += p?.n ?? 0;
    }
    if (n + 1 > max) this.limitHit('người dùng', max, e);
  }

  async assertDevices(tx: Tx, tenantId: string): Promise<void> {
    const e = await this.effective(tenantId);
    const max = e.limits.devices;
    if (max === null) return;
    const [d] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(devices)
      .where(and(eq(devices.tenantId, tenantId), ne(devices.status, 'revoked')));
    if ((d?.n ?? 0) + 1 > max) this.limitHit('thiết bị', max, e);
  }

  /** Before an AI call: this month's spending must be under the licensed amount. */
  async assertAi(tx: Tx, tenantId: string, spentThisMonth: number): Promise<void> {
    const e = await this.effective(tenantId);
    const max = e.limits.aiUsdPerMonth;
    if (max === null) return;
    if (spentThisMonth >= max) {
      if (!usableState(e.state)) this.limitHit('', 0, e);
      throw new HttpException({ code: 'LICENSE_AI_LIMIT', message: `Đã dùng hết hạn mức AI của bản quyền tháng này (${max} USD).` }, 402);
    }
  }

  /** Before storing a file of this size. */
  async assertStorage(tenantId: string, addBytes: number): Promise<void> {
    const e = await this.effective(tenantId);
    const max = e.limits.storageGb;
    if (max === null) return;
    const used = await this.db.withContext({ tenantId }, (tx) => this.storedBytes(tx, tenantId));
    if (used + addBytes > max * GB) this.limitHit('dung lượng tệp (GB)', max, e);
  }

  async activate(ctx: Ctx, input: LicenseActivateInput): Promise<LicenseStatus> {
    const body = licenseActivateSchema.parse(input);
    const trusted = this.trustedKeys();
    if (!trusted.length)
      throw new BadRequestException({ code: 'LICENSE_UNMANAGED', message: 'Bản cài này không dùng bản quyền (không có khóa công khai nào được tin cậy). Đây là bản cài của chủ hệ thống.' });
    const doc = decodeLicense(body.license);
    if (!doc) throw new BadRequestException({ code: 'LICENSE_INVALID', message: 'Đây không phải chuỗi bản quyền MARIS. Dán đủ cả chuỗi bắt đầu bằng MARIS-LICENSE-1.' });
    const signer = trustedSigner(doc, trusted);
    if (!signer) throw new BadRequestException({ code: 'LICENSE_SIGNATURE', message: 'Chữ ký bản quyền không hợp lệ, hoặc do nơi khác cấp (bản cài này không tin khóa đó).' });
    const p = doc.payload;
    if (p.installationId && p.installationId !== ctx.tenantId)
      throw new BadRequestException({ code: 'LICENSE_WRONG_INSTALLATION', message: 'Bản quyền này cấp cho một bản cài khác (mã cài đặt không khớp).' });
    const { state } = licenseState(p, { managed: true, revoked: false, installationId: ctx.tenantId });
    if (state === 'expired') throw new BadRequestException({ code: 'LICENSE_EXPIRED', message: 'Bản quyền này đã hết hạn' });
    await this.db.withContext(ctx, async (tx) => {
      const cur = await this.active(tx, ctx.tenantId);
      if (cur) await tx.update(licenseActivations).set({ status: 'removed', removedAt: new Date() }).where(eq(licenseActivations.id, cur.id));
      // A license revoked before on this install stays revoked.
      const [was] = await tx
        .select({ at: licenseActivations.revokedAt, reason: licenseActivations.revokeReason })
        .from(licenseActivations)
        .where(and(eq(licenseActivations.tenantId, ctx.tenantId), eq(licenseActivations.licenseId, p.id)))
        .orderBy(desc(licenseActivations.revokedAt))
        .limit(1);
      const id = uuidv7();
      await tx.insert(licenseActivations).values({
        id,
        tenantId: ctx.tenantId,
        licenseId: p.id,
        payload: p as unknown as Record<string, unknown>,
        signature: doc.signature,
        keyFingerprint: fingerprint(signer),
        text: body.license.replace(/\s+/g, ''),
        status: 'active',
        revokedAt: was?.at ?? null,
        revokeReason: was?.reason ?? null,
        activatedBy: ctx.userId,
      });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'license.activated',
        targetType: 'license',
        targetId: p.id,
        metadata: { customer: p.customer, plan: p.plan, expiresAt: p.expiresAt, key: fingerprint(signer), replaced: cur?.licenseId ?? null },
        ip: ctx.ip ?? null,
      });
    });
    this.cache.delete(ctx.tenantId);
    if (p.checkUrl) await this.refresh(ctx).catch(() => undefined);
    return this.status(ctx);
  }

  async remove(ctx: Ctx): Promise<LicenseStatus> {
    await this.db.withContext(ctx, async (tx) => {
      const cur = await this.active(tx, ctx.tenantId);
      if (!cur) throw new NotFoundException({ code: 'LICENSE_NONE', message: 'Chưa kích hoạt bản quyền nào' });
      await tx.update(licenseActivations).set({ status: 'removed', removedAt: new Date() }).where(eq(licenseActivations.id, cur.id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'license.removed',
        targetType: 'license',
        targetId: cur.licenseId,
        metadata: {},
        ip: ctx.ip ?? null,
      });
    });
    this.cache.delete(ctx.tenantId);
    return this.status(ctx);
  }

  /** Checks in with the issuer: reports usage, learns of a revocation (a signed answer). */
  async refresh(ctx: Ctx): Promise<LicenseStatus> {
    if (this.checking.has(ctx.tenantId)) return this.status(ctx);
    this.checking.add(ctx.tenantId);
    try {
      const prep = await this.db.withContext(ctx, async (tx) => {
        const a = await this.active(tx, ctx.tenantId);
        if (!a) throw new NotFoundException({ code: 'LICENSE_NONE', message: 'Chưa kích hoạt bản quyền nào' });
        return { a, usage: await this.usage(tx, ctx.tenantId) };
      });
      const p = prep.a.payload as unknown as LicensePayload;
      if (!p.checkUrl) throw new BadRequestException({ code: 'LICENSE_OFFLINE', message: 'Bản quyền này dùng ngoại tuyến, không kiểm tra với máy chủ cấp' });
      let result: { ok: boolean; message: string | null; revoked?: { at: Date; reason: string | null } };
      try {
        const res = await fetch(p.checkUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ licenseId: p.id, issuer: p.issuer, installationId: ctx.tenantId, usage: prep.usage } satisfies LicenseCheckInput),
          signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
          redirect: 'error',
        });
        const json = (await res.json().catch(() => null)) as { answer?: LicenseCheckAnswer; signature?: string; error?: { message?: string } } | null;
        if (!res.ok || !json?.answer || !json.signature) result = { ok: false, message: json?.error?.message ?? `Máy chủ cấp trả lời ${res.status}` };
        else if (
          !this.trustedKeys().some((k) => verifySigned(k, json.answer, json.signature!)) ||
          json.answer.licenseId !== p.id ||
          json.answer.installationId !== ctx.tenantId
        )
          result = { ok: false, message: 'Câu trả lời của máy chủ cấp không có chữ ký hợp lệ' };
        else
          result =
            json.answer.status === 'revoked'
              ? { ok: true, message: null, revoked: { at: new Date(json.answer.checkedAt), reason: json.answer.reason } }
              : { ok: true, message: null };
      } catch (e: unknown) {
        result = { ok: false, message: `Không kết nối được máy chủ cấp: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500) };
      }
      await this.db.withContext(ctx, async (tx) => {
        await tx
          .update(licenseActivations)
          .set({
            checkedAt: new Date(),
            checkOk: result.ok,
            checkMessage: result.message,
            ...(result.revoked && !prep.a.revokedAt ? { revokedAt: result.revoked.at, revokeReason: result.revoked.reason } : {}),
          })
          .where(eq(licenseActivations.id, prep.a.id));
        if (result.revoked && !prep.a.revokedAt)
          await this.audit.append(tx, {
            tenantId: ctx.tenantId,
            actorUserId: null,
            action: 'license.revoked_by_issuer',
            targetType: 'license',
            targetId: p.id,
            metadata: { reason: result.revoked.reason },
          });
      });
      this.cache.delete(ctx.tenantId);
    } finally {
      this.checking.delete(ctx.tenantId);
    }
    return this.status(ctx);
  }

  // ----------------------------------------------------------------------------- issuing

  private async key(tx: Tx, tenantId: string): Promise<KeyRow> {
    const [k] = await tx.select().from(licenseIssuerKeys).where(eq(licenseIssuerKeys.tenantId, tenantId));
    if (k) return k;
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pub = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    const id = uuidv7();
    const [row] = await tx
      .insert(licenseIssuerKeys)
      .values({
        id,
        tenantId,
        algorithm: 'ed25519',
        publicKey: pub,
        fingerprint: fingerprint(pub),
        privateSealed: this.vault.sealFor(KEY_SCOPE, tenantId, id, privateKey.export({ format: 'pem', type: 'pkcs8' }).toString()),
      })
      .onConflictDoNothing()
      .returning();
    if (row) return row;
    const [again] = await tx.select().from(licenseIssuerKeys).where(eq(licenseIssuerKeys.tenantId, tenantId));
    return again!;
  }

  private sign(k: KeyRow, value: unknown): string {
    const pem = this.vault.openFor(KEY_SCOPE, k.tenantId, k.id, k.privateSealed);
    return sign(null, Buffer.from(canonical(value)), createPrivateKey(pem)).toString('base64');
  }

  /** Signs a value with the tenant's issuer key: the Release Server signs update packages with it. */
  async signAsIssuer(tx: Tx, tenantId: string, value: unknown): Promise<{ signature: string; keyFingerprint: string }> {
    this.assertIssuer();
    const k = await this.key(tx, tenantId);
    return { signature: this.sign(k, value), keyFingerprint: k.fingerprint };
  }

  /** The license this install runs on, if any (the update client asks its issuer). */
  async activeLicense(tx: Tx, tenantId: string): Promise<{ payload: LicensePayload; revoked: boolean } | null> {
    const a = await this.active(tx, tenantId);
    return a ? { payload: a.payload as unknown as LicensePayload, revoked: !!a.revokedAt } : null;
  }

  /** Only the system owner's install (one that trusts no key) issues licenses. */
  assertIssuer(): void {
    if (this.trustedKeys().length)
      throw new ForbiddenException({ code: 'LICENSE_ISSUER_ONLY', message: 'Chỉ bản cài của chủ hệ thống mới cấp được bản quyền' });
  }

  /** The issuing public key (made on first use): it goes into MARIS_LICENSE_PUBLIC_KEYS of the installs. */
  issuer(ctx: Ctx): Promise<LicenseIssuer> {
    this.assertIssuer();
    return this.db.withContext(ctx, async (tx) => {
      const k = await this.key(tx, ctx.tenantId);
      return { algorithm: 'ed25519', publicKey: k.publicKey, fingerprint: k.fingerprint, createdAt: k.createdAt.toISOString() };
    });
  }

  async issue(ctx: Ctx, input: LicenseIssueInput): Promise<IssuedLicense> {
    this.assertIssuer();
    const body = licenseIssueSchema.parse(input);
    const now = new Date();
    const startsAt = body.startsAt ? new Date(body.startsAt) : now;
    if (body.expiresAt && Date.parse(body.expiresAt) <= startsAt.getTime())
      throw new BadRequestException({ code: 'LICENSE_DATES', message: 'Ngày hết hạn phải sau ngày bắt đầu' });
    if (!body.modules.length) throw new BadRequestException({ code: 'LICENSE_NO_MODULES', message: 'Chọn ít nhất một nhóm chức năng' });
    const id = uuidv7();
    const row = await this.db.withContext(ctx, async (tx) => {
      const k = await this.key(tx, ctx.tenantId);
      const [tenant] = await tx.select({ name: schema.tenants.name }).from(schema.tenants).where(eq(schema.tenants.id, ctx.tenantId));
      const payload: LicensePayload = {
        format: 'maris-license/1',
        id,
        issuer: ctx.tenantId,
        issuerName: tenant?.name ?? '',
        checkUrl: body.online ? `${this.config.PUBLIC_API_URL.replace(/\/+$/, '')}/api/v1/license/check` : null,
        customer: body.customer,
        plan: body.plan,
        issuedAt: now.toISOString(),
        startsAt: startsAt.toISOString(),
        expiresAt: body.expiresAt ? new Date(body.expiresAt).toISOString() : null,
        installationId: body.installationId,
        limits: body.limits,
        modules: [...new Set(body.modules)],
      };
      const [r] = await tx
        .insert(licenseIssued)
        .values({
          id,
          tenantId: ctx.tenantId,
          customer: body.customer,
          plan: body.plan,
          payload: payload as unknown as Record<string, unknown>,
          signature: this.sign(k, payload),
          keyId: k.id,
          note: body.note,
          status: 'issued',
          createdBy: ctx.userId,
        })
        .returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'license.issued',
        targetType: 'license',
        targetId: id,
        metadata: { customer: body.customer, plan: body.plan, expiresAt: payload.expiresAt, installationId: body.installationId, online: body.online, limits: body.limits, modules: payload.modules },
        ip: ctx.ip ?? null,
      });
      return r!;
    });
    return (await this.issuedOut(ctx, [row]))[0]!;
  }

  async issued(ctx: Ctx): Promise<IssuedLicense[]> {
    this.assertIssuer();
    const rows = await this.db.withContext(ctx, (tx) =>
      tx.select().from(licenseIssued).where(eq(licenseIssued.tenantId, ctx.tenantId)).orderBy(desc(licenseIssued.createdAt)).limit(500),
    );
    return this.issuedOut(ctx, rows);
  }

  async revoke(ctx: Ctx, id: string, input: LicenseRevokeInput): Promise<IssuedLicense> {
    this.assertIssuer();
    const body = licenseRevokeSchema.parse(input);
    const row = await this.db.withContext(ctx, async (tx) => {
      const [r] = await tx
        .select()
        .from(licenseIssued)
        .where(and(eq(licenseIssued.tenantId, ctx.tenantId), eq(licenseIssued.id, id)))
        .for('update');
      if (!r) throw new NotFoundException({ code: 'LICENSE_NOT_FOUND', message: 'Không có bản quyền này' });
      if (r.status === 'revoked') throw new ConflictException({ code: 'LICENSE_REVOKED', message: 'Bản quyền này đã thu hồi' });
      const [u] = await tx
        .update(licenseIssued)
        .set({ status: 'revoked', revokedAt: new Date(), revokedBy: ctx.userId, revokeReason: body.reason })
        .where(eq(licenseIssued.id, id))
        .returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'license.revoked',
        targetType: 'license',
        targetId: id,
        metadata: { customer: r.customer, reason: body.reason },
        ip: ctx.ip ?? null,
      });
      return u!;
    });
    return (await this.issuedOut(ctx, [row]))[0]!;
  }

  /**
   * An install checking in (no session: the license id and issuer tenant are the address). Records
   * usage and the install, and answers with the license's status, signed.
   */
  async check(input: LicenseCheckInput): Promise<{ answer: LicenseCheckAnswer; signature: string; keyFingerprint: string }> {
    const body = licenseCheckSchema.parse(input);
    return this.db.withContext({ tenantId: body.issuer }, async (tx) => {
      const [r] = await tx
        .select()
        .from(licenseIssued)
        .where(and(eq(licenseIssued.tenantId, body.issuer), eq(licenseIssued.id, body.licenseId)))
        .for('update');
      if (!r) throw new NotFoundException({ code: 'LICENSE_NOT_FOUND', message: 'Máy chủ này không cấp bản quyền đó' });
      const now = new Date().toISOString();
      const seen = [...r.installations];
      const i = seen.findIndex((s) => s.id === body.installationId);
      if (i >= 0) seen[i] = { ...seen[i]!, lastSeen: now };
      else seen.push({ id: body.installationId, firstSeen: now, lastSeen: now });
      await tx
        .update(licenseIssued)
        .set({ lastCheckAt: new Date(), lastUsage: body.usage, installations: seen.slice(-20) })
        .where(eq(licenseIssued.id, r.id));
      const [k] = await tx.select().from(licenseIssuerKeys).where(eq(licenseIssuerKeys.id, r.keyId));
      const answer: LicenseCheckAnswer = {
        format: 'maris-license-check/1',
        licenseId: r.id,
        installationId: body.installationId,
        status: r.status === 'revoked' ? 'revoked' : 'valid',
        reason: r.revokeReason,
        checkedAt: r.revokedAt && r.status === 'revoked' ? r.revokedAt.toISOString() : now,
      };
      return { answer, signature: this.sign(k!, answer), keyFingerprint: k!.fingerprint };
    });
  }

  private async issuedOut(ctx: Ctx, rows: IssuedRow[]): Promise<IssuedLicense[]> {
    if (!rows.length) return [];
    return this.db.withContext(ctx, async (tx) => {
      const keys = await tx
        .select()
        .from(licenseIssuerKeys)
        .where(inArray(licenseIssuerKeys.id, [...new Set(rows.map((r) => r.keyId))]));
      const fp = new Map(keys.map((k) => [k.id, k.fingerprint]));
      const names = new Map(
        (await tx.select({ id: users.id, n: users.displayName }).from(users).where(inArray(users.id, [...new Set(rows.map((r) => r.createdBy))]))).map((u) => [u.id, u.n]),
      );
      return rows.map((r) => {
        const doc: LicenseDoc = { payload: r.payload as unknown as LicensePayload, signature: r.signature, keyFingerprint: fp.get(r.keyId) ?? '' };
        return {
          id: r.id,
          customer: r.customer,
          plan: r.plan,
          payload: doc.payload,
          text: encodeLicense(doc),
          status: r.status,
          revokedAt: r.revokedAt?.toISOString() ?? null,
          revokeReason: r.revokeReason,
          note: r.note,
          lastCheckAt: r.lastCheckAt?.toISOString() ?? null,
          lastUsage: r.lastUsage,
          installations: r.installations,
          createdByName: names.get(r.createdBy) ?? '',
          createdAt: r.createdAt.toISOString(),
        };
      });
    });
  }
}
