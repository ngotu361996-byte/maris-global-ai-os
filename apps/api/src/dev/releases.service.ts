import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  devReleaseCreateSchema,
  devRollbackSchema,
  devUpgradeCreateSchema,
  devUpgradeDecisionSchema,
  type DevRelease,
  type DevReleaseCreateInput,
  type DevRollbackInput,
  type DevSigningKey,
  type DevUpgrade,
  type DevUpgradeCheck,
  type DevUpgradeCreateInput,
  type DevUpgradeDecisionInput,
  type DevUpgradeFile,
  type DevUpgradeLevel,
  type DevUpgradeStatus,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { DevService } from './dev.service';
import { TestsService } from './tests.service';
import { canonical, classifyPath, compareVersions, nextVersion, releaseBlockers, releaseNotes, scanSecrets, touchesApproval } from './release-rules';

const { devReleases, devRepositories, devSigningKeys, devTasks, devUpgrades, devWorkspaces, users } = schema;
type UpgradeRow = typeof devUpgrades.$inferSelect;
type ReleaseRow = typeof devReleases.$inferSelect;
type KeyRow = typeof devSigningKeys.$inferSelect;
const KEY_SCOPE = 'dev.signing_key';
const OPEN: DevUpgradeStatus[] = ['review', 'approved'];

/**
 * Self-upgrade with approval (spec Part 30), Approval Center and Release Manager (Part 28).
 *
 * A workspace's committed work is submitted as an upgrade: its commit is frozen, the changed files
 * set its level, and the checks run (security scan of what it adds, tests of exactly that code,
 * cross-check by a second AI, cost). People with dev.approve approve or reject it, and release it:
 * the frozen commit is merged into the base branch with a merge commit, tagged, signed with the
 * tenant's Ed25519 key and pushed. A rollback reverts that merge with a new commit. None of this is
 * open to the coding AI: it has no action for it, and every step here needs a person's session.
 */
@Injectable()
export class ReleasesService {
  constructor(
    private readonly db: DbService,
    private readonly dev: DevService,
    private readonly tests: TestsService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------------------- upgrades

  async submit(ctx: Ctx, workspaceId: string, input: DevUpgradeCreateInput): Promise<DevUpgrade> {
    const body = devUpgradeCreateSchema.parse(input);
    const { w, r, head, tree, files, patch } = await this.dev.freeze(ctx, workspaceId);
    const changed: DevUpgradeFile[] = files.map((f) => {
      const c = classifyPath(f.path);
      const o = f.oldPath ? classifyPath(f.oldPath) : c;
      const top = o.level > c.level ? o : c;
      return { path: f.path, state: f.state, added: f.additions, removed: f.deletions, level: top.level, reason: top.reason };
    });
    const computed = Math.max(1, ...changed.map((f) => f.level)) as DevUpgradeLevel;
    if (body.level && body.level < computed)
      throw new BadRequestException({ code: 'DEV_LEVEL_TOO_LOW', message: `Thay đổi này là cấp ${computed}; chỉ được nâng cấp lên, không hạ xuống` });
    const level = (body.level ?? computed) as DevUpgradeLevel;
    const secrets = scanSecrets(patch);
    const id = uuidv7();
    const row = await this.db.withContext(ctx, async (tx) => {
      const { checks, testRunId, cost } = await this.checks(tx, ctx.tenantId, { workspaceId, repoId: r.id, tree, files: changed, secrets });
      const [u] = await tx
        .insert(devUpgrades)
        .values({
          id,
          tenantId: ctx.tenantId,
          repoId: r.id,
          workspaceId,
          title: body.title,
          description: body.description,
          level,
          computedLevel: computed,
          status: 'review',
          baseBranch: w.baseBranch,
          baseCommit: w.baseCommit,
          headCommit: head,
          treeSha: tree,
          files: changed,
          checks,
          testRunId,
          costUsd: String(cost),
          createdBy: ctx.userId,
        })
        .returning()
        .catch((e: unknown) => {
          const err = e as { code?: string; cause?: { code?: string } };
          if ((err.code ?? err.cause?.code) === '23505')
            throw new ConflictException({ code: 'DEV_UPGRADE_OPEN', message: 'Nhánh này đã có một bản đang chờ duyệt. Rút bản đó trước khi trình lại.' });
          throw e;
        });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.upgrade_submitted',
        targetType: 'dev_upgrade',
        targetId: id,
        metadata: { workspaceId, commit: head, level, computedLevel: computed, files: changed.length, checks: checks.map((c) => `${c.key}:${c.status}`) },
        ip: ctx.ip,
      });
      return u!;
    });
    return this.one(ctx, row.id);
  }

  /** The checks of an upgrade, worked out from the database (the diff part is passed in). */
  private async checks(
    tx: Tx,
    tenantId: string,
    p: { workspaceId: string; repoId: string; tree: string; files: DevUpgradeFile[]; secrets: { path: string; line: number | null; kind: string }[] },
  ): Promise<{ checks: DevUpgradeCheck[]; testRunId: string | null; cost: number }> {
    const checks: DevUpgradeCheck[] = [];
    const counts = [1, 2, 3].map((l) => p.files.filter((f) => f.level === l).length);
    checks.push({
      key: 'impact',
      status: 'info',
      label: 'Ảnh hưởng',
      detail: `${p.files.length} file (cấp 1: ${counts[0]}, cấp 2: ${counts[1]}, cấp 3: ${counts[2]}), +${p.files.reduce((n, f) => n + f.added, 0)} −${p.files.reduce((n, f) => n + f.removed, 0)} dòng`,
    });
    const guard = p.files.filter((f) => touchesApproval(f.path));
    if (guard.length)
      checks.push({
        key: 'guard',
        status: 'warn',
        label: 'Cơ chế phê duyệt',
        detail: `Thay đổi chạm vào cơ chế phê duyệt, phát hành hoặc phân quyền: ${guard.slice(0, 5).map((f) => f.path).join(', ')}. Luôn là cấp 3, xem kỹ trước khi duyệt.`,
      });
    checks.push(
      p.secrets.length
        ? {
            key: 'security',
            status: 'fail',
            label: 'Kiểm tra bảo mật',
            detail: p.secrets
              .slice(0, 10)
              .map((s) => `${s.path}${s.line ? `:${s.line}` : ''} (${s.kind})`)
              .join('; '),
          }
        : { key: 'security', status: 'ok', label: 'Kiểm tra bảo mật', detail: 'Không thấy khóa, token, mật khẩu hay file bí mật trong thay đổi' },
    );

    // Tests of exactly this code: a run whose snapshot is the frozen tree.
    const run = await this.tests.latestOnTree(tx, tenantId, p.workspaceId, p.tree);
    const [repo] = await tx.select({ profile: devRepositories.testProfile }).from(devRepositories).where(eq(devRepositories.id, p.repoId));
    checks.push(
      !run
        ? {
            key: 'tests',
            status: 'warn',
            label: 'Kiểm thử',
            detail: repo?.profile ? 'Chưa chạy kiểm thử trên đúng bản này. Chạy ở tab Kiểm thử rồi kiểm tra lại.' : 'Kho chưa có cấu hình kiểm thử',
          }
        : run.status === 'passed'
          ? { key: 'tests', status: 'ok', label: 'Kiểm thử', detail: 'Đạt trên đúng bản này' }
          : run.status === 'queued' || run.status === 'running'
            ? { key: 'tests', status: 'warn', label: 'Kiểm thử', detail: 'Đang chạy. Kiểm tra lại khi xong.' }
            : run.status === 'cancelled'
              ? { key: 'tests', status: 'warn', label: 'Kiểm thử', detail: 'Lần chạy trên bản này đã dừng giữa chừng' }
              : { key: 'tests', status: 'fail', label: 'Kiểm thử', detail: `Lỗi${run.errorCount ? ` (${run.errorCount} lỗi)` : ''} trên đúng bản này` },
    );
    // Build DEMO and its preview (Part 30, steps 14-15): part of the same run; a failing page fails the tests too.
    const demo = run?.demo ?? null;
    if (demo || (repo?.profile as { demo?: unknown } | null)?.demo) {
      const bad = demo?.filter((d) => !d.ok) ?? [];
      checks.push(
        !demo || !run || run.status === 'queued' || run.status === 'running'
          ? { key: 'demo', status: 'warn', label: 'Bản DEMO', detail: 'Chưa có bản DEMO của đúng bản này. Chạy kiểm thử để dựng bản DEMO.' }
          : run.status === 'cancelled'
            ? { key: 'demo', status: 'warn', label: 'Bản DEMO', detail: 'Lần chạy đã dừng trước khi dựng xong bản DEMO' }
            : !bad.length
              ? { key: 'demo', status: 'ok', label: 'Bản DEMO', detail: `${demo.length} trang chạy được; xem ảnh chụp trước khi duyệt` }
              : demo.every((d) => d.status === null && !d.hasImage) && run.status !== 'passed'
                ? { key: 'demo', status: 'warn', label: 'Bản DEMO', detail: 'Chưa dựng bản DEMO vì kiểm thử chưa đạt' }
                : {
                    key: 'demo',
                    status: 'fail',
                    label: 'Bản DEMO',
                    detail: bad
                      .slice(0, 8)
                      .map((d) => `${d.page}: ${d.status ? `HTTP ${d.status}` : (d.error ?? 'không trả lời')}`)
                      .join('; '),
                  },
      );
    }

    // Coding by AI, the cross-check by a second AI, and what it cost.
    const tasks = await tx
      .select({ mode: devTasks.mode, review: devTasks.review, status: devTasks.status, cost: devTasks.costUsd })
      .from(devTasks)
      .where(and(eq(devTasks.tenantId, tenantId), eq(devTasks.workspaceId, p.workspaceId)));
    const cost = tasks.reduce((n, t) => n + Number(t.cost), 0);
    const dual = tasks.filter((t) => t.mode === 'dual' && t.review);
    checks.push(
      !tasks.length
        ? { key: 'cross_check', status: 'info', label: 'Kiểm tra chéo', detail: 'Không có việc AI trong nhánh này (người viết)' }
        : dual.some((t) => t.review!.verdict === 'approve')
          ? { key: 'cross_check', status: 'ok', label: 'Kiểm tra chéo', detail: 'AI kiểm tra chéo đã đồng ý' }
          : dual.length
            ? { key: 'cross_check', status: 'warn', label: 'Kiểm tra chéo', detail: 'AI kiểm tra chéo còn yêu cầu sửa' }
            : { key: 'cross_check', status: 'warn', label: 'Kiểm tra chéo', detail: 'Mã do AI viết nhưng chưa có AI thứ hai kiểm tra' },
    );
    checks.push({ key: 'cost', status: 'info', label: 'Chi phí AI', detail: `${cost.toFixed(4)} USD cho ${tasks.length} việc AI` });
    checks.push({ key: 'backup', status: 'info', label: 'Điểm quay lại', detail: 'Phát hành bằng một commit gộp; hoàn tác được bằng một commit đảo ngược' });
    return { checks, testRunId: run?.id ?? null, cost };
  }

  /** Works the checks out again (e.g. after a test run on this code finished). */
  async recheck(ctx: Ctx, id: string): Promise<DevUpgrade> {
    await this.db.withContext(ctx, async (tx) => {
      const u = await this.row(tx, ctx.tenantId, id);
      if (!OPEN.includes(u.status)) throw new ConflictException({ code: 'DEV_UPGRADE_CLOSED', message: 'Bản nâng cấp này đã kết thúc' });
      await this.refresh(tx, u);
    });
    return this.one(ctx, id);
  }

  /** Re-reads the tests, cross-check and cost; the security scan and the files do not change. */
  private async refresh(tx: Tx, u: UpgradeRow): Promise<UpgradeRow> {
    const security = u.checks.find((c) => c.key === 'security');
    const fresh = await this.checks(tx, u.tenantId, { workspaceId: u.workspaceId, repoId: u.repoId, tree: u.treeSha, files: u.files as DevUpgradeFile[], secrets: [] });
    const checks = fresh.checks.map((c) => (c.key === 'security' && security ? security : c));
    const [r] = await tx
      .update(devUpgrades)
      .set({ checks, testRunId: fresh.testRunId, costUsd: String(fresh.cost), updatedAt: new Date() })
      .where(eq(devUpgrades.id, u.id))
      .returning();
    return r!;
  }

  async decide(ctx: Ctx, id: string, input: DevUpgradeDecisionInput): Promise<DevUpgrade> {
    const body = devUpgradeDecisionSchema.parse(input);
    await this.db.withContext(ctx, async (tx) => {
      const cur = await this.locked(tx, ctx.tenantId, id);
      if (cur.status !== 'review') throw new ConflictException({ code: 'DEV_UPGRADE_DECIDED', message: 'Bản nâng cấp này không còn chờ duyệt' });
      if (body.decision === 'reject' && !body.note) throw new BadRequestException({ code: 'DEV_NOTE_REQUIRED', message: 'Ghi lý do từ chối' });
      const u = await this.refresh(tx, cur);
      if (body.decision === 'approve' && u.checks.some((c) => c.key === 'security' && c.status === 'fail'))
        throw new ConflictException({ code: 'DEV_UPGRADE_UNSAFE', message: 'Không duyệt được: kiểm tra bảo mật phát hiện bí mật trong thay đổi' });
      await tx
        .update(devUpgrades)
        .set({ status: body.decision === 'approve' ? 'approved' : 'rejected', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: body.note || null, updatedAt: new Date() })
        .where(eq(devUpgrades.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: body.decision === 'approve' ? 'dev.upgrade_approved' : 'dev.upgrade_rejected',
        targetType: 'dev_upgrade',
        targetId: id,
        metadata: { level: u.level, commit: u.headCommit, note: body.note },
        ip: ctx.ip,
      });
    });
    return this.one(ctx, id);
  }

  async withdraw(ctx: Ctx, id: string, canApprove: boolean): Promise<DevUpgrade> {
    await this.db.withContext(ctx, async (tx) => {
      const u = await this.locked(tx, ctx.tenantId, id);
      if (u.createdBy !== ctx.userId && !canApprove)
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Chỉ người trình hoặc người duyệt mới rút được' });
      if (!OPEN.includes(u.status)) throw new ConflictException({ code: 'DEV_UPGRADE_CLOSED', message: 'Bản nâng cấp này đã kết thúc' });
      await tx.update(devUpgrades).set({ status: 'withdrawn', updatedAt: new Date() }).where(eq(devUpgrades.id, id));
      await this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'dev.upgrade_withdrawn', targetType: 'dev_upgrade', targetId: id, metadata: {}, ip: ctx.ip });
    });
    return this.one(ctx, id);
  }

  // ------------------------------------------------------------------------------- releases

  async release(ctx: Ctx, id: string, input: DevReleaseCreateInput): Promise<DevRelease> {
    const body = devReleaseCreateSchema.parse(input);
    // Check and claim in one transaction, so two releases of one upgrade cannot both start.
    const prep = await this.db.withContext(ctx, async (tx) => {
      const u = await this.refresh(tx, await this.locked(tx, ctx.tenantId, id));
      const blockers = releaseBlockers({ status: u.status, level: u.level as DevUpgradeLevel, checks: u.checks });
      if (blockers.length) throw new ConflictException({ code: 'DEV_RELEASE_BLOCKED', message: blockers.join('. ') });
      const last = await this.lastVersion(tx, u.repoId);
      const version = body.version ?? nextVersion(last, u.level as DevUpgradeLevel);
      if (last && compareVersions(version, last) <= 0)
        throw new BadRequestException({ code: 'DEV_VERSION_OLD', message: `Phiên bản phải sau ${last}` });
      const [repo] = await tx.select({ name: devRepositories.name }).from(devRepositories).where(eq(devRepositories.id, u.repoId));
      const names = await this.names(tx, [u.decidedBy, ctx.userId]);
      // A level 1–2 upgrade released without a separate approval: the release is the approval.
      const approvedBy = u.status === 'approved' ? u.decidedBy : ctx.userId;
      const key = await this.key(tx, ctx.tenantId);
      return { u, version, repoName: repo?.name ?? '', approvedBy, approvedName: names.get(approvedBy ?? '') ?? null, releasedName: names.get(ctx.userId) ?? '', key };
    });
    const { u, version } = prep;
    const notes = releaseNotes({
      version,
      title: u.title,
      description: u.description,
      level: u.level as DevUpgradeLevel,
      files: u.files,
      checks: u.checks,
      approvedBy: prep.approvedName,
      releasedBy: prep.releasedName,
    });
    const landed = await this.dev.releaseMerge(ctx, u.repoId, {
      branch: u.baseBranch,
      commit: u.headCommit,
      message: `Phát hành ${version}: ${u.title}\n\nBản nâng cấp ${u.id}, cấp ${u.level}.`,
      tag: version,
      tagMessage: notes,
    });
    const releasedAt = new Date();
    const manifest = {
      format: 'maris-release/1',
      repoId: u.repoId,
      repo: prep.repoName,
      version,
      branch: u.baseBranch,
      commit: landed.commit,
      previousCommit: landed.previous,
      tree: landed.tree,
      upgradeId: u.id,
      upgradeCommit: u.headCommit,
      level: u.level,
      files: u.files.length,
      checks: Object.fromEntries(u.checks.map((c) => [c.key, c.status])),
      approvedBy: prep.approvedBy,
      releasedBy: ctx.userId,
      releasedAt: releasedAt.toISOString(),
    };
    const signature = this.sign(ctx.tenantId, prep.key, canonical(manifest));
    const releaseId = uuidv7();
    await this.db.withContext(ctx, async (tx) => {
      await tx.insert(devReleases).values({
        id: releaseId,
        tenantId: ctx.tenantId,
        repoId: u.repoId,
        upgradeId: u.id,
        version,
        branch: u.baseBranch,
        commit: landed.commit,
        previousCommit: landed.previous,
        notes,
        manifest,
        signature,
        keyId: prep.key.id,
        pushed: landed.pushed,
        status: 'released',
        createdBy: ctx.userId,
        createdAt: releasedAt,
      });
      await tx
        .update(devUpgrades)
        .set({
          status: 'released',
          ...(u.status === 'review' ? { decidedBy: ctx.userId, decidedAt: releasedAt } : {}),
          updatedAt: releasedAt,
        })
        .where(eq(devUpgrades.id, u.id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.released',
        targetType: 'dev_release',
        targetId: releaseId,
        metadata: { upgradeId: u.id, version, branch: u.baseBranch, commit: landed.commit, previous: landed.previous, pushed: landed.pushed, level: u.level },
        ip: ctx.ip,
      });
    });
    return this.releaseOne(ctx, releaseId);
  }

  async rollback(ctx: Ctx, id: string, input: DevRollbackInput): Promise<DevRelease> {
    const body = devRollbackSchema.parse(input);
    const rel = await this.db.withContext(ctx, async (tx) => {
      const [r] = await tx
        .select()
        .from(devReleases)
        .where(and(eq(devReleases.tenantId, ctx.tenantId), eq(devReleases.id, id)))
        .for('update');
      if (!r) throw new NotFoundException({ code: 'DEV_RELEASE_NOT_FOUND', message: 'Không có bản phát hành này' });
      if (r.status !== 'released') throw new ConflictException({ code: 'DEV_RELEASE_ROLLED_BACK', message: 'Bản này đã được hoàn tác' });
      return r;
    });
    const tag = `${rel.version}-rollback`;
    const landed = await this.dev.revertMerge(ctx, rel.repoId, {
      branch: rel.branch,
      merge: rel.commit,
      message: `Hoàn tác ${rel.version}${body.note ? `\n\n${body.note}` : ''}`,
      tag,
      tagMessage: `Hoàn tác ${rel.version}${body.note ? `: ${body.note}` : ''}`,
    });
    await this.db.withContext(ctx, async (tx) => {
      await tx
        .update(devReleases)
        .set({ status: 'rolled_back', rollbackCommit: landed.commit, rolledBackBy: ctx.userId, rolledBackAt: new Date() })
        .where(eq(devReleases.id, id));
      await tx.update(devUpgrades).set({ status: 'rolled_back', updatedAt: new Date() }).where(eq(devUpgrades.id, rel.upgradeId));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.rolled_back',
        targetType: 'dev_release',
        targetId: id,
        metadata: { version: rel.version, commit: landed.commit, note: body.note, pushed: landed.pushed },
        ip: ctx.ip,
      });
    });
    return this.releaseOne(ctx, id);
  }

  // ---------------------------------------------------------------------------- signing key

  /** The tenant's release key, made on first use. The private key never leaves this service. */
  private async key(tx: Tx, tenantId: string): Promise<KeyRow> {
    const [k] = await tx.select().from(devSigningKeys).where(eq(devSigningKeys.tenantId, tenantId));
    if (k) return k;
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const der = publicKey.export({ format: 'der', type: 'spki' });
    const id = uuidv7();
    const pem = privateKey.export({ format: 'pem', type: 'pkcs8' }).toString();
    const [row] = await tx
      .insert(devSigningKeys)
      .values({
        id,
        tenantId,
        algorithm: 'ed25519',
        publicKey: der.toString('base64'),
        fingerprint: fingerprint(der),
        privateSealed: this.vault.sealFor(KEY_SCOPE, tenantId, id, pem),
      })
      .onConflictDoNothing()
      .returning();
    if (row) return row;
    const [again] = await tx.select().from(devSigningKeys).where(eq(devSigningKeys.tenantId, tenantId));
    return again!;
  }

  private sign(tenantId: string, k: KeyRow, payload: string): string {
    const pem = this.vault.openFor(KEY_SCOPE, tenantId, k.id, k.privateSealed);
    return sign(null, Buffer.from(payload), createPrivateKey(pem)).toString('base64');
  }

  async signingKey(ctx: Ctx): Promise<DevSigningKey | null> {
    const [k] = await this.db.withContext(ctx, (tx) => tx.select().from(devSigningKeys).where(eq(devSigningKeys.tenantId, ctx.tenantId)));
    return k ? { algorithm: 'ed25519', publicKey: k.publicKey, fingerprint: k.fingerprint, createdAt: k.createdAt.toISOString() } : null;
  }

  // -------------------------------------------------------------------------------- reading

  async list(ctx: Ctx, status?: string): Promise<DevUpgrade[]> {
    return this.db.withContext(ctx, async (tx) => {
      const where = [eq(devUpgrades.tenantId, ctx.tenantId)];
      if (status === 'open') where.push(inArray(devUpgrades.status, OPEN));
      const rows = await tx
        .select()
        .from(devUpgrades)
        .where(and(...where))
        .orderBy(desc(devUpgrades.createdAt))
        .limit(100);
      return this.out(tx, rows);
    });
  }

  async forWorkspace(ctx: Ctx, workspaceId: string): Promise<DevUpgrade[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(devUpgrades)
        .where(and(eq(devUpgrades.tenantId, ctx.tenantId), eq(devUpgrades.workspaceId, workspaceId)))
        .orderBy(desc(devUpgrades.createdAt))
        .limit(50);
      return this.out(tx, rows);
    });
  }

  one(ctx: Ctx, id: string): Promise<DevUpgrade> {
    return this.db.withContext(ctx, async (tx) => (await this.out(tx, [await this.row(tx, ctx.tenantId, id)]))[0]!);
  }

  async releases(ctx: Ctx, repoId?: string): Promise<DevRelease[]> {
    return this.db.withContext(ctx, async (tx) => {
      const where = [eq(devReleases.tenantId, ctx.tenantId)];
      if (repoId) where.push(eq(devReleases.repoId, repoId));
      const rows = await tx
        .select()
        .from(devReleases)
        .where(and(...where))
        .orderBy(desc(devReleases.createdAt))
        .limit(100);
      return this.releasesOut(tx, rows);
    });
  }

  releaseOne(ctx: Ctx, id: string): Promise<DevRelease> {
    return this.db.withContext(ctx, async (tx) => {
      const [r] = await tx.select().from(devReleases).where(and(eq(devReleases.tenantId, ctx.tenantId), eq(devReleases.id, id)));
      if (!r) throw new NotFoundException({ code: 'DEV_RELEASE_NOT_FOUND', message: 'Không có bản phát hành này' });
      return (await this.releasesOut(tx, [r]))[0]!;
    });
  }

  // -------------------------------------------------------------------------------- helpers

  private async row(tx: Tx, tenantId: string, id: string): Promise<UpgradeRow> {
    const [u] = await tx.select().from(devUpgrades).where(and(eq(devUpgrades.tenantId, tenantId), eq(devUpgrades.id, id)));
    if (!u) throw new NotFoundException({ code: 'DEV_UPGRADE_NOT_FOUND', message: 'Không có bản nâng cấp này' });
    return u;
  }

  private async locked(tx: Tx, tenantId: string, id: string): Promise<UpgradeRow> {
    const [u] = await tx
      .select()
      .from(devUpgrades)
      .where(and(eq(devUpgrades.tenantId, tenantId), eq(devUpgrades.id, id)))
      .for('update');
    if (!u) throw new NotFoundException({ code: 'DEV_UPGRADE_NOT_FOUND', message: 'Không có bản nâng cấp này' });
    return u;
  }

  private async lastVersion(tx: Tx, repoId: string): Promise<string | null> {
    const rows = await tx.select({ v: devReleases.version }).from(devReleases).where(eq(devReleases.repoId, repoId));
    return rows.map((r) => r.v).sort(compareVersions).pop() ?? null;
  }

  private async names(tx: Tx, ids: (string | null)[]): Promise<Map<string, string>> {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map();
    const rows = await tx.select({ id: users.id, n: users.displayName }).from(users).where(inArray(users.id, list));
    return new Map(rows.map((r) => [r.id, r.n]));
  }

  private async out(tx: Tx, rows: UpgradeRow[]): Promise<DevUpgrade[]> {
    if (!rows.length) return [];
    const names = await this.names(tx, rows.flatMap((r) => [r.createdBy, r.decidedBy]));
    const ws = await tx
      .select({ id: devWorkspaces.id, title: devWorkspaces.title, branch: devWorkspaces.branch, repo: devRepositories.name })
      .from(devWorkspaces)
      .innerJoin(devRepositories, eq(devRepositories.id, devWorkspaces.repoId))
      .where(inArray(devWorkspaces.id, [...new Set(rows.map((r) => r.workspaceId))]));
    const wsOf = new Map(ws.map((w) => [w.id, w]));
    const last = new Map<string, string | null>();
    for (const repoId of new Set(rows.map((r) => r.repoId))) last.set(repoId, await this.lastVersion(tx, repoId));
    return rows.map((r) => {
      const w = wsOf.get(r.workspaceId);
      const level = r.level as DevUpgradeLevel;
      return {
        id: r.id,
        repoId: r.repoId,
        repoName: w?.repo ?? '',
        workspaceId: r.workspaceId,
        workspaceTitle: w?.title ?? '',
        branch: w?.branch ?? '',
        title: r.title,
        description: r.description,
        level,
        computedLevel: r.computedLevel as DevUpgradeLevel,
        status: r.status,
        baseBranch: r.baseBranch,
        baseCommit: r.baseCommit,
        headCommit: r.headCommit,
        treeSha: r.treeSha,
        files: r.files as DevUpgradeFile[],
        checks: r.checks,
        testRunId: r.testRunId,
        costUsd: Number(r.costUsd),
        createdBy: r.createdBy,
        createdByName: names.get(r.createdBy) ?? '',
        decidedByName: r.decidedBy ? (names.get(r.decidedBy) ?? '') : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        decisionNote: r.decisionNote,
        blockers: OPEN.includes(r.status) ? releaseBlockers({ status: r.status, level, checks: r.checks }) : [],
        nextVersion: nextVersion(last.get(r.repoId) ?? null, level),
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  private async releasesOut(tx: Tx, rows: ReleaseRow[]): Promise<DevRelease[]> {
    if (!rows.length) return [];
    const names = await this.names(tx, rows.flatMap((r) => [r.createdBy, r.rolledBackBy]));
    const ups = await tx
      .select({ id: devUpgrades.id, title: devUpgrades.title, level: devUpgrades.level, repo: devRepositories.name })
      .from(devUpgrades)
      .innerJoin(devRepositories, eq(devRepositories.id, devUpgrades.repoId))
      .where(inArray(devUpgrades.id, [...new Set(rows.map((r) => r.upgradeId))]));
    const upOf = new Map(ups.map((u) => [u.id, u]));
    const keys = await tx
      .select()
      .from(devSigningKeys)
      .where(inArray(devSigningKeys.id, [...new Set(rows.map((r) => r.keyId))]));
    const keyOf = new Map(keys.map((k) => [k.id, k]));
    return rows.map((r) => {
      const u = upOf.get(r.upgradeId);
      const k = keyOf.get(r.keyId);
      return {
        id: r.id,
        repoId: r.repoId,
        repoName: u?.repo ?? '',
        upgradeId: r.upgradeId,
        upgradeTitle: u?.title ?? '',
        level: (u?.level ?? 3) as DevUpgradeLevel,
        version: r.version,
        branch: r.branch,
        commit: r.commit,
        previousCommit: r.previousCommit,
        notes: r.notes,
        manifest: r.manifest,
        signature: r.signature,
        keyFingerprint: k?.fingerprint ?? '',
        verified: !!k && verifySignature(k.publicKey, canonical(r.manifest), r.signature),
        pushed: r.pushed,
        status: r.status,
        rollbackCommit: r.rollbackCommit,
        rolledBackByName: r.rolledBackBy ? (names.get(r.rolledBackBy) ?? '') : null,
        rolledBackAt: r.rolledBackAt?.toISOString() ?? null,
        createdByName: names.get(r.createdBy) ?? '',
        createdAt: r.createdAt.toISOString(),
      };
    });
  }
}

/** SHA-256 of the public key (SPKI DER), the first 16 bytes in hex, grouped by 4. */
export function fingerprint(der: Buffer): string {
  return createHash('sha256').update(der).digest('hex').slice(0, 32).match(/.{4}/g)!.join(':');
}

/** Checks a release signature against a public key (SPKI DER, base64). */
export function verifySignature(publicKey: string, payload: string, signature: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

