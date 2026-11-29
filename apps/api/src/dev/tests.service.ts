import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  DEV_TEST_PROFILE_NODE,
  devTestProfileSchema,
  type DevErrorEntry,
  type DevTestError,
  type DevTestProfile,
  type DevTestProfileInput,
  type DevTestRun,
  type DevTestStatus,
  type DevTestStepResult,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { WorkerJobsService } from '../devices/worker-jobs.service';
import { DevService } from './dev.service';
import { jobTimeoutSec, runErrors, runStatus } from './test-rules';

const { devRepositories, devTestRuns, devWorkspaces, devices, users, workerJobs } = schema;
type RunRow = typeof devTestRuns.$inferSelect;
const ACTIVE: DevTestStatus[] = ['queued', 'running'];

/**
 * Test Center (spec Part 28, 29): runs a repository's set-up, build and test commands against a
 * snapshot of a workspace, on a Code Runner worker (job kind dev.test). MARIS never runs a
 * repository's code itself, and only people allowed to run code (infra.code) can start a run.
 * The run follows its worker job: its state is brought up to date whenever it is read.
 */
@Injectable()
export class TestsService {
  constructor(
    private readonly db: DbService,
    private readonly dev: DevService,
    private readonly jobs: WorkerJobsService,
    private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------------------- profile

  async profile(ctx: Ctx, repoId: string): Promise<{ profile: DevTestProfile | null; suggested: DevTestProfile }> {
    const [r] = await this.db.withContext(ctx, (tx) =>
      tx.select({ p: devRepositories.testProfile }).from(devRepositories).where(and(eq(devRepositories.tenantId, ctx.tenantId), eq(devRepositories.id, repoId))),
    );
    if (!r) throw new NotFoundException({ code: 'DEV_REPO_NOT_FOUND', message: 'Không có kho mã nguồn này' });
    return { profile: r.p ? devTestProfileSchema.parse(r.p) : null, suggested: DEV_TEST_PROFILE_NODE };
  }

  async setProfile(ctx: Ctx, repoId: string, input: DevTestProfileInput | null): Promise<DevTestProfile | null> {
    const profile = input ? devTestProfileSchema.parse(input) : null;
    return this.db.withContext(ctx, async (tx) => {
      const [r] = await tx
        .update(devRepositories)
        .set({ testProfile: profile })
        .where(and(eq(devRepositories.tenantId, ctx.tenantId), eq(devRepositories.id, repoId), sql`${devRepositories.removedAt} IS NULL`))
        .returning({ id: devRepositories.id });
      if (!r) throw new NotFoundException({ code: 'DEV_REPO_NOT_FOUND', message: 'Không có kho mã nguồn này' });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.test_profile_saved',
        targetType: 'dev_repository',
        targetId: repoId,
        metadata: profile ? { image: profile.image, steps: profile.steps.map((s) => s.name), services: profile.services } : { cleared: true },
        ip: ctx.ip,
      });
      return profile;
    });
  }

  // ---------------------------------------------------------------------------------- runs

  /** Takes a snapshot of the workspace and queues it for a Code Runner. */
  async start(ctx: Ctx, workspaceId: string, canRunCode: boolean, taskId: string | null = null): Promise<DevTestRun> {
    if (!canRunCode) throw new ForbiddenException({ code: 'PERMISSION_DENIED', message: 'Chạy kiểm thử là chạy mã của kho: cần quyền chạy mã (infra.code)' });
    const ws = await this.dev.workspace(ctx, workspaceId);
    if (ws.status !== 'open') throw new ConflictException({ code: 'DEV_WORKSPACE_CLOSED', message: 'Nhánh làm việc này đã bỏ' });
    const { profile } = await this.profile(ctx, ws.repoId);
    if (!profile) throw new ConflictException({ code: 'DEV_TEST_NO_PROFILE', message: 'Kho này chưa có cấu hình kiểm thử. Thiết lập ở trang kho.' });
    const snap = await this.dev.snapshot(ctx, workspaceId);
    const id = uuidv7();
    const row = await this.db.withContext(ctx, async (tx) => {
      await tx.insert(devTestRuns).values({
        id,
        tenantId: ctx.tenantId,
        workspaceId,
        taskId,
        headCommit: snap.head,
        treeSha: snap.tree,
        profile,
        status: 'queued',
        note: 'Chờ máy Code Runner nhận việc',
        createdBy: ctx.userId,
      });
      const job = await this.jobs.createIn(
        tx,
        ctx,
        { kind: 'dev.test', title: `Kiểm thử: ${ws.title}`.slice(0, 120), input: { runId: id, profile }, timeoutSec: jobTimeoutSec(profile), maxAttempts: 2 },
        { canRunCode: true, internal: true },
      );
      const [r] = await tx.update(devTestRuns).set({ workerJobId: job.id }).where(eq(devTestRuns.id, id)).returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.test_started',
        targetType: 'dev_workspace',
        targetId: workspaceId,
        metadata: { runId: id, tree: snap.tree, head: snap.head, steps: profile.steps.map((s) => s.name), ...(taskId ? { taskId } : {}) },
        ip: ctx.ip,
      });
      return r!;
    });
    return (await this.db.withContext(ctx, (tx) => this.out(tx, [row])))[0]!;
  }

  list(ctx: Ctx, workspaceId: string): Promise<DevTestRun[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(devTestRuns)
        .where(and(eq(devTestRuns.tenantId, ctx.tenantId), eq(devTestRuns.workspaceId, workspaceId)))
        .orderBy(desc(devTestRuns.createdAt))
        .limit(50);
      return this.out(tx, await Promise.all(rows.map((r) => this.sync(tx, r))));
    });
  }

  get(ctx: Ctx, id: string): Promise<DevTestRun> {
    return this.db.withContext(ctx, async (tx) => {
      const row = await this.sync(tx, await this.row(tx, ctx.tenantId, id));
      return (await this.out(tx, [row]))[0]!;
    });
  }

  async cancel(ctx: Ctx, id: string): Promise<DevTestRun> {
    const run = await this.db.withContext(ctx, (tx) => this.row(tx, ctx.tenantId, id));
    if (!ACTIVE.includes(run.status)) throw new ConflictException({ code: 'DEV_TEST_FINISHED', message: 'Lần chạy này đã kết thúc' });
    if (run.workerJobId) await this.jobs.cancel(ctx, run.workerJobId).catch(() => undefined);
    await this.db.withContext(ctx, async (tx) => {
      await tx
        .update(devTestRuns)
        .set({ status: 'cancelled', note: 'Đã dừng', finishedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(devTestRuns.id, id), inArray(devTestRuns.status, ACTIVE)));
      await this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'dev.test_cancelled', targetType: 'dev_workspace', targetId: run.workspaceId, metadata: { runId: id }, ip: ctx.ip });
    });
    return this.get(ctx, id);
  }

  /** Waits for a run to end (for the coding AI). Gives up when no worker starts it in time. */
  async wait(ctx: Ctx, id: string, signal: AbortSignal, opts: { startWithinMs: number; tick?: (run: DevTestRun) => Promise<void> }): Promise<DevTestRun> {
    const t0 = Date.now();
    for (;;) {
      const run = await this.get(ctx, id);
      if (!ACTIVE.includes(run.status)) return run;
      if (signal.aborted || (run.status === 'queued' && Date.now() - t0 > opts.startWithinMs)) {
        await this.cancel(ctx, id).catch(() => undefined);
        const after = await this.get(ctx, id);
        return signal.aborted ? after : { ...after, note: 'Không có máy Code Runner nào nhận việc kiểm thử' };
      }
      await opts.tick?.(run);
      await new Promise((ok) => setTimeout(ok, 1000));
    }
  }

  /** Error Center: for each open workspace, its last finished run when that run did not pass. */
  errorCenter(ctx: Ctx): Promise<DevErrorEntry[]> {
    return this.db.withContext(ctx, async (tx) => {
      const latest = await tx
        .selectDistinctOn([devTestRuns.workspaceId], {
          run: devTestRuns,
          title: devWorkspaces.title,
          branch: devWorkspaces.branch,
          repoId: devRepositories.id,
          repoName: devRepositories.name,
        })
        .from(devTestRuns)
        .innerJoin(devWorkspaces, eq(devWorkspaces.id, devTestRuns.workspaceId))
        .innerJoin(devRepositories, eq(devRepositories.id, devWorkspaces.repoId))
        .where(
          and(
            eq(devTestRuns.tenantId, ctx.tenantId),
            eq(devWorkspaces.status, 'open'),
            inArray(devTestRuns.status, ['passed', 'failed', 'error']),
          ),
        )
        .orderBy(devTestRuns.workspaceId, desc(devTestRuns.createdAt));
      const bad = latest.filter((l) => l.run.status !== 'passed').sort((a, b) => b.run.createdAt.getTime() - a.run.createdAt.getTime());
      const runs = await this.out(tx, bad.map((b) => b.run));
      return bad.map((b, i) => ({ run: runs[i]!, workspaceTitle: b.title, branch: b.branch, repoId: b.repoId, repoName: b.repoName }));
    });
  }

  // ------------------------------------------------------------------------------- worker

  /** The snapshot of the run a device is working on now (device key, no session). */
  async agentArchive(deviceKey: string | undefined, jobId: string): Promise<Readable> {
    const { job } = await this.jobs.runningJob(deviceKey, jobId);
    if (job.kind !== 'dev.test') throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không có' });
    const ctx: Ctx = { tenantId: job.tenantId, userId: job.createdBy, ip: null };
    const runId = (job.input as { runId?: string }).runId;
    if (!runId) throw new BadRequestException({ code: 'JOB_INPUT_INVALID', message: 'Thiếu lần chạy' });
    const found = await this.db.withContext(ctx, async (tx) => {
      const [r] = await tx
        .select({ tree: devTestRuns.treeSha, repoId: devWorkspaces.repoId, jobId: devTestRuns.workerJobId })
        .from(devTestRuns)
        .innerJoin(devWorkspaces, eq(devWorkspaces.id, devTestRuns.workspaceId))
        .where(and(eq(devTestRuns.id, runId), eq(devTestRuns.tenantId, job.tenantId)));
      return r;
    });
    if (!found || found.jobId !== jobId) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không có' });
    return this.dev.archive(ctx, found.repoId, found.tree);
  }

  /** The newest run on exactly this snapshot, brought up to date (for the release checks). */
  async latestOnTree(tx: Tx, tenantId: string, workspaceId: string, tree: string): Promise<{ id: string; status: DevTestStatus; errorCount: number } | null> {
    const [r] = await tx
      .select()
      .from(devTestRuns)
      .where(and(eq(devTestRuns.tenantId, tenantId), eq(devTestRuns.workspaceId, workspaceId), eq(devTestRuns.treeSha, tree)))
      .orderBy(desc(devTestRuns.createdAt))
      .limit(1);
    if (!r) return null;
    const s = await this.sync(tx, r);
    return { id: s.id, status: s.status, errorCount: s.errorCount };
  }

  // ------------------------------------------------------------------------------- helpers

  private async row(tx: Tx, tenantId: string, id: string): Promise<RunRow> {
    const [r] = await tx.select().from(devTestRuns).where(and(eq(devTestRuns.tenantId, tenantId), eq(devTestRuns.id, id)));
    if (!r) throw new NotFoundException({ code: 'DEV_TEST_NOT_FOUND', message: 'Không có lần chạy kiểm thử này' });
    return r;
  }

  /** Brings an active run up to date with its worker job. */
  private async sync(tx: Tx, run: RunRow): Promise<RunRow> {
    if (!ACTIVE.includes(run.status) || !run.workerJobId) return run;
    const [job] = await tx.select().from(workerJobs).where(eq(workerJobs.id, run.workerJobId));
    if (!job) return run;
    let patch: Partial<RunRow> | null = null;
    if (job.status === 'queued' && run.status !== 'queued') patch = { status: 'queued', note: 'Chờ máy Code Runner nhận việc (chạy lại)' };
    else if (job.status === 'running') {
      const note = job.progressNote ?? 'Đang chạy';
      if (run.status !== 'running' || run.note !== note) patch = { status: 'running', note };
    } else if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      const steps = readSteps(job.result);
      const status: DevTestStatus =
        job.status === 'cancelled' ? 'cancelled' : job.status === 'failed' ? (steps.length ? runStatus(steps) : 'error') : runStatus(steps);
      const errors: DevTestError[] = status === 'failed' || status === 'error' ? runErrors(steps) : [];
      patch = {
        status: job.status === 'failed' && status === 'passed' ? 'error' : status,
        steps,
        errors,
        errorCount: errors.length,
        note: job.status === 'failed' ? (job.errorMessage ?? job.errorCode ?? 'Máy chạy báo lỗi') : null,
        durationMs: steps.reduce((n, s) => n + s.durationMs, 0),
        finishedAt: job.finishedAt ?? new Date(),
      };
    }
    if (!patch) return run;
    const [r] = await tx
      .update(devTestRuns)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(devTestRuns.id, run.id), inArray(devTestRuns.status, ACTIVE)))
      .returning();
    if (r && !ACTIVE.includes(r.status))
      await this.audit.append(tx, {
        tenantId: r.tenantId,
        actorUserId: null,
        action: 'dev.test_finished',
        targetType: 'dev_workspace',
        targetId: r.workspaceId,
        metadata: { runId: r.id, status: r.status, errors: r.errorCount, durationMs: r.durationMs },
      });
    return r ?? run;
  }

  private async out(tx: Tx, rows: RunRow[]): Promise<DevTestRun[]> {
    if (!rows.length) return [];
    const jobIds = rows.map((r) => r.workerJobId).filter((x): x is string => !!x);
    const jobRows = jobIds.length
      ? await tx.select({ id: workerJobs.id, device: devices.name }).from(workerJobs).leftJoin(devices, eq(devices.id, workerJobs.deviceId)).where(inArray(workerJobs.id, jobIds))
      : [];
    const people = await tx.select({ id: users.id, n: users.displayName }).from(users).where(inArray(users.id, [...new Set(rows.map((r) => r.createdBy))]));
    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      taskId: r.taskId,
      headCommit: r.headCommit,
      treeSha: r.treeSha,
      profile: r.profile as DevTestProfile,
      status: r.status,
      steps: r.steps as DevTestStepResult[],
      errors: r.errors as DevTestError[],
      errorCount: r.errorCount,
      note: r.note,
      workerJobId: r.workerJobId,
      device: jobRows.find((j) => j.id === r.workerJobId)?.device ?? null,
      durationMs: r.durationMs,
      createdBy: people.find((p) => p.id === r.createdBy)?.n ?? '',
      createdAt: r.createdAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
    }));
  }
}

/** The steps a worker reported, keeping only well-formed entries. */
export function readSteps(result: unknown): DevTestStepResult[] {
  const steps = (result as { steps?: unknown })?.steps;
  if (!Array.isArray(steps)) return [];
  return steps
    .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
    .slice(0, 20)
    .map((s) => ({
      name: String(s.name ?? '').slice(0, 60),
      phase: s.phase === 'services' || s.phase === 'setup' ? s.phase : 'step',
      exitCode: typeof s.exitCode === 'number' ? s.exitCode : null,
      timedOut: s.timedOut === true,
      skipped: s.skipped === true,
      durationMs: typeof s.durationMs === 'number' ? Math.max(0, Math.round(s.durationMs)) : 0,
      output: String(s.output ?? '').slice(-64 * 1024),
      truncated: s.truncated === true,
    }));
}
