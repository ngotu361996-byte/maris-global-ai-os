import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import type {
  AddLocation,
  AddVerification,
  B2bCompanyDetail,
  B2bCompanyResponse,
  B2bLocationResponse,
  DecideCompany,
  ListCompanies,
  PartnerRegister,
  PartnerRegisterResponse,
  PortalSettingsResponse,
  ReviewCompany,
  SetCompanyTier,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { OutboxService } from '../outbox/outbox.service';
import { hashPassword } from '../security/password';
import { disabled } from './partner.guard';
import { LocalFileStorage, type FileStorage } from '../files/file-storage';
import { canSetTier, canVerify, decide, missingVerifications, newPortalKey } from './rules';

const {
  users,
  b2bPortalSettings,
  b2bCompanies,
  b2bCompanyLocations,
  b2bCompanyUsers,
  b2bVerifications,
  b2bDocuments,
  b2bTiers,
} = schema;
type CompanyRow = typeof b2bCompanies.$inferSelect;

const notFound = () =>
  new NotFoundException({ code: 'B2B_COMPANY_NOT_FOUND', message: 'Không tìm thấy đối tác' });
const isUnique = (e: unknown, constraint?: string) => {
  const err = e as {
    code?: string;
    constraint_name?: string;
    cause?: { code?: string; constraint_name?: string };
  };
  const code = err.code ?? err.cause?.code;
  const name = err.constraint_name ?? err.cause?.constraint_name;
  return code === '23505' && (!constraint || name === constraint);
};

/**
 * Partner registration, verification and approval (B2B Sprint B1, modules M01–M06). Staff calls
 * run in the tenant's context (RLS by tenant); registration runs in the tenant found from the
 * open registration link. Every change is audited in the same transaction.
 */
@Injectable()
export class B2bService {
  private readonly storage: FileStorage;

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.storage = new LocalFileStorage(config.FILE_STORAGE_DIR);
  }

  private on(): void {
    if (!this.config.B2B_ENABLED) throw disabled();
  }

  // ---------- registration link ----------

  async portal(ctx: Ctx): Promise<PortalSettingsResponse> {
    if (!this.config.B2B_ENABLED)
      return { enabled: false, portalKey: null, registrationOpen: false, updatedAt: null };
    const [s] = await this.db.withContext(ctx, (tx) =>
      tx.select().from(b2bPortalSettings).limit(1),
    );
    return {
      enabled: true,
      portalKey: s?.portalKey ?? null,
      registrationOpen: s?.registrationOpen ?? false,
      updatedAt: s?.updatedAt.toISOString() ?? null,
    };
  }

  async setPortal(
    ctx: Ctx,
    registrationOpen: boolean,
    rotate = false,
  ): Promise<PortalSettingsResponse> {
    this.on();
    await this.db.withContext(ctx, async (tx) => {
      const [s] = await tx.select().from(b2bPortalSettings).for('update').limit(1);
      const portalKey = !s || rotate ? newPortalKey() : s.portalKey;
      if (s)
        await tx
          .update(b2bPortalSettings)
          .set({ portalKey, registrationOpen, updatedBy: ctx.userId, updatedAt: new Date() })
          .where(eq(b2bPortalSettings.tenantId, ctx.tenantId));
      else
        await tx
          .insert(b2bPortalSettings)
          .values({ tenantId: ctx.tenantId, portalKey, registrationOpen, updatedBy: ctx.userId });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.portal_updated',
        targetType: 'b2b_portal',
        targetId: ctx.tenantId,
        metadata: { registrationOpen, keyChanged: !s || rotate },
        ip: ctx.ip,
      });
    });
    return this.portal(ctx);
  }

  /** Public: a business registers through an open link and its person becomes the Owner (M04). */
  async register(input: PartnerRegister, ip: string | null): Promise<PartnerRegisterResponse> {
    this.on();
    const rows = await this.db.db.execute<{ tenant_id: string; tenant_name: string }>(
      sql`SELECT tenant_id, tenant_name FROM b2b.portal_tenant(${input.portalKey})`,
    );
    const portal = rows[0];
    if (!portal)
      throw new NotFoundException({
        code: 'B2B_PORTAL_CLOSED',
        message: 'Đường dẫn đăng ký không đúng hoặc đã đóng',
      });
    const [taken] = await this.db.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.owner.email))
      .limit(1);
    if (taken) throw emailTaken();

    const passwordHash = await hashPassword(input.owner.password);
    const userId = uuidv7();
    const companyId = uuidv7();
    const tenantId = portal.tenant_id;
    await this.db
      .withContext({ tenantId, userId }, async (tx) => {
        await tx.insert(users).values({
          id: userId,
          email: input.owner.email,
          displayName: input.owner.displayName,
          passwordHash,
        });
        await tx.insert(b2bCompanies).values({
          id: companyId,
          tenantId,
          ...companyValues(input.company),
          status: 'submitted',
          registeredBy: userId,
        });
        const locationId = uuidv7();
        await tx.insert(b2bCompanyLocations).values({
          id: locationId,
          tenantId,
          companyId,
          name: input.firstLocation.name,
          country: input.firstLocation.country,
          region: input.firstLocation.region ?? null,
          address: input.firstLocation.address ?? null,
          isDefault: true,
          createdBy: userId,
        });
        await tx
          .insert(b2bCompanyUsers)
          .values({ tenantId, companyId, userId, role: 'owner', createdBy: userId });
        await this.audit.append(tx, {
          tenantId,
          actorUserId: userId,
          action: 'b2b.company_registered',
          targetType: 'b2b_company',
          targetId: companyId,
          metadata: { country: input.company.country, entityType: input.company.entityType },
          ip,
        });
        await this.outbox.enqueue(tx, {
          tenantId,
          type: 'partner.company.registered',
          payload: { companyId },
        });
      })
      .catch((e: unknown) => {
        if (isUnique(e, 'users_email_key')) throw emailTaken();
        if (isUnique(e, 'b2b_companies_tax')) throw taxTaken();
        throw e;
      });
    return { companyId, status: 'submitted', tenantName: portal.tenant_name };
  }

  // ---------- staff: companies ----------

  async list(ctx: Ctx, q: ListCompanies): Promise<B2bCompanyResponse[]> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const where = and(
        q.status ? eq(b2bCompanies.status, q.status) : undefined,
        q.q
          ? or(
              ilike(b2bCompanies.legalName, `%${escapeLike(q.q)}%`),
              ilike(b2bCompanies.tradeName, `%${escapeLike(q.q)}%`),
              ilike(b2bCompanies.taxId, `%${escapeLike(q.q)}%`),
            )
          : undefined,
      );
      const rows = await tx
        .select({ c: b2bCompanies, tierName: b2bTiers.name })
        .from(b2bCompanies)
        .leftJoin(b2bTiers, eq(b2bTiers.id, b2bCompanies.tierId))
        .where(where)
        .orderBy(desc(b2bCompanies.createdAt))
        .limit(500);
      return rows.map((r) => companyOut(r.c, r.tierName));
    });
  }

  async detail(ctx: Ctx, id: string): Promise<B2bCompanyDetail> {
    this.on();
    return this.db.withContext(ctx, (tx) => this.detailIn(tx, id));
  }

  private async detailIn(tx: Tx, id: string): Promise<B2bCompanyDetail> {
    const [c] = await tx.select().from(b2bCompanies).where(eq(b2bCompanies.id, id)).limit(1);
    if (!c) throw notFound();
    const locations = await tx
      .select()
      .from(b2bCompanyLocations)
      .where(
        and(eq(b2bCompanyLocations.companyId, id), sql`${b2bCompanyLocations.archivedAt} IS NULL`),
      )
      .orderBy(asc(b2bCompanyLocations.name));
    const members = await tx
      .select({
        userId: b2bCompanyUsers.userId,
        displayName: users.displayName,
        email: users.email,
        role: b2bCompanyUsers.role,
        locationIds: b2bCompanyUsers.locationIds,
      })
      .from(b2bCompanyUsers)
      .innerJoin(users, eq(users.id, b2bCompanyUsers.userId))
      .where(and(eq(b2bCompanyUsers.companyId, id), eq(b2bCompanyUsers.status, 'active')))
      .orderBy(asc(b2bCompanyUsers.createdAt));
    const checks = await tx
      .select()
      .from(b2bVerifications)
      .where(eq(b2bVerifications.companyId, id))
      .orderBy(desc(b2bVerifications.checkedAt));
    const documents = await tx
      .select({ d: b2bDocuments, uploadedByName: users.displayName })
      .from(b2bDocuments)
      .innerJoin(users, eq(users.id, b2bDocuments.uploadedBy))
      .where(eq(b2bDocuments.companyId, id))
      .orderBy(desc(b2bDocuments.createdAt));
    const [tier] = c.tierId
      ? await tx.select({ name: b2bTiers.name }).from(b2bTiers).where(eq(b2bTiers.id, c.tierId))
      : [];
    return {
      ...companyOut(c, tier?.name ?? null),
      website: c.website,
      phone: c.phone,
      email: c.email,
      address: c.address,
      locations: locations.map(locationOut),
      members,
      verifications: checks.map((v) => ({
        id: v.id,
        kind: v.kind,
        result: v.result,
        note: v.note,
        checkedBy: v.checkedBy,
        checkedAt: v.checkedAt.toISOString(),
        documentId: v.documentId,
      })),
      missingVerifications: missingVerifications(checks),
      documents: documents.map(({ d, uploadedByName }) => ({
        id: d.id,
        kind: d.kind,
        name: d.name,
        mime: d.mime,
        sizeBytes: d.sizeBytes,
        createdAt: d.createdAt.toISOString(),
        uploadedByName,
      })),
    };
  }

  private async lockCompany(tx: Tx, id: string): Promise<CompanyRow> {
    const [c] = await tx
      .select()
      .from(b2bCompanies)
      .where(eq(b2bCompanies.id, id))
      .for('update')
      .limit(1);
    if (!c) throw notFound();
    return c;
  }

  async addLocation(ctx: Ctx, id: string, input: AddLocation): Promise<B2bCompanyDetail> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const c = await this.lockCompany(tx, id);
      if (c.status === 'rejected') throw closed();
      if (input.isDefault)
        await tx
          .update(b2bCompanyLocations)
          .set({ isDefault: false })
          .where(
            and(eq(b2bCompanyLocations.companyId, id), eq(b2bCompanyLocations.isDefault, true)),
          );
      const locationId = uuidv7();
      await tx.insert(b2bCompanyLocations).values({
        id: locationId,
        tenantId: ctx.tenantId,
        companyId: id,
        name: input.name,
        country: input.country,
        region: input.region ?? null,
        address: input.address ?? null,
        isDefault: input.isDefault,
        createdBy: ctx.userId,
      });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.location_added',
        targetType: 'b2b_company',
        targetId: id,
        metadata: { locationId, country: input.country },
        ip: ctx.ip,
      });
      return this.detailIn(tx, id);
    });
  }

  /** Records one check of a partner's papers (M05). Checks are only added, never changed. */
  async addVerification(ctx: Ctx, id: string, input: AddVerification): Promise<B2bCompanyDetail> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const c = await this.lockCompany(tx, id);
      if (!canVerify(c.status)) throw closed();
      if (input.documentId) {
        const [d] = await tx
          .select({ id: b2bDocuments.id })
          .from(b2bDocuments)
          .where(and(eq(b2bDocuments.id, input.documentId), eq(b2bDocuments.companyId, id)));
        if (!d) throw documentNotFound();
      }
      await tx.insert(b2bVerifications).values({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        companyId: id,
        kind: input.kind,
        result: input.result,
        note: input.note,
        checkedBy: ctx.userId,
        documentId: input.documentId ?? null,
      });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.verification_added',
        targetType: 'b2b_company',
        targetId: id,
        metadata: { kind: input.kind, result: input.result, documentId: input.documentId ?? null },
        ip: ctx.ip,
      });
      return this.detailIn(tx, id);
    });
  }

  /** Staff take a new registration into checking (b2b.manage). */
  async review(ctx: Ctx, id: string, input: ReviewCompany): Promise<B2bCompanyDetail> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const c = await this.lockCompany(tx, id);
      if (c.version !== input.version) throw changed();
      if (c.status !== 'submitted')
        throw new ConflictException({
          code: 'B2B_BAD_STATUS',
          message: 'Chỉ hồ sơ mới đăng ký mới chuyển sang xác minh được',
        });
      await tx
        .update(b2bCompanies)
        .set({
          status: 'verifying',
          reviewedBy: ctx.userId,
          updatedAt: new Date(),
          version: c.version + 1,
        })
        .where(eq(b2bCompanies.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.company_review_started',
        targetType: 'b2b_company',
        targetId: id,
        metadata: { from: c.status, to: 'verifying' },
        ip: ctx.ip,
      });
      return this.detailIn(tx, id);
    });
  }

  /** Approve, reject, suspend or reinstate (M06, b2b.approve). Approval needs the required papers passed. */
  async decide(ctx: Ctx, id: string, input: DecideCompany): Promise<B2bCompanyDetail> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const c = await this.lockCompany(tx, id);
      if (c.version !== input.version) throw changed();
      const to = decide(c.status, input.action);
      if (!to)
        throw new ConflictException({
          code: 'B2B_BAD_STATUS',
          message: 'Không thể làm việc này với hồ sơ ở trạng thái hiện tại',
        });
      if (to === 'approved') {
        const checks = await tx
          .select()
          .from(b2bVerifications)
          .where(eq(b2bVerifications.companyId, id));
        const missing = missingVerifications(checks);
        if (missing.length)
          throw new UnprocessableEntityException({
            code: 'B2B_VERIFICATION_MISSING',
            message: 'Còn giấy tờ chưa xác minh đạt, chưa duyệt được',
          });
      }
      await tx
        .update(b2bCompanies)
        .set({
          status: to,
          statusNote: input.note ?? null,
          decidedBy: ctx.userId,
          decidedAt: new Date(),
          updatedAt: new Date(),
          version: c.version + 1,
        })
        .where(eq(b2bCompanies.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: `b2b.company_${to === 'approved' && c.status === 'suspended' ? 'reinstated' : to}`,
        targetType: 'b2b_company',
        targetId: id,
        metadata: { from: c.status, to },
        ip: ctx.ip,
      });
      await this.outbox.enqueue(tx, {
        tenantId: ctx.tenantId,
        type: `partner.company.${to}`,
        payload: { companyId: id },
      });
      return this.detailIn(tx, id);
    });
  }

  /** A partner's paper, for staff to read (b2b.read). Always served as a download. */
  async documentContent(
    ctx: Ctx,
    companyId: string,
    documentId: string,
  ): Promise<{ name: string; mime: string; data: Buffer }> {
    this.on();
    const row = await this.db.withContext(ctx, async (tx) => {
      const [d] = await tx
        .select()
        .from(b2bDocuments)
        .where(and(eq(b2bDocuments.id, documentId), eq(b2bDocuments.companyId, companyId)));
      if (!d) throw documentNotFound();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.document_viewed',
        targetType: 'b2b_company',
        targetId: companyId,
        metadata: { documentId, kind: d.kind },
        ip: ctx.ip,
      });
      return d;
    });
    return { name: row.name, mime: row.mime, data: await this.storage.get(row.storageKey) };
  }

  /** Puts an approved (or suspended) partner in a dealer tier, or out of any (M07, b2b.approve). */
  async setTier(ctx: Ctx, id: string, input: SetCompanyTier): Promise<B2bCompanyDetail> {
    this.on();
    return this.db.withContext(ctx, async (tx) => {
      const c = await this.lockCompany(tx, id);
      if (c.version !== input.version) throw changed();
      if (!canSetTier(c.status))
        throw new ConflictException({
          code: 'B2B_BAD_STATUS',
          message: 'Chỉ xếp hạng cho đối tác đã duyệt hoặc đang tạm ngưng',
        });
      if (input.tierId) {
        const [t] = await tx
          .select({ id: b2bTiers.id })
          .from(b2bTiers)
          .where(and(eq(b2bTiers.id, input.tierId), sql`${b2bTiers.archivedAt} IS NULL`));
        if (!t)
          throw new NotFoundException({
            code: 'B2B_TIER_NOT_FOUND',
            message: 'Không tìm thấy hạng đại lý (hoặc hạng đã ngừng dùng)',
          });
      }
      if (c.tierId === input.tierId) return this.detailIn(tx, id);
      await tx
        .update(b2bCompanies)
        .set({ tierId: input.tierId, updatedAt: new Date(), version: c.version + 1 })
        .where(eq(b2bCompanies.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'b2b.company_tier_changed',
        targetType: 'b2b_company',
        targetId: id,
        metadata: { from: c.tierId, to: input.tierId, note: input.note ?? null },
        ip: ctx.ip,
      });
      await this.outbox.enqueue(tx, {
        tenantId: ctx.tenantId,
        type: 'partner.company.tier_changed',
        payload: { companyId: id, tierId: input.tierId },
      });
      return this.detailIn(tx, id);
    });
  }
}

function companyValues(c: PartnerRegister['company']) {
  return {
    legalName: c.legalName,
    tradeName: c.tradeName ?? null,
    country: c.country,
    taxId: c.taxId ?? null,
    entityType: c.entityType,
    website: c.website ?? null,
    phone: c.phone ?? null,
    email: c.email ?? null,
    address: c.address ?? null,
  };
}

function companyOut(c: CompanyRow, tierName: string | null): B2bCompanyResponse {
  return {
    id: c.id,
    legalName: c.legalName,
    tradeName: c.tradeName,
    country: c.country,
    taxId: c.taxId,
    entityType: c.entityType,
    status: c.status,
    statusNote: c.statusNote,
    createdAt: c.createdAt.toISOString(),
    decidedAt: c.decidedAt?.toISOString() ?? null,
    version: c.version,
    tierId: c.tierId,
    tierName,
  };
}

function locationOut(l: typeof b2bCompanyLocations.$inferSelect): B2bLocationResponse {
  return {
    id: l.id,
    name: l.name,
    country: l.country,
    region: l.region,
    address: l.address,
    isDefault: l.isDefault,
  };
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);
const emailTaken = () =>
  new ConflictException({
    code: 'B2B_EMAIL_TAKEN',
    message:
      'Email này đã có tài khoản MARIS. Dùng email khác, hoặc liên hệ MARIS để được thêm vào doanh nghiệp.',
  });
const taxTaken = () =>
  new ConflictException({
    code: 'B2B_TAX_TAKEN',
    message: 'Mã số thuế này đã có hồ sơ đối tác ở cùng quốc gia',
  });
const closed = () =>
  new ConflictException({ code: 'B2B_COMPANY_CLOSED', message: 'Hồ sơ đã bị từ chối' });
const changed = () =>
  new ConflictException({
    code: 'B2B_CONFLICT',
    message: 'Hồ sơ vừa được người khác thay đổi. Tải lại rồi thử lại.',
  });
const documentNotFound = () =>
  new NotFoundException({
    code: 'B2B_DOCUMENT_NOT_FOUND',
    message: 'Không tìm thấy giấy tờ của đối tác này',
  });
