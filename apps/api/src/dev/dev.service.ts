import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  DEV_LIMITS,
  type DevCommit,
  type DevCommitInput,
  type DevDiffFile,
  type DevDiffResponse,
  type DevFile,
  type DevFileWriteInput,
  type DevPushResponse,
  type DevRepo,
  type DevRepoCreateInput,
  type DevRepoDetail,
  type DevSearchResponse,
  type DevTreeResponse,
  type DevWorkspace,
  type DevWorkspaceCreateInput,
  type DevWorkspaceDetail,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { isPrivate } from '../ai/url-guard';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { Git, GitError, scrub } from './git';
import { cleanPath, DevPathError, LOG_FORMAT, looksBinary, parseDiff, parseGrep, parseLog, parseStatus, safeRemote, workspaceBranch } from './rules';

const { devRepositories, devTasks, devWorkspaces, users } = schema;
type RepoRow = typeof devRepositories.$inferSelect;
type WsRow = typeof devWorkspaces.$inferSelect;

export const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** A change made by the coding engine for one of its tasks. */
export interface AiActor {
  taskId: string;
}

/**
 * Repositories and the Git Manager of the AI Development Studio (spec Part 28, 31, M36).
 *
 * A repository is a clone without a checkout at <DEV_WORKSPACE_DIR>/<tenant>/<repo>/repo; every
 * change is made in a workspace, a Git worktree at .../ws/<workspace> on its own maris/... branch.
 * Git commands of one repository run one at a time (they share the repository's index and refs).
 * The database holds what MARIS knows about each repository and workspace; Git holds the code.
 */
@Injectable()
export class DevService {
  private readonly log = new Logger(DevService.name);
  private readonly git: Git;
  private readonly root: string;
  private readonly locks = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly vault: SecretVaultService,
  ) {
    this.root = resolve(config.DEV_WORKSPACE_DIR);
    this.git = new Git(this.root, config.GIT_PATH, config.DEV_GIT_ALLOW_PRIVATE_URLS);
  }

  // ------------------------------------------------------------------------------- helpers

  private repoDir(r: { tenantId: string; id: string }): string {
    return join(this.root, r.tenantId, r.id, 'repo');
  }

  private wsDir(w: { tenantId: string; repoId: string; id: string }): string {
    return join(this.root, w.tenantId, w.repoId, 'ws', w.id);
  }

  /** Runs `fn` after every earlier Git job of the same repository has finished. */
  private serial<T>(repoId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(repoId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    const tail = next.catch(() => undefined);
    this.locks.set(repoId, tail);
    void tail.then(() => {
      if (this.locks.get(repoId) === tail) this.locks.delete(repoId);
    });
    return next;
  }

  private gitFailed(e: unknown, code = 'DEV_GIT_FAILED'): never {
    if (e instanceof GitError) throw new BadRequestException({ code, message: `Git: ${e.message}` });
    throw e;
  }

  private async audit1(ctx: Ctx, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>): Promise<void> {
    await this.db.withContext(ctx, (tx) =>
      this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action, targetType, targetId, metadata, ip: ctx.ip }),
    );
  }

  /** Only https (http too when private networks are allowed) to public addresses; no account in the URL. */
  private async checkRemote(raw: string): Promise<string> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new BadRequestException({ code: 'DEV_REMOTE_INVALID', message: 'Địa chỉ kho không hợp lệ' });
    }
    if (url.username || url.password)
      throw new BadRequestException({ code: 'DEV_REMOTE_INVALID', message: 'Không ghi tài khoản hay token trong địa chỉ: lưu token vào Secret Vault' });
    const allow = this.config.DEV_GIT_ALLOW_PRIVATE_URLS;
    if (url.protocol !== 'https:' && !(allow && url.protocol === 'http:'))
      throw new BadRequestException({ code: 'DEV_REMOTE_INVALID', message: 'Chỉ tải kho qua https' });
    if (url.search || url.hash) throw new BadRequestException({ code: 'DEV_REMOTE_INVALID', message: 'Địa chỉ kho không có ? hay #' });
    if (!allow) {
      const host = url.hostname.replace(/^\[|\]$/g, '');
      let addrs: string[];
      try {
        addrs = isIP(host) ? [host] : (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);
      } catch {
        throw new BadRequestException({ code: 'DEV_REMOTE_UNREACHABLE', message: `Không phân giải được tên miền ${host}` });
      }
      if (!addrs.length || addrs.some(isPrivate))
        throw new BadRequestException({ code: 'DEV_REMOTE_INVALID', message: 'Không tải kho từ địa chỉ mạng nội bộ' });
    }
    return url.toString();
  }

  private repoOut(r: RepoRow, open: number): DevRepo {
    return {
      id: r.id,
      name: r.name,
      remoteUrl: r.remoteUrl,
      secretName: r.secretName,
      defaultBranch: r.defaultBranch,
      status: r.status,
      error: r.error,
      fetchedAt: r.fetchedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      openWorkspaces: open,
    };
  }

  private wsOut(w: WsRow, createdBy: string): DevWorkspace {
    return {
      id: w.id,
      repoId: w.repoId,
      title: w.title,
      branch: w.branch,
      baseBranch: w.baseBranch,
      baseCommit: w.baseCommit,
      status: w.status,
      pushedCommit: w.pushedCommit,
      pushedAt: w.pushedAt?.toISOString() ?? null,
      createdBy,
      createdAt: w.createdAt.toISOString(),
    };
  }

  private async repoRow(tx: Tx, tenantId: string, id: string): Promise<RepoRow> {
    const [r] = await tx
      .select()
      .from(devRepositories)
      .where(and(eq(devRepositories.tenantId, tenantId), eq(devRepositories.id, id), isNull(devRepositories.removedAt)));
    if (!r) throw new NotFoundException({ code: 'DEV_REPO_NOT_FOUND', message: 'Không có kho mã nguồn này' });
    return r;
  }

  private async readyRepo(ctx: Ctx, id: string): Promise<RepoRow> {
    const r = await this.db.withContext(ctx, (tx) => this.repoRow(tx, ctx.tenantId, id));
    if (r.status !== 'ready') throw new ConflictException({ code: 'DEV_REPO_NOT_READY', message: 'Kho chưa sẵn sàng' });
    return r;
  }

  /** An open workspace and its repository. */
  private async openWs(ctx: Ctx, id: string, allowClosed = false): Promise<{ w: WsRow; r: RepoRow; dir: string }> {
    return this.db.withContext(ctx, async (tx) => {
      const [w] = await tx.select().from(devWorkspaces).where(and(eq(devWorkspaces.tenantId, ctx.tenantId), eq(devWorkspaces.id, id)));
      if (!w) throw new NotFoundException({ code: 'DEV_WORKSPACE_NOT_FOUND', message: 'Không có nhánh làm việc này' });
      if (w.status !== 'open' && !allowClosed)
        throw new ConflictException({ code: 'DEV_WORKSPACE_CLOSED', message: 'Nhánh làm việc này đã bỏ' });
      const r = await this.repoRow(tx, ctx.tenantId, w.repoId);
      return { w, r, dir: this.wsDir(w) };
    });
  }

  /**
   * Refuses changes by people while an AI works in the workspace, so neither writes over the
   * other. The coding engine passes its own task id and is let through.
   */
  private async assertIdle(ctx: Ctx, where: { workspaceId: string } | { repoId: string }, by?: AiActor): Promise<void> {
    if (by) return;
    const active = await this.db.withContext(ctx, (tx) =>
      'workspaceId' in where
        ? tx
            .select({ id: devTasks.id })
            .from(devTasks)
            .where(and(eq(devTasks.workspaceId, where.workspaceId), inArray(devTasks.status, ['queued', 'running'])))
            .limit(1)
        : tx
            .select({ id: devTasks.id })
            .from(devTasks)
            .innerJoin(devWorkspaces, eq(devWorkspaces.id, devTasks.workspaceId))
            .where(and(eq(devWorkspaces.repoId, where.repoId), inArray(devTasks.status, ['queued', 'running'])))
            .limit(1),
    );
    if (active.length)
      throw new ConflictException({ code: 'DEV_TASK_RUNNING', message: 'AI đang làm việc ở đây. Chờ AI làm xong hoặc dừng AI trước.' });
  }

  private async token(ctx: Ctx, r: RepoRow): Promise<string | undefined> {
    if (!r.secretName) return undefined;
    return this.db.withContext(ctx, (tx) => this.vault.resolveByName(tx, ctx.tenantId, r.secretName!));
  }

  /**
   * The absolute path of a workspace-relative path, after checking that it stays inside the
   * workspace even through links or junctions on the way.
   */
  private async inside(dir: string, rel: string): Promise<{ path: string; rel: string }> {
    let clean: string;
    try {
      clean = cleanPath(rel);
    } catch (e) {
      if (e instanceof DevPathError) throw new BadRequestException({ code: 'DEV_PATH_INVALID', message: e.message });
      throw e;
    }
    const base = await realpath(dir);
    const full = join(base, ...clean.split('/').filter(Boolean));
    // The deepest part of the path that exists must resolve inside the workspace.
    let probe = full;
    for (;;) {
      try {
        const real = await realpath(probe);
        if (real !== base && !real.startsWith(base + sep))
          throw new BadRequestException({ code: 'DEV_PATH_INVALID', message: 'Đường dẫn không được ra ngoài thư mục làm việc' });
        break;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        const up = dirname(probe);
        if (up === probe) break;
        probe = up;
      }
    }
    return { path: full, rel: clean };
  }

  // ---------------------------------------------------------------------------- repositories

  async listRepos(ctx: Ctx): Promise<DevRepo[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select({
          r: devRepositories,
          // Written out in full: inside the subquery an unqualified id would be the workspace's.
          open: sql<number>`(SELECT count(*)::int FROM dev.workspaces w WHERE w.repo_id = "repositories"."id" AND w.status = 'open')`,
        })
        .from(devRepositories)
        .where(and(eq(devRepositories.tenantId, ctx.tenantId), isNull(devRepositories.removedAt)))
        .orderBy(desc(devRepositories.createdAt));
      return rows.map((x) => this.repoOut(x.r, x.open));
    });
  }

  async createRepo(ctx: Ctx, input: DevRepoCreateInput): Promise<DevRepo> {
    const remote = input.remoteUrl ? await this.checkRemote(input.remoteUrl) : null;
    const id = uuidv7();
    const row = await this.db.withContext(ctx, async (tx) => {
      const [dup] = await tx
        .select({ id: devRepositories.id })
        .from(devRepositories)
        .where(and(eq(devRepositories.tenantId, ctx.tenantId), isNull(devRepositories.removedAt), sql`lower(${devRepositories.name}) = lower(${input.name})`));
      if (dup) throw new ConflictException({ code: 'DEV_REPO_EXISTS', message: 'Đã có kho cùng tên' });
      if (input.secretName) await this.vault.resolveByName(tx, ctx.tenantId, input.secretName);
      const [r] = await tx
        .insert(devRepositories)
        .values({
          id,
          tenantId: ctx.tenantId,
          name: input.name,
          remoteUrl: remote,
          secretName: input.secretName ?? null,
          defaultBranch: input.defaultBranch ?? 'main',
          status: remote ? 'cloning' : 'ready',
          createdBy: ctx.userId,
        })
        .returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.repo_added',
        targetType: 'dev_repository',
        targetId: id,
        metadata: { name: input.name, remote: remote ? safeRemote(remote) : null, secretName: input.secretName ?? null },
        ip: ctx.ip,
      });
      return r!;
    });
    const dir = this.repoDir(row);
    if (!remote) {
      try {
        await this.serial(id, async () => {
          await mkdir(dir, { recursive: true });
          await this.git.run({ cwd: dir, args: ['init', '--quiet', '--initial-branch', row.defaultBranch, '.'] });
          const author = await this.author(ctx);
          await this.git.run({ cwd: dir, args: ['commit', '--quiet', '--allow-empty', '-m', 'Khởi tạo kho'], config: author });
        });
      } catch (e) {
        await this.db.withContext(ctx, (tx) =>
          tx.update(devRepositories).set({ status: 'failed', error: e instanceof Error ? e.message.slice(0, 1000) : 'Lỗi' }).where(eq(devRepositories.id, id)),
        );
        this.gitFailed(e);
      }
      return this.repoOut(row, 0);
    }
    // Cloning can take minutes: it runs after the answer, and the page reads the status.
    void this.serial(id, () => this.clone(ctx, row, dir, input.defaultBranch ?? null));
    return this.repoOut(row, 0);
  }

  private async clone(ctx: Ctx, row: RepoRow, dir: string, wanted: string | null): Promise<void> {
    let token: string | undefined;
    try {
      token = await this.token(ctx, row);
      await rm(dir, { recursive: true, force: true });
      await mkdir(dirname(dir), { recursive: true });
      await this.git.run({
        cwd: dirname(dir),
        args: ['clone', '--quiet', '--no-checkout', '--no-tags', '--origin', 'origin', '--', row.remoteUrl!, dir],
        token,
        timeoutMs: DEV_LIMITS.cloneMinutes * 60_000,
      });
      const branches = await this.remoteBranches(dir);
      if (!branches.length) throw new GitError('Kho từ xa chưa có nhánh nào (kho trống)', '', null);
      let branch = wanted;
      if (branch && !branches.includes(branch)) throw new GitError(`Kho không có nhánh ${branch}`, '', null);
      if (!branch) {
        const head = await this.git.run({ cwd: dir, args: ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'] }).catch(() => '');
        const h = head.trim().replace(/^origin\//, '');
        branch = branches.includes(h) ? h : branches.includes('main') ? 'main' : branches.includes('master') ? 'master' : branches[0]!;
      }
      await this.db.withContext(ctx, (tx) =>
        tx.update(devRepositories).set({ status: 'ready', error: null, defaultBranch: branch, fetchedAt: new Date() }).where(eq(devRepositories.id, row.id)),
      );
    } catch (e) {
      const msg = scrub(e instanceof Error ? e.message : 'Lỗi không xác định', token).slice(0, 1000);
      this.log.warn(`clone of repository ${row.id} failed: ${msg}`);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      await this.db
        .withContext(ctx, (tx) => tx.update(devRepositories).set({ status: 'failed', error: msg }).where(eq(devRepositories.id, row.id)))
        .catch(() => undefined);
    }
  }

  private async remoteBranches(dir: string): Promise<string[]> {
    const out = await this.git.run({ cwd: dir, args: ['for-each-ref', '--format=%(refname:strip=3)', 'refs/remotes/origin'] });
    return out
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s && s !== 'HEAD');
  }

  private async branchesOf(r: RepoRow): Promise<string[]> {
    const dir = this.repoDir(r);
    if (r.remoteUrl) return this.remoteBranches(dir);
    const out = await this.git.run({ cwd: dir, args: ['for-each-ref', '--format=%(refname:strip=2)', 'refs/heads'] });
    return out
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith('maris/'));
  }

  async repo(ctx: Ctx, id: string): Promise<DevRepoDetail> {
    const { r, ws, open } = await this.db.withContext(ctx, async (tx) => {
      const r = await this.repoRow(tx, ctx.tenantId, id);
      const ws = await tx
        .select({ w: devWorkspaces, by: users.displayName })
        .from(devWorkspaces)
        .innerJoin(users, eq(users.id, devWorkspaces.createdBy))
        .where(and(eq(devWorkspaces.tenantId, ctx.tenantId), eq(devWorkspaces.repoId, id)))
        .orderBy(desc(devWorkspaces.createdAt))
        .limit(100);
      return { r, ws, open: ws.filter((x) => x.w.status === 'open').length };
    });
    const branches = r.status === 'ready' ? await this.serial(id, () => this.branchesOf(r)).catch(() => []) : [];
    return { ...this.repoOut(r, open), branches, workspaces: ws.map((x) => this.wsOut(x.w, x.by)) };
  }

  async fetch(ctx: Ctx, id: string): Promise<DevRepo> {
    const r = await this.readyRepo(ctx, id);
    if (!r.remoteUrl) throw new BadRequestException({ code: 'DEV_NO_REMOTE', message: 'Kho này không có kho từ xa' });
    const token = await this.token(ctx, r);
    await this.serial(id, () =>
      this.git.run({ cwd: this.repoDir(r), args: ['fetch', '--quiet', '--prune', '--no-tags', 'origin'], token, timeoutMs: DEV_LIMITS.cloneMinutes * 60_000 }),
    ).catch((e) => this.gitFailed(e));
    const row = await this.db.withContext(ctx, async (tx) => {
      const [x] = await tx.update(devRepositories).set({ fetchedAt: new Date() }).where(eq(devRepositories.id, id)).returning();
      await this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'dev.repo_fetched', targetType: 'dev_repository', targetId: id, metadata: {}, ip: ctx.ip });
      return x!;
    });
    return this.repoOut(row, 0);
  }

  async removeRepo(ctx: Ctx, id: string): Promise<void> {
    await this.assertIdle(ctx, { repoId: id });
    const r = await this.db.withContext(ctx, async (tx) => {
      const r = await this.repoRow(tx, ctx.tenantId, id);
      if (r.status === 'cloning') throw new ConflictException({ code: 'DEV_REPO_BUSY', message: 'Kho đang tải về, chờ xong rồi gỡ' });
      await tx.update(devRepositories).set({ removedAt: new Date() }).where(eq(devRepositories.id, id));
      await tx
        .update(devWorkspaces)
        .set({ status: 'discarded', closedAt: new Date() })
        .where(and(eq(devWorkspaces.repoId, id), eq(devWorkspaces.status, 'open')));
      await this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'dev.repo_removed', targetType: 'dev_repository', targetId: id, metadata: { name: r.name }, ip: ctx.ip });
      return r;
    });
    await this.serial(id, () => rm(join(this.root, r.tenantId, r.id), { recursive: true, force: true }));
  }

  // ------------------------------------------------------------------------------ workspaces

  private async author(ctx: Ctx): Promise<Record<string, string>> {
    const [u] = await this.db.withContext(ctx, (tx) => tx.select({ name: users.displayName, email: users.email }).from(users).where(eq(users.id, ctx.userId)));
    return { 'user.name': u?.name ?? 'MARIS', 'user.email': u?.email ?? 'maris@localhost' };
  }

  async createWorkspace(ctx: Ctx, repoId: string, input: DevWorkspaceCreateInput): Promise<DevWorkspace> {
    const r = await this.readyRepo(ctx, repoId);
    const base = input.base ?? r.defaultBranch;
    const id = uuidv7();
    const branch = workspaceBranch(input.title, id);
    const ws = { tenantId: ctx.tenantId, repoId, id };
    const dir = this.wsDir(ws);
    const baseCommit = await this.serial(repoId, async () => {
      const ref = r.remoteUrl ? `refs/remotes/origin/${base}` : `refs/heads/${base}`;
      const commit = (await this.git.run({ cwd: this.repoDir(r), args: ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`] }).catch(() => '')).trim();
      if (!commit) throw new BadRequestException({ code: 'DEV_BRANCH_NOT_FOUND', message: `Kho không có nhánh ${base}` });
      await mkdir(dirname(dir), { recursive: true });
      await this.git.run({ cwd: this.repoDir(r), args: ['worktree', 'add', '--quiet', '-b', branch, dir, commit] });
      return commit;
    }).catch((e) => this.gitFailed(e));
    const row = await this.db.withContext(ctx, async (tx) => {
      const [w] = await tx
        .insert(devWorkspaces)
        .values({ id, tenantId: ctx.tenantId, repoId, title: input.title, branch, baseBranch: base, baseCommit, status: 'open', createdBy: ctx.userId })
        .returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.workspace_created',
        targetType: 'dev_workspace',
        targetId: id,
        metadata: { repo: r.name, branch, base, baseCommit },
        ip: ctx.ip,
      });
      return w!;
    });
    const [me] = await this.db.withContext(ctx, (tx) => tx.select({ n: users.displayName }).from(users).where(eq(users.id, ctx.userId)));
    return this.wsOut(row, me?.n ?? '');
  }

  async workspace(ctx: Ctx, id: string): Promise<DevWorkspaceDetail> {
    const { w, r, dir } = await this.openWs(ctx, id, true);
    const [by] = await this.db.withContext(ctx, (tx) => tx.select({ n: users.displayName }).from(users).where(eq(users.id, w.createdBy)));
    const base = { ...this.wsOut(w, by?.n ?? ''), repoName: r.name, remoteUrl: r.remoteUrl };
    if (w.status !== 'open') return { ...base, head: w.pushedCommit ?? w.baseCommit, uncommitted: [], commits: [] };
    return this.serial(w.repoId, async () => {
      const head = (await this.git.run({ cwd: dir, args: ['rev-parse', 'HEAD'] })).trim();
      const status = await this.git.run({ cwd: dir, args: ['status', '--porcelain=v1', '-z', '--untracked-files=all'] });
      const log = await this.git.run({ cwd: dir, args: ['log', `--max-count=${DEV_LIMITS.logCommits}`, `--format=${LOG_FORMAT}`, `${w.baseCommit}..HEAD`] });
      return { ...base, head, uncommitted: parseStatus(status), commits: parseLog(log) };
    }).catch((e) => this.gitFailed(e));
  }

  async discard(ctx: Ctx, id: string): Promise<void> {
    const { w, r, dir } = await this.openWs(ctx, id);
    await this.assertIdle(ctx, { workspaceId: id });
    await this.serial(w.repoId, async () => {
      await this.git.run({ cwd: this.repoDir(r), args: ['worktree', 'remove', '--force', dir] }).catch(async () => {
        await rm(dir, { recursive: true, force: true });
        await this.git.run({ cwd: this.repoDir(r), args: ['worktree', 'prune'] });
      });
      await this.git.run({ cwd: this.repoDir(r), args: ['branch', '-D', '--', w.branch] }).catch(() => undefined);
    });
    await this.db.withContext(ctx, async (tx) => {
      await tx.update(devWorkspaces).set({ status: 'discarded', closedAt: new Date() }).where(eq(devWorkspaces.id, id));
      await this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'dev.workspace_discarded', targetType: 'dev_workspace', targetId: id, metadata: { branch: w.branch }, ip: ctx.ip });
    });
  }

  // ----------------------------------------------------------------------------------- files

  async tree(ctx: Ctx, id: string, rel: string): Promise<DevTreeResponse> {
    const { dir } = await this.openWs(ctx, id);
    const { path, rel: clean } = await this.inside(dir, rel);
    let names: string[];
    try {
      const st = await lstat(path);
      if (!st.isDirectory()) throw new BadRequestException({ code: 'DEV_NOT_A_FOLDER', message: 'Đây không phải thư mục' });
      names = await readdir(path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new NotFoundException({ code: 'DEV_PATH_NOT_FOUND', message: 'Không có thư mục này' });
      throw e;
    }
    names = names.filter((n) => n !== '.git');
    const truncated = names.length > DEV_LIMITS.treeEntries;
    const entries = await Promise.all(
      names.slice(0, DEV_LIMITS.treeEntries).map(async (name) => {
        const st = await lstat(join(path, name));
        const kind: 'file' | 'dir' = st.isDirectory() ? 'dir' : 'file';
        return { name, path: clean ? `${clean}/${name}` : name, kind, size: kind === 'file' ? st.size : null };
      }),
    );
    entries.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1));
    return { path: clean, entries, truncated };
  }

  async readFile(ctx: Ctx, id: string, rel: string): Promise<DevFile> {
    const { dir } = await this.openWs(ctx, id);
    const { path, rel: clean } = await this.inside(dir, rel);
    const st = await lstat(path).catch(() => null);
    if (!st || !st.isFile()) throw new NotFoundException({ code: 'DEV_PATH_NOT_FOUND', message: 'Không có file này' });
    if (st.size > DEV_LIMITS.fileBytes) return { path: clean, content: null, hash: '', size: st.size, binary: false, tooLarge: true };
    const buf = await readFile(path);
    const binary = looksBinary(buf);
    return { path: clean, content: binary ? null : buf.toString('utf8'), hash: sha256(buf), size: buf.length, binary, tooLarge: false };
  }

  async writeFile(ctx: Ctx, id: string, input: DevFileWriteInput, by?: AiActor): Promise<DevFile> {
    const { w, dir } = await this.openWs(ctx, id);
    await this.assertIdle(ctx, { workspaceId: id }, by);
    const { path, rel } = await this.inside(dir, input.path);
    if (!rel) throw new BadRequestException({ code: 'DEV_PATH_INVALID', message: 'Thiếu tên file' });
    const buf = Buffer.from(input.content, 'utf8');
    await this.serial(w.repoId, async () => {
      const st = await lstat(path).catch(() => null);
      if (st && !st.isFile()) throw new ConflictException({ code: 'DEV_PATH_IS_FOLDER', message: 'Đã có thư mục cùng tên' });
      if (st) {
        const now = sha256(await readFile(path));
        if (input.baseHash !== now)
          throw new ConflictException({ code: 'DEV_FILE_CHANGED', message: 'File đã bị thay đổi từ lúc bạn mở. Mở lại file để lấy bản mới.' });
      } else if (input.baseHash) {
        throw new ConflictException({ code: 'DEV_FILE_CHANGED', message: 'File đã bị xóa từ lúc bạn mở' });
      }
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, buf);
    });
    await this.audit1(ctx, 'dev.file_saved', 'dev_workspace', id, { path: rel, bytes: buf.length, ...(by ? { taskId: by.taskId } : {}) });
    return { path: rel, content: input.content, hash: sha256(buf), size: buf.length, binary: false, tooLarge: false };
  }

  async deleteFile(ctx: Ctx, id: string, rel: string, by?: AiActor): Promise<void> {
    const { w, dir } = await this.openWs(ctx, id);
    await this.assertIdle(ctx, { workspaceId: id }, by);
    const { path, rel: clean } = await this.inside(dir, rel);
    await this.serial(w.repoId, async () => {
      const st = await lstat(path).catch(() => null);
      if (!st || !st.isFile()) throw new NotFoundException({ code: 'DEV_PATH_NOT_FOUND', message: 'Không có file này' });
      await rm(path);
    });
    await this.audit1(ctx, 'dev.file_deleted', 'dev_workspace', id, { path: clean, ...(by ? { taskId: by.taskId } : {}) });
  }

  async search(ctx: Ctx, id: string, q: string): Promise<DevSearchResponse> {
    const { w, dir } = await this.openWs(ctx, id);
    const out = await this.serial(w.repoId, () =>
      this.git.run({ cwd: dir, args: ['grep', '--untracked', '-n', '-I', '-F', '-i', '--null', '--no-color', '--max-count=20', '-e', q, '--'] }),
    ).catch((e) => {
      // Git grep exits with 1 when nothing matches.
      if (e instanceof GitError && e.code === 1) return '';
      return this.gitFailed(e);
    });
    return parseGrep(out, DEV_LIMITS.searchResults);
  }

  // ------------------------------------------------------------------------------------- git

  /**
   * A snapshot of the workspace as it is now, uncommitted changes included and ignored files
   * (node_modules, .env, …) left out: a Git tree object written through a temporary index, so the
   * workspace's own index is not touched. The tree stays in the repository's object store (gc is
   * off) and is what a test run tests.
   */
  async snapshot(ctx: Ctx, id: string): Promise<{ head: string; tree: string; repoId: string }> {
    const { w, dir } = await this.openWs(ctx, id);
    const index = join(this.root, '.maris', `index-${uuidv7()}`);
    const env = { GIT_INDEX_FILE: index };
    return this.serial(w.repoId, async () => {
      try {
        const head = (await this.git.run({ cwd: dir, args: ['rev-parse', 'HEAD'] })).trim();
        await this.git.run({ cwd: dir, args: ['read-tree', 'HEAD'], env });
        await this.git.run({ cwd: dir, args: ['add', '--all'], env, timeoutMs: 5 * 60_000 });
        const tree = (await this.git.run({ cwd: dir, args: ['write-tree'], env })).trim();
        return { head, tree, repoId: w.repoId };
      } finally {
        await rm(index, { force: true });
      }
    }).catch((e) => this.gitFailed(e));
  }

  /** A gzipped tar of a snapshot tree, for the worker that tests it. */
  async archive(ctx: Ctx, repoId: string, tree: string): Promise<Readable> {
    if (!/^[0-9a-f]{40,64}$/.test(tree)) throw new BadRequestException({ code: 'DEV_TREE_INVALID', message: 'Ảnh chụp không hợp lệ' });
    const r = await this.db.withContext(ctx, (tx) => this.repoRow(tx, ctx.tenantId, repoId));
    const child = this.git.stream({ cwd: this.repoDir(r), args: ['archive', '--format=tar.gz', tree] });
    child.stderr.resume();
    return child.stdout;
  }

  /** The package.json files of a commit (outside node_modules), for a software bill of materials. */
  async packageFiles(ctx: Ctx, repoId: string, commit: string): Promise<{ path: string; text: string }[]> {
    if (!/^[0-9a-f]{40,64}$/.test(commit)) throw new BadRequestException({ code: 'DEV_TREE_INVALID', message: 'Ảnh chụp không hợp lệ' });
    const r = await this.db.withContext(ctx, (tx) => this.repoRow(tx, ctx.tenantId, repoId));
    const cwd = this.repoDir(r);
    return this.serial(repoId, async () => {
      const files = (await this.git.run({ cwd, args: ['ls-tree', '-r', '--name-only', '-z', commit] }))
        .split('\0')
        .filter((f) => /(^|\/)package\.json$/.test(f) && !f.split('/').includes('node_modules'))
        .slice(0, 200);
      const out: { path: string; text: string }[] = [];
      for (const path of files) out.push({ path, text: await this.git.run({ cwd, args: ['cat-file', 'blob', `${commit}:${path}`] }) });
      return out;
    }).catch((e) => this.gitFailed(e));
  }

  async diff(ctx: Ctx, id: string): Promise<DevDiffResponse> {
    const { w, dir } = await this.openWs(ctx, id);
    const out = await this.serial(w.repoId, async () => {
      // New files are marked "to be added" so the diff shows them; nothing is committed.
      await this.git.run({ cwd: dir, args: ['add', '--all', '--intent-to-add'] });
      return this.git.run({ cwd: dir, args: ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', w.baseCommit, '--'] });
    }).catch((e) => this.gitFailed(e));
    let text = out;
    let truncated = false;
    if (text.length > DEV_LIMITS.diffBytes) {
      const cut = text.lastIndexOf('\ndiff --git ', DEV_LIMITS.diffBytes);
      text = cut > 0 ? text.slice(0, cut + 1) : '';
      truncated = true;
    }
    return { base: w.baseCommit, files: parseDiff(text), truncated };
  }

  async commit(ctx: Ctx, id: string, input: DevCommitInput): Promise<DevCommit> {
    const { w, dir } = await this.openWs(ctx, id);
    await this.assertIdle(ctx, { workspaceId: id });
    const author = await this.author(ctx);
    const c = await this.serial(w.repoId, async () => {
      await this.git.run({ cwd: dir, args: ['add', '--all'] });
      const staged = await this.git.run({ cwd: dir, args: ['diff', '--cached', '--name-only', '-z'] });
      if (!staged) throw new ConflictException({ code: 'DEV_NOTHING_TO_COMMIT', message: 'Chưa có thay đổi nào để commit' });
      await this.git.run({ cwd: dir, args: ['commit', '--quiet', '--no-verify', '-m', input.message], config: author });
      const log = await this.git.run({ cwd: dir, args: ['log', '-1', `--format=${LOG_FORMAT}`] });
      return { commit: parseLog(log)[0]!, files: staged.split('\0').filter(Boolean).length };
    }).catch((e) => this.gitFailed(e));
    await this.audit1(ctx, 'dev.committed', 'dev_workspace', id, { branch: w.branch, commit: c.commit.sha, files: c.files });
    return c.commit;
  }

  async push(ctx: Ctx, id: string): Promise<DevPushResponse> {
    const { w, r, dir } = await this.openWs(ctx, id);
    await this.assertIdle(ctx, { workspaceId: id });
    if (!r.remoteUrl) throw new BadRequestException({ code: 'DEV_NO_REMOTE', message: 'Kho này không có kho từ xa để đẩy lên' });
    // Workspace branches are always maris/...; the default branch is never pushed to from here.
    if (!w.branch.startsWith('maris/')) throw new BadRequestException({ code: 'DEV_PUSH_REFUSED', message: 'Chỉ đẩy nhánh làm việc của MARIS' });
    const token = await this.token(ctx, r);
    const head = await this.serial(w.repoId, async () => {
      const head = (await this.git.run({ cwd: dir, args: ['rev-parse', 'HEAD'] })).trim();
      if (head === w.baseCommit) throw new ConflictException({ code: 'DEV_NOTHING_TO_PUSH', message: 'Nhánh chưa có commit nào' });
      await this.git.run({ cwd: dir, args: ['push', '--quiet', '--no-verify', 'origin', `${head}:refs/heads/${w.branch}`], token, timeoutMs: DEV_LIMITS.cloneMinutes * 60_000 });
      return head;
    }).catch((e) => this.gitFailed(e, 'DEV_PUSH_FAILED'));
    await this.db.withContext(ctx, async (tx) => {
      await tx.update(devWorkspaces).set({ pushedCommit: head, pushedAt: new Date() }).where(eq(devWorkspaces.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.pushed',
        targetType: 'dev_workspace',
        targetId: id,
        metadata: { remote: safeRemote(r.remoteUrl!), branch: w.branch, commit: head },
        ip: ctx.ip,
      });
    });
    return { branch: w.branch, commit: head };
  }

  // ------------------------------------------------------------------------- upgrades, releases

  /**
   * What a workspace would be submitted as: its committed head (the work must be committed, and no
   * AI may be working in it), the tree, and the diff from its base.
   */
  async freeze(ctx: Ctx, id: string): Promise<{ w: WsRow; r: RepoRow; head: string; tree: string; files: DevDiffFile[]; patch: string }> {
    const { w, r, dir } = await this.openWs(ctx, id);
    await this.assertIdle(ctx, { workspaceId: id });
    return this.serial(w.repoId, async () => {
      const status = await this.git.run({ cwd: dir, args: ['status', '--porcelain=v1', '-z', '--untracked-files=all'] });
      if (status) throw new ConflictException({ code: 'DEV_UPGRADE_UNCOMMITTED', message: 'Nhánh còn thay đổi chưa commit. Commit hoặc bỏ chúng rồi trình duyệt.' });
      const head = (await this.git.run({ cwd: dir, args: ['rev-parse', 'HEAD'] })).trim();
      if (head === w.baseCommit) throw new ConflictException({ code: 'DEV_NOTHING_TO_SUBMIT', message: 'Nhánh chưa có commit nào để trình duyệt' });
      const tree = (await this.git.run({ cwd: dir, args: ['rev-parse', 'HEAD^{tree}'] })).trim();
      const patch = await this.git.run({ cwd: dir, args: ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', w.baseCommit, head, '--'] });
      return { w, r, head, tree, files: parseDiff(patch), patch };
    }).catch((e) => this.gitFailed(e));
  }

  /** The base branch's head as MARIS knows it (after reading the remote again when there is one). */
  private async branchHead(r: RepoRow, branch: string, token: string | undefined): Promise<{ ref: string; head: string }> {
    const dir = this.repoDir(r);
    if (r.remoteUrl)
      await this.git.run({ cwd: dir, args: ['fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], token, timeoutMs: DEV_LIMITS.cloneMinutes * 60_000 });
    const ref = r.remoteUrl ? `refs/remotes/origin/${branch}` : `refs/heads/${branch}`;
    const head = (await this.git.run({ cwd: dir, args: ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`] }).catch(() => '')).trim();
    if (!head) throw new BadRequestException({ code: 'DEV_BRANCH_NOT_FOUND', message: `Kho không có nhánh ${branch}` });
    return { ref, head };
  }

  /**
   * Writes `tree` as a commit on top of the branch, tags it, and moves the branch (pushing both to
   * the remote when there is one; the push is not forced, so a branch that moved meanwhile refuses).
   */
  private async land(
    ctx: Ctx,
    r: RepoRow,
    p: { branch: string; ref: string; previous: string; tree: string; parents: string[]; message: string; tag: string; tagMessage: string; token?: string },
  ): Promise<{ commit: string; pushed: boolean }> {
    const dir = this.repoDir(r);
    const author = await this.author(ctx);
    const exists = (await this.git.run({ cwd: dir, args: ['rev-parse', '--verify', '--quiet', `refs/tags/${p.tag}`] }).catch(() => '')).trim();
    if (exists) throw new ConflictException({ code: 'DEV_TAG_EXISTS', message: `Đã có thẻ ${p.tag} trong kho` });
    const commit = (
      await this.git.run({ cwd: dir, args: ['commit-tree', p.tree, ...p.parents.flatMap((x) => ['-p', x]), '-m', p.message], config: author })
    ).trim();
    await this.git.run({ cwd: dir, args: ['tag', '-a', p.tag, '-m', p.tagMessage, commit], config: author });
    try {
      if (r.remoteUrl)
        await this.git.run({
          cwd: dir,
          args: ['push', '--quiet', '--no-verify', '--atomic', 'origin', `${commit}:refs/heads/${p.branch}`, `refs/tags/${p.tag}:refs/tags/${p.tag}`],
          token: p.token,
          timeoutMs: DEV_LIMITS.cloneMinutes * 60_000,
        });
      // A local branch moves by compare-and-swap (it must still be where it was read). With a
      // remote the non-forced push was that check; git has moved the remote-tracking ref already.
      await this.git.run({ cwd: dir, args: ['update-ref', p.ref, commit, ...(r.remoteUrl ? [] : [p.previous])] });
    } catch (e) {
      await this.git.run({ cwd: dir, args: ['tag', '-d', p.tag] }).catch(() => undefined);
      throw e;
    }
    return { commit, pushed: !!r.remoteUrl };
  }

  /**
   * Releases a frozen commit: merges it into the base branch with a merge commit (so the release
   * can be reverted as one), tags it, and pushes the branch and the tag. Refuses on a conflict.
   */
  async releaseMerge(
    ctx: Ctx,
    repoId: string,
    p: { branch: string; commit: string; message: string; tag: string; tagMessage: string },
  ): Promise<{ commit: string; previous: string; tree: string; pushed: boolean }> {
    const r = await this.readyRepo(ctx, repoId);
    await this.assertIdle(ctx, { repoId });
    const token = await this.token(ctx, r);
    return this.serial(repoId, async () => {
      const { ref, head: previous } = await this.branchHead(r, p.branch, token);
      const tree = await this.mergeTree(r, ['--write-tree', '--no-messages', previous, p.commit]);
      const out = await this.land(ctx, r, { ...p, ref, previous, tree, parents: [previous, p.commit], token });
      return { ...out, previous, tree };
    }).catch((e) => this.gitFailed(e, 'DEV_RELEASE_FAILED'));
  }

  /** Undoes a release on its branch with a new commit that reverts its merge commit. */
  async revertMerge(
    ctx: Ctx,
    repoId: string,
    p: { branch: string; merge: string; message: string; tag: string; tagMessage: string },
  ): Promise<{ commit: string; pushed: boolean }> {
    const r = await this.readyRepo(ctx, repoId);
    await this.assertIdle(ctx, { repoId });
    const token = await this.token(ctx, r);
    return this.serial(repoId, async () => {
      const { ref, head: previous } = await this.branchHead(r, p.branch, token);
      // Three-way merge of the branch with the merge's first parent, based on the merge itself.
      const tree = await this.mergeTree(r, ['--write-tree', '--no-messages', `--merge-base=${p.merge}`, previous, `${p.merge}^1`]);
      return this.land(ctx, r, { ...p, ref, previous, tree, parents: [previous], token });
    }).catch((e) => this.gitFailed(e, 'DEV_ROLLBACK_FAILED'));
  }

  private async mergeTree(r: RepoRow, args: string[]): Promise<string> {
    try {
      return (await this.git.run({ cwd: this.repoDir(r), args: ['merge-tree', ...args] })).trim().split('\n')[0]!;
    } catch (e) {
      // Exit code 1: the merge has conflicts.
      if (e instanceof GitError && e.code === 1)
        throw new ConflictException({ code: 'DEV_RELEASE_CONFLICT', message: 'Thay đổi xung đột với nhánh chính hiện tại. Cần cập nhật nhánh làm việc rồi trình duyệt lại.' });
      throw e;
    }
  }
}
