import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  B2B_DOCUMENT_MAX_MB,
  B2B_DOCUMENT_MIMES,
  B2B_MAX_DOCUMENTS,
  B2B_UPLOAD_ROLES,
  B2B_UPLOAD_STATUSES,
  passwordSchema,
  type B2bDocumentKind,
  type B2bDocumentResponse,
  type B2bInviteCreated,
  type B2bInviteRole,
  type PartnerInvite,
  type PartnerInviteAccept,
  type PartnerInvitePreview,
  type SessionResponse,
} from '@maris/contracts';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';
import { LocalFileStorage, type FileStorage } from '../files/file-storage';
import { cleanFileName, detectType } from '../files/file-type';
import { LicenseService } from '../license/license.service';
import { OutboxService } from '../outbox/outbox.service';
import { hashPassword } from '../security/password';
import { hashToken, newSessionToken } from '../security/tokens';
import { disabled, type PartnerContext } from './partner.guard';

const { users, b2bCompanyUsers, b2bCompanyInvites, b2bDocuments } = schema;

type InviteRow = {
  id: string;
  tenant_id: string;
  company_id: string;
  company_name: string;
  company_status: string;
  email: string;
  role: B2bInviteRole;
  expires_at: Date;
  accepted_at: Date | null;
  revoked_at: Date | null;
};

const ownerOnly = () =>
  new ForbiddenException({
    code: 'B2B_OWNER_ONLY',
    message: 'Chỉ Chủ doanh nghiệp làm được việc này',
  });

/**
 * What the people of a partner do for their own company (B2B Sprint B2): send papers (M05) and,
 * for the Owner, invite and remove colleagues (M03). PartnerGuard has already checked that the
 * person belongs to the company; writes run as maris_app in the company's tenant and always name
 * that company, never one taken from the request body.
 */
@Injectable()
export class PartnerSelfService {
  private readonly storage: FileStorage;

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly auth: AuthService,
    private readonly license: LicenseService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {
    this.storage = new LocalFileStorage(config.FILE_STORAGE_DIR);
  }

  private ctx(p: PartnerContext, ip: string | null) {
    return { tenantId: p.tenantId, userId: p.userId, ip };
  }

  // ---------- papers ----------

  /** Reads the raw body up to the paper size limit (413 beyond it). */
  async readBody(
    stream: Readable & { headers?: Record<string, string | string[] | undefined> },
  ): Promise<Buffer> {
    const limit = B2B_DOCUMENT_MAX_MB * 1024 * 1024;
    const tooLarge = () =>
      new PayloadTooLargeException({
        code: 'FILE_TOO_LARGE',
        message: `Tệp lớn hơn ${B2B_DOCUMENT_MAX_MB} MB`,
      });
    if (Number(stream.headers?.['content-length'] ?? NaN) > limit) throw tooLarge();
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      size += (chunk as Buffer).length;
      if (size > 2 * limit) {
        stream.destroy();
        break;
      }
      if (size <= limit) chunks.push(chunk as Buffer);
    }
    if (size > limit) throw tooLarge();
    return Buffer.concat(chunks);
  }

  async upload(
    p: PartnerContext,
    kind: B2bDocumentKind,
    rawName: string,
    data: Buffer,
    ip: string | null,
  ): Promise<B2bDocumentResponse> {
    if (!this.config.B2B_ENABLED) throw disabled();
    if (!B2B_UPLOAD_ROLES.includes(p.role))
      throw new ForbiddenException({
        code: 'B2B_UPLOAD_ROLE',
        message: 'Chỉ Chủ doanh nghiệp hoặc Kế toán gửi được giấy tờ',
      });
    if (!B2B_UPLOAD_STATUSES.includes(p.status))
      throw new ConflictException({
        code: 'B2B_COMPANY_CLOSED',
        message: 'Hồ sơ đang bị từ chối hoặc tạm ngưng, chưa gửi thêm giấy tờ được',
      });
    if (!data.length) throw new BadRequestException({ code: 'FILE_EMPTY', message: 'Tệp rỗng' });
    const name = cleanFileName(rawName);
    const type = detectType(data, name);
    if (!type || !(B2B_DOCUMENT_MIMES as readonly string[]).includes(type.mime))
      throw new HttpException(
        { code: 'FILE_TYPE_NOT_ALLOWED', message: 'Giấy tờ cần là PDF hoặc ảnh (PNG, JPG, WEBP)' },
        415,
      );
    await this.license.assertStorage(p.tenantId, data.length);
    const id = uuidv7();
    const storageKey = `${p.tenantId}/${id}`;
    const ctx = this.ctx(p, ip);
    await this.storage.put(storageKey, data);
    try {
      return await this.db.withContext(ctx, async (tx) => {
        const [n] = await tx
          .select({ n: count() })
          .from(b2bDocuments)
          .where(eq(b2bDocuments.companyId, p.companyId));
        if ((n?.n ?? 0) >= B2B_MAX_DOCUMENTS)
          throw new ConflictException({
            code: 'B2B_DOCUMENT_LIMIT',
            message: `Mỗi doanh nghiệp gửi tối đa ${B2B_MAX_DOCUMENTS} giấy tờ`,
          });
        const [row] = await tx
          .insert(b2bDocuments)
          .values({
            id,
            tenantId: p.tenantId,
            companyId: p.companyId,
            kind,
            name,
            mime: type.mime,
            sizeBytes: data.length,
            sha256: createHash('sha256').update(data).digest('hex'),
            storageKey,
            uploadedBy: p.userId,
          })
          .returning();
        await this.audit.append(tx, {
          tenantId: p.tenantId,
          actorUserId: p.userId,
          action: 'b2b.document_uploaded',
          targetType: 'b2b_company',
          targetId: p.companyId,
          // The file name may hold personal data; kind, type and size are enough here.
          metadata: { documentId: id, kind, mime: type.mime, sizeBytes: data.length },
          ip,
        });
        await this.outbox.enqueue(tx, {
          tenantId: p.tenantId,
          type: 'partner.document.uploaded',
          payload: { companyId: p.companyId, documentId: id, kind },
        });
        const [me] = await tx
          .select({ name: users.displayName })
          .from(users)
          .where(eq(users.id, p.userId));
        return {
          id,
          kind,
          name: row!.name,
          mime: row!.mime,
          sizeBytes: row!.sizeBytes,
          createdAt: row!.createdAt.toISOString(),
          uploadedByName: me?.name ?? '',
        };
      });
    } catch (err) {
      await this.storage.remove(storageKey).catch(() => undefined);
      throw err;
    }
  }

  // ---------- invitations (Owner) ----------

  async invite(
    p: PartnerContext,
    input: PartnerInvite,
    ip: string | null,
  ): Promise<B2bInviteCreated> {
    if (!this.config.B2B_ENABLED) throw disabled();
    if (p.role !== 'owner') throw ownerOnly();
    if (p.status !== 'approved')
      throw new ConflictException({
        code: 'B2B_NOT_APPROVED',
        message: 'Doanh nghiệp cần được duyệt trước khi mời thêm người',
      });
    return this.db.withContext(this.ctx(p, ip), async (tx) => {
      const [member] = await tx
        .select({ userId: b2bCompanyUsers.userId })
        .from(b2bCompanyUsers)
        .innerJoin(users, eq(users.id, b2bCompanyUsers.userId))
        .where(
          and(
            eq(b2bCompanyUsers.companyId, p.companyId),
            eq(b2bCompanyUsers.status, 'active'),
            eq(users.email, input.email),
          ),
        );
      if (member)
        throw new ConflictException({
          code: 'B2B_ALREADY_MEMBER',
          message: 'Email này đã thuộc doanh nghiệp',
        });
      // A new invitation replaces any open one for the same e-mail.
      await tx
        .update(b2bCompanyInvites)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(b2bCompanyInvites.companyId, p.companyId),
            eq(b2bCompanyInvites.email, input.email),
            isNull(b2bCompanyInvites.acceptedAt),
            isNull(b2bCompanyInvites.revokedAt),
          ),
        );
      const { token, hash } = newSessionToken();
      const id = uuidv7();
      const createdAt = new Date();
      const expiresAt = new Date(
        createdAt.getTime() + this.config.INVITATION_TTL_DAYS * 86_400_000,
      );
      await tx.insert(b2bCompanyInvites).values({
        id,
        tenantId: p.tenantId,
        companyId: p.companyId,
        email: input.email,
        role: input.role,
        tokenHash: hash,
        invitedBy: p.userId,
        createdAt,
        expiresAt,
      });
      await this.audit.append(tx, {
        tenantId: p.tenantId,
        actorUserId: p.userId,
        action: 'b2b.invite_created',
        targetType: 'b2b_company',
        targetId: p.companyId,
        metadata: { inviteId: id, role: input.role },
        ip,
      });
      return {
        id,
        email: input.email,
        role: input.role,
        status: 'pending',
        createdAt: createdAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
        token,
      };
    });
  }

  async revokeInvite(p: PartnerContext, inviteId: string, ip: string | null): Promise<void> {
    if (!this.config.B2B_ENABLED) throw disabled();
    if (p.role !== 'owner') throw ownerOnly();
    await this.db.withContext(this.ctx(p, ip), async (tx) => {
      const done = await tx
        .update(b2bCompanyInvites)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(b2bCompanyInvites.id, inviteId),
            eq(b2bCompanyInvites.companyId, p.companyId),
            isNull(b2bCompanyInvites.acceptedAt),
            isNull(b2bCompanyInvites.revokedAt),
          ),
        )
        .returning({ id: b2bCompanyInvites.id });
      if (!done.length)
        throw new NotFoundException({
          code: 'B2B_INVITE_NOT_FOUND',
          message: 'Không có lời mời đang mở này',
        });
      await this.audit.append(tx, {
        tenantId: p.tenantId,
        actorUserId: p.userId,
        action: 'b2b.invite_revoked',
        targetType: 'b2b_company',
        targetId: p.companyId,
        metadata: { inviteId },
        ip,
      });
    });
  }

  /** The Owner takes a colleague out of the company (kept as 'removed', never deleted). */
  async removeMember(p: PartnerContext, userId: string, ip: string | null): Promise<void> {
    if (!this.config.B2B_ENABLED) throw disabled();
    if (p.role !== 'owner') throw ownerOnly();
    await this.db.withContext(this.ctx(p, ip), async (tx) => {
      const [m] = await tx
        .select()
        .from(b2bCompanyUsers)
        .where(
          and(
            eq(b2bCompanyUsers.companyId, p.companyId),
            eq(b2bCompanyUsers.userId, userId),
            eq(b2bCompanyUsers.status, 'active'),
          ),
        )
        .for('update');
      if (!m)
        throw new NotFoundException({
          code: 'B2B_MEMBER_NOT_FOUND',
          message: 'Người này không thuộc doanh nghiệp',
        });
      if (m.role === 'owner')
        throw new ForbiddenException({
          code: 'B2B_OWNER_LOCKED',
          message: 'Không gỡ được Chủ doanh nghiệp',
        });
      await tx
        .update(b2bCompanyUsers)
        .set({ status: 'removed' })
        .where(and(eq(b2bCompanyUsers.companyId, p.companyId), eq(b2bCompanyUsers.userId, userId)));
      await this.audit.append(tx, {
        tenantId: p.tenantId,
        actorUserId: p.userId,
        action: 'b2b.member_removed',
        targetType: 'b2b_company',
        targetId: p.companyId,
        metadata: { userId, role: m.role },
        ip,
      });
    });
  }

  // ---------- accepting an invitation (public, the invitee may have no account) ----------

  private async openInvite(token: string): Promise<InviteRow> {
    if (!this.config.B2B_ENABLED) throw disabled();
    const rows = await this.db.db.execute<InviteRow>(
      sql`SELECT * FROM b2b.invite_by_token(${hashToken(token)})`,
    );
    const inv = rows[0];
    if (!inv || inv.revoked_at)
      throw new NotFoundException({ code: 'INVITATION_INVALID', message: 'Lời mời không hợp lệ' });
    if (inv.accepted_at)
      throw new GoneException({ code: 'INVITATION_USED', message: 'Lời mời đã được dùng' });
    if (new Date(inv.expires_at).getTime() <= Date.now())
      throw new GoneException({ code: 'INVITATION_EXPIRED', message: 'Lời mời đã hết hạn' });
    if (inv.company_status !== 'approved')
      throw new GoneException({
        code: 'B2B_COMPANY_CLOSED',
        message: 'Doanh nghiệp mời bạn hiện không hoạt động',
      });
    return inv;
  }

  private async accountFor(email: string) {
    const [u] = await this.db.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.email, email), isNull(users.deletedAt)));
    return u ?? null;
  }

  async preview(token: string): Promise<PartnerInvitePreview> {
    const inv = await this.openInvite(token);
    return {
      companyName: inv.company_name,
      email: inv.email,
      role: inv.role,
      hasAccount: !!(await this.accountFor(inv.email)),
    };
  }

  async accept(
    input: PartnerInviteAccept,
    sessionUserId: string | null,
    client: { ip: string | null; userAgent: string | null },
  ): Promise<SessionResponse | { accepted: true }> {
    const inv = await this.openInvite(input.token);
    const existing = await this.accountFor(inv.email);
    let userId: string;
    let passwordHash: string | null = null;
    if (existing) {
      if (sessionUserId !== existing.id)
        throw new ForbiddenException({
          code: 'SIGN_IN_REQUIRED',
          message:
            'Email này đã có tài khoản. Hãy đăng nhập bằng tài khoản đó rồi chấp nhận lời mời.',
        });
      userId = existing.id;
    } else {
      if (
        !input.password ||
        !passwordSchema.safeParse(input.password).success ||
        !input.displayName
      )
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: 'Tài khoản mới cần tên hiển thị và mật khẩu từ 12 ký tự',
        });
      userId = uuidv7();
      passwordHash = await hashPassword(input.password);
    }

    await this.db.withContext({ userId, tenantId: inv.tenant_id }, async (tx) => {
      if (passwordHash)
        await tx
          .insert(users)
          .values({ id: userId, email: inv.email, displayName: input.displayName!, passwordHash });
      // Claim first, guarded on still open, so two concurrent accepts cannot both win.
      const claimed = await tx
        .update(b2bCompanyInvites)
        .set({ acceptedAt: new Date(), acceptedBy: userId })
        .where(
          and(
            eq(b2bCompanyInvites.id, inv.id),
            isNull(b2bCompanyInvites.acceptedAt),
            isNull(b2bCompanyInvites.revokedAt),
          ),
        )
        .returning({ id: b2bCompanyInvites.id });
      if (!claimed.length)
        throw new GoneException({ code: 'INVITATION_USED', message: 'Lời mời đã được dùng' });
      // A colleague removed earlier comes back with the invited role; an Owner is never changed.
      await tx
        .insert(b2bCompanyUsers)
        .values({
          tenantId: inv.tenant_id,
          companyId: inv.company_id,
          userId,
          role: inv.role,
          createdBy: userId,
        })
        .onConflictDoUpdate({
          target: [b2bCompanyUsers.companyId, b2bCompanyUsers.userId],
          set: { role: inv.role, status: 'active' },
          setWhere: sql`${b2bCompanyUsers.role} <> 'owner'`,
        });
      await this.audit.append(tx, {
        tenantId: inv.tenant_id,
        actorUserId: userId,
        action: 'b2b.member_added',
        targetType: 'b2b_company',
        targetId: inv.company_id,
        metadata: { userId, role: inv.role, via: 'invite', inviteId: inv.id },
        ip: client.ip,
      });
      await this.outbox.enqueue(tx, {
        tenantId: inv.tenant_id,
        type: 'partner.member.added',
        payload: { companyId: inv.company_id, userId, role: inv.role },
      });
    });
    return existing ? { accepted: true } : this.auth.createSession(userId, client);
  }
}
