import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import type Redis from 'ioredis';
import { and, asc, desc, eq, lt, ne, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  DEV_TASK_LIMITS,
  devTaskCreateSchema,
  type DevAiOption,
  type DevTask,
  type DevTaskCreateInput,
  type DevTaskDetail,
  type DevTaskStep,
} from '@maris/contracts';
import type { ChatTurn } from '../ai/adapters';
import { AiProvidersService } from '../ai/ai-providers.service';
import { AiRouterService, type Candidate, type ProviderRow, type RouteResult } from '../ai/ai-router.service';
import type { Ctx } from '../ai/chat.service';
import { ControlService, estopKey } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { applyRegistry, ModelsService } from '../ai/models.service';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { RedisService } from '../redis/redis.module';
import { SecretVaultService } from '../secrets/secret-vault.service';
import {
  applyEdit,
  coderMessages,
  coderSystemPrompt,
  compact,
  cut,
  DIFF_CHARS,
  numbered,
  parseAction,
  parseReview,
  PROJECT_DOCS,
  reviewerMessages,
  SHOWN_CHARS,
  stepLine,
  taskPrompt,
  type CodingAction,
  type LoggedStep,
  type PromptDoc,
} from './coding-rules';
import { TestsService } from './tests.service';
import { testSummary } from './test-rules';
import { DevService } from './dev.service';

const { aiProviderCalls, devTasks, devTaskSteps } = schema;
type TaskRow = typeof devTasks.$inferSelect;
type StepRow = typeof devTaskSteps.$inferSelect;
type Status = schema.DevTaskStatus;

export const CODING_QUEUE = 'maris-dev-tasks';
export const codingAbortKey = (id: string) => `dev:task:abort:${id}`;
/** A running task whose log has not moved for this long is taken as lost (the API restarted). */
const STALE_MS = 15 * 60_000;
/** Replies in a row that are not a valid action before the task stops. */
const MAX_INVALID = 3;

interface CodingJob {
  tenantId: string;
  taskId: string;
  userId: string;
}

class StopRun extends Error {
  constructor(
    readonly status: Status,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Universal Coding Engine (spec Part 29, 31): an AI codes in one workspace through a small set of
 * file actions, all of which go through DevService (path checks, the workspace's own branch). It
 * never commits, pushes or runs commands; people review the diff and commit. In "dual" mode a
 * second AI checks the change and may send it back. Every reply and result is logged, and the
 * conversation is rebuilt from that log on every turn, so a failover or a later task with another
 * AI carries on with the same context. One task at a time per workspace (a unique index).
 */
@Injectable()
export class CodingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Coding');
  private queue?: Queue;
  private worker?: Worker;
  private connections: Redis[] = [];

  constructor(
    private readonly db: DbService,
    private readonly redis: RedisService,
    private readonly dev: DevService,
    private readonly tests: TestsService,
    private readonly providers: AiProvidersService,
    private readonly models: ModelsService,
    private readonly router: AiRouterService,
    private readonly vault: SecretVaultService,
    private readonly control: ControlService,
    private readonly governor: CostGovernorService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (!this.config.AI_TASK_WORKER_ENABLED) return;
    const connection = this.redis.duplicate();
    this.connections.push(connection);
    this.worker = new Worker<CodingJob>(CODING_QUEUE, (job: Job<CodingJob>) => this.run(job.data), { connection, concurrency: 2 });
    this.worker.on('failed', (job, err) => this.logger.error(`coding task ${job?.data.taskId} failed: ${err.message}`));
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
    for (const c of this.connections) await c.quit().catch(() => undefined);
  }

  // ------------------------------------------------------------------------------- reading

  /** The AIs a person can pick: enabled providers and their enabled models. */
  aiOptions(ctx: Ctx): Promise<DevAiOption[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
      const registry = await this.models.rows(tx, ctx.tenantId);
      return rows.map((p) => ({
        providerId: p.id,
        name: p.name,
        kind: p.kind,
        defaultModel: p.defaultModel,
        models: registry.filter((m) => m.providerId === p.id && m.enabled).map((m) => m.model),
      }));
    });
  }

  async list(ctx: Ctx, workspaceId: string): Promise<DevTask[]> {
    return this.db.withContext(ctx, async (tx) => {
      const rows = await tx
        .select()
        .from(devTasks)
        .where(and(eq(devTasks.tenantId, ctx.tenantId), eq(devTasks.workspaceId, workspaceId)))
        .orderBy(desc(devTasks.createdAt))
        .limit(100);
      return this.out(tx, ctx.tenantId, rows);
    });
  }

  async get(ctx: Ctx, id: string): Promise<DevTaskDetail> {
    return this.db.withContext(ctx, async (tx) => {
      const row = await this.row(tx, ctx.tenantId, id);
      const steps = await tx.select().from(devTaskSteps).where(eq(devTaskSteps.taskId, id)).orderBy(asc(devTaskSteps.seq));
      const [task] = await this.out(tx, ctx.tenantId, [row]);
      return { ...task!, steps: steps.map(stepOut) };
    });
  }

  // ------------------------------------------------------------------------------- changing

  /** canRunCode: the creator may run code (infra.code); then the AI may run the repository's tests. */
  async create(ctx: Ctx, workspaceId: string, input: DevTaskCreateInput, canRunCode = false): Promise<DevTask> {
    const body = devTaskCreateSchema.parse(input);
    // The workspace must be open; this also checks it belongs to the tenant.
    const ws = await this.dev.workspace(ctx, workspaceId);
    if (ws.status !== 'open') throw new ConflictException({ code: 'DEV_WORKSPACE_CLOSED', message: 'Nhánh làm việc này đã bỏ' });
    const canTest = canRunCode && (await this.tests.profile(ctx, ws.repoId)).profile != null;
    const row = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const pick = async (a: { providerId: string; model?: string | undefined }) => {
        const p = await this.providers.get(tx, ctx.tenantId, a.providerId);
        if (!p.enabled) throw new BadRequestException({ code: 'AI_PROVIDER_DISABLED', message: `${p.name} đang tắt` });
        return { providerId: p.id, model: a.model ?? p.defaultModel };
      };
      const coder = await pick(body.coder);
      const reviewer = body.mode === 'dual' && body.reviewer ? await pick(body.reviewer) : null;
      if (reviewer && reviewer.providerId === coder.providerId && reviewer.model === coder.model)
        throw new BadRequestException({ code: 'DEV_REVIEWER_SAME', message: 'AI kiểm tra phải khác AI lập trình (khác nhà cung cấp hoặc model)' });
      if (body.continueFrom) {
        const prev = await this.row(tx, ctx.tenantId, body.continueFrom);
        if (prev.workspaceId !== workspaceId)
          throw new BadRequestException({ code: 'DEV_TASK_OTHER_WORKSPACE', message: 'Chỉ làm tiếp được việc của cùng nhánh làm việc' });
      }
      // A task left "running" by an API that stopped would hold the workspace forever.
      await tx
        .update(devTasks)
        .set({ status: 'failed', errorCode: 'DEV_TASK_LOST', stage: 'Bị gián đoạn (máy chủ đã khởi động lại)', finishedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(devTasks.workspaceId, workspaceId), eq(devTasks.status, 'running'), lt(devTasks.updatedAt, new Date(Date.now() - STALE_MS))));
      const [r] = await tx
        .insert(devTasks)
        .values({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          workspaceId,
          instruction: body.instruction,
          mode: body.mode,
          coder,
          reviewer,
          failover: body.failover,
          canTest,
          continueFrom: body.continueFrom ?? null,
          status: 'queued',
          stage: 'Đang chờ',
          maxSteps: body.maxSteps,
          maxCostUsd: String(body.maxCostUsd),
          createdBy: ctx.userId,
        })
        .returning()
        .catch((e: unknown) => {
          const err = e as { code?: string; cause?: { code?: string } };
          if ((err.code ?? err.cause?.code) === '23505')
            throw new ConflictException({ code: 'DEV_TASK_RUNNING', message: 'Đã có AI đang làm việc trong nhánh này. Mỗi nhánh chỉ một AI làm một lúc; tạo nhánh khác để làm song song.' });
          throw e;
        });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'dev.task_created',
        targetType: 'dev_task',
        targetId: r!.id,
        metadata: { workspaceId, mode: body.mode, coder, reviewer, maxSteps: body.maxSteps, maxCostUsd: body.maxCostUsd, continueFrom: body.continueFrom ?? null, canTest },
        ip: ctx.ip,
      });
      return r!;
    });
    await this.enqueue({ tenantId: ctx.tenantId, taskId: row.id, userId: ctx.userId });
    return (await this.db.withContext(ctx, (tx) => this.out(tx, ctx.tenantId, [row])))[0]!;
  }

  async cancel(ctx: Ctx, id: string, canManage: boolean): Promise<DevTask> {
    const row = await this.db.withContext(ctx, async (tx) => {
      const cur = await this.row(tx, ctx.tenantId, id);
      if (cur.createdBy !== ctx.userId && !canManage)
        throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Chỉ người giao việc hoặc người quản lý Studio mới dừng được' });
      if (cur.status !== 'queued' && cur.status !== 'running')
        throw new ConflictException({ code: 'DEV_TASK_FINISHED', message: 'Việc này đã kết thúc' });
      const [r] = await tx
        .update(devTasks)
        .set({ status: 'cancelled', stage: 'Đã dừng', errorCode: 'CANCELLED', finishedAt: new Date(), updatedAt: new Date() })
        .where(eq(devTasks.id, id))
        .returning();
      await this.audit.append(tx, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'dev.task_cancelled', targetType: 'dev_task', targetId: id, metadata: {}, ip: ctx.ip });
      return r!;
    });
    await this.redis.client.set(codingAbortKey(id), '1', 'EX', 3600);
    return (await this.db.withContext(ctx, (tx) => this.out(tx, ctx.tenantId, [row])))[0]!;
  }

  // ------------------------------------------------------------------------------- running

  /** Worker entry point. Claims the task (queued → running) so a duplicate job does nothing. */
  async run(job: CodingJob): Promise<void> {
    const ctx: Ctx = { tenantId: job.tenantId, userId: job.userId, ip: null };
    const task = await this.db.withContext(ctx, async (tx) => {
      const [r] = await tx
        .update(devTasks)
        .set({ status: 'running', stage: 'AI đang đọc tài liệu dự án', startedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(devTasks.id, job.taskId), eq(devTasks.tenantId, job.tenantId), eq(devTasks.status, 'queued')))
        .returning();
      return r ?? null;
    });
    if (!task) return;

    const abort = new AbortController();
    const unwatch = this.control.watch([codingAbortKey(task.id), estopKey(job.tenantId)], abort);
    const run = new Run(this, ctx, task, abort);
    try {
      await run.go();
      await this.finish(ctx, task.id, 'completed', { stage: 'Xong. Xem tab Thay đổi rồi commit.' });
    } catch (err) {
      const stop = asStop(err);
      if (!(err instanceof StopRun) && !(err instanceof HttpException)) this.logger.error(`coding task ${task.id}: ${(err as Error).message}`);
      await this.finish(ctx, task.id, stop.status, { errorCode: stop.code, stage: cut(stop.message, 290) });
    } finally {
      unwatch();
    }
  }

  // Parts used by Run --------------------------------------------------------------------

  /** The candidates for one turn: the chosen AI, then (with failover) the other enabled AIs. */
  candidates(ctx: Ctx, ai: { providerId: string; model: string }, failover: boolean): Promise<Candidate[]> {
    return this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
      const registry = await this.models.rows(tx, ctx.tenantId);
      const first = rows.find((p) => p.id === ai.providerId);
      const list: Candidate[] = first ? [{ provider: first, model: ai.model, pinned: true }] : [];
      if (failover) for (const p of rows) if (p.id !== ai.providerId) list.push({ provider: p, model: p.defaultModel });
      // Throws when the tenant's monthly budget is used up; drops providers over their own budget.
      return this.governor.filter(tx, ctx.tenantId, applyRegistry(list, registry, undefined));
    });
  }

  async call(ctx: Ctx, taskId: string, candidates: Candidate[], messages: ChatTurn[], signal: AbortSignal): Promise<RouteResult> {
    const result = await this.router.route({
      candidates,
      messages,
      signal,
      emit: () => undefined,
      resolveKey: (p: ProviderRow) =>
        p.secretRef ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!)) : Promise.resolve(null),
    });
    await this.db.withContext(ctx, async (tx) => {
      if (result.calls.length)
        await tx.insert(aiProviderCalls).values(
          result.calls.map((c) => ({
            id: uuidv7(),
            tenantId: ctx.tenantId,
            devTaskId: taskId,
            providerId: c.providerId,
            model: c.model,
            outcome: c.outcome,
            errorCode: c.errorCode,
            inputTokens: c.inputTokens,
            outputTokens: c.outputTokens,
            costUsd: c.costUsd == null ? null : String(c.costUsd),
            latencyMs: c.latencyMs,
          })),
        );
      await this.governor.afterSpend(tx, ctx.tenantId);
    });
    return result;
  }

  /** Appends a step and moves the task's counters; refuses when the task is no longer running. */
  async log(ctx: Ctx, taskId: string, step: Omit<typeof devTaskSteps.$inferInsert, 'id' | 'tenantId' | 'taskId' | 'seq'>, patch: Partial<TaskRow> = {}): Promise<StepRow> {
    return this.db.withContext(ctx, async (tx) => {
      const [cur] = await tx.select().from(devTasks).where(eq(devTasks.id, taskId)).for('update');
      if (cur!.status !== 'running') throw new StopRun(cur!.status, cur!.errorCode ?? 'CANCELLED', 'Đã dừng');
      const [{ n }] = (await tx.select({ n: sql<number>`coalesce(max(${devTaskSteps.seq}), 0)::int` }).from(devTaskSteps).where(eq(devTaskSteps.taskId, taskId))) as [{ n: number }];
      const [row] = await tx
        .insert(devTaskSteps)
        .values({
          ...step,
          id: uuidv7(),
          tenantId: ctx.tenantId,
          taskId,
          seq: n + 1,
          thought: step.thought == null ? null : cut(step.thought, 3900),
          raw: step.raw == null ? null : cut(step.raw, 39_000),
          observation: step.observation == null ? null : cut(step.observation, 39_000),
        })
        .returning();
      await tx
        .update(devTasks)
        .set({
          ...patch,
          stepsTaken: sql`${devTasks.stepsTaken} + 1`,
          costUsd: sql`${devTasks.costUsd} + ${String(step.costUsd ?? 0)}::numeric`,
          updatedAt: new Date(),
        })
        .where(eq(devTasks.id, taskId));
      return row!;
    });
  }

  stage(ctx: Ctx, id: string, text: string): Promise<unknown> {
    return this.db.withContext(ctx, (tx) =>
      tx.update(devTasks).set({ stage: text, updatedAt: new Date() }).where(and(eq(devTasks.id, id), eq(devTasks.status, 'running'))),
    );
  }

  /** What a new task needs to know: earlier tasks of the workspace and the task it carries on. */
  async history(ctx: Ctx, task: TaskRow): Promise<{ earlier: TaskRow[]; carried: StepRow[] | null; names: Map<string, string> }> {
    return this.db.withContext(ctx, async (tx) => {
      const earlier = await tx
        .select()
        .from(devTasks)
        .where(and(eq(devTasks.workspaceId, task.workspaceId), ne(devTasks.id, task.id), lt(devTasks.createdAt, task.createdAt)))
        .orderBy(desc(devTasks.createdAt))
        .limit(5);
      const carried = task.continueFrom
        ? await tx.select().from(devTaskSteps).where(eq(devTaskSteps.taskId, task.continueFrom)).orderBy(asc(devTaskSteps.seq))
        : null;
      const names = new Map((await this.providers.rows(tx, ctx.tenantId)).map((p) => [p.id, p.name]));
      return { earlier: earlier.reverse(), carried, names };
    });
  }

  steps(ctx: Ctx, taskId: string): Promise<StepRow[]> {
    return this.db.withContext(ctx, (tx) => tx.select().from(devTaskSteps).where(eq(devTaskSteps.taskId, taskId)).orderBy(asc(devTaskSteps.seq)));
  }

  setResult(ctx: Ctx, id: string, patch: Partial<TaskRow>): Promise<unknown> {
    return this.db.withContext(ctx, (tx) => tx.update(devTasks).set({ ...patch, updatedAt: new Date() }).where(eq(devTasks.id, id)));
  }

  get devService(): DevService {
    return this.dev;
  }

  get testsService(): TestsService {
    return this.tests;
  }

  // ------------------------------------------------------------------------------- helpers

  private async finish(ctx: Ctx, id: string, status: Status, extra: Partial<TaskRow>): Promise<void> {
    await this.db.withContext(ctx, async (tx) => {
      const [cur] = await tx.select().from(devTasks).where(eq(devTasks.id, id)).for('update');
      if (cur!.status === 'running') {
        const est = await this.control.state(tx, ctx.tenantId);
        const stopped = status !== 'completed' && est.emergencyStop;
        await tx
          .update(devTasks)
          .set({
            ...extra,
            ...(stopped ? { errorCode: 'EMERGENCY_STOP', stage: 'Đã Dừng khẩn cấp' } : {}),
            status: stopped ? 'cancelled' : status,
            finishedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(devTasks.id, id));
      }
      const [after] = await tx.select().from(devTasks).where(eq(devTasks.id, id));
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: null,
        action: 'dev.task_finished',
        targetType: 'dev_task',
        targetId: id,
        metadata: { status: after!.status, errorCode: after!.errorCode, steps: after!.stepsTaken, costUsd: Number(after!.costUsd), review: after!.review?.verdict ?? null },
      });
    });
  }

  private async enqueue(job: CodingJob): Promise<void> {
    if (!this.queue) {
      const connection = this.redis.duplicate();
      this.connections.push(connection);
      this.queue = new Queue(CODING_QUEUE, { connection });
    }
    await this.queue.add('run', job, { removeOnComplete: 1000, removeOnFail: 1000 });
  }

  private async row(tx: Tx, tenantId: string, id: string): Promise<TaskRow> {
    const [r] = await tx.select().from(devTasks).where(and(eq(devTasks.id, id), eq(devTasks.tenantId, tenantId)));
    if (!r) throw new NotFoundException({ code: 'DEV_TASK_NOT_FOUND', message: 'Không có việc này' });
    return r;
  }

  private async out(tx: Tx, tenantId: string, rows: TaskRow[]): Promise<DevTask[]> {
    if (!rows.length) return [];
    const names = new Map((await this.providers.rows(tx, tenantId)).map((p) => [p.id, p.name]));
    const ai = (a: { providerId: string; model: string } | null) => (a ? { ...a, name: names.get(a.providerId) ?? null } : null);
    return rows.map((r) => ({
      id: r.id,
      workspaceId: r.workspaceId,
      instruction: r.instruction,
      mode: r.mode,
      coder: ai(r.coder)!,
      reviewer: ai(r.reviewer),
      failover: r.failover,
      canTest: r.canTest,
      continueFrom: r.continueFrom,
      status: r.status,
      stage: r.stage,
      summary: r.summary,
      review: r.review,
      rounds: r.rounds,
      stepsTaken: r.stepsTaken,
      maxSteps: r.maxSteps,
      maxCostUsd: Number(r.maxCostUsd),
      costUsd: Number(r.costUsd),
      errorCode: r.errorCode,
      createdBy: r.createdBy,
      createdAt: r.createdAt.toISOString(),
      startedAt: r.startedAt?.toISOString() ?? null,
      finishedAt: r.finishedAt?.toISOString() ?? null,
    }));
  }
}

function asStop(err: unknown): StopRun {
  if (err instanceof StopRun) return err;
  const res = (err as { response?: { code?: string; message?: string } }).response;
  if (res?.code === 'EMERGENCY_STOP') return new StopRun('cancelled', 'EMERGENCY_STOP', res.message ?? 'Đã Dừng khẩn cấp');
  return new StopRun('failed', res?.code ?? 'DEV_TASK_FAILED', res?.message ?? (err as Error).message);
}

function stepOut(s: StepRow): DevTaskStep {
  return {
    seq: s.seq,
    role: s.role,
    providerId: s.providerId,
    model: s.model,
    action: s.action,
    path: s.path,
    thought: s.thought,
    observation: s.observation,
    ok: s.ok,
    costUsd: s.costUsd == null ? null : Number(s.costUsd),
    createdAt: s.createdAt.toISOString(),
  };
}

/** Errors from DevService that end the task rather than being shown to the AI. */
/** How long the AI waits for a Code Runner to pick up its test run. */
const TEST_START_MS = 2 * 60_000;

const FATAL = new Set(['DEV_WORKSPACE_CLOSED', 'DEV_WORKSPACE_NOT_FOUND', 'DEV_REPO_NOT_FOUND', 'EMERGENCY_STOP']);

/** One run of one task. */
class Run {
  private spent: number;
  private steps: StepRow[] = [];
  /** Hash of each file as the coder last read or wrote it in this run. */
  private seen = new Map<string, string>();
  private docs: PromptDoc[] = [];
  private system = '';
  private brief = '';

  constructor(
    private readonly s: CodingService,
    private readonly ctx: Ctx,
    private readonly task: TaskRow,
    private readonly abort: AbortController,
  ) {
    this.spent = Number(task.costUsd);
  }

  private get dev(): DevService {
    return this.s.devService;
  }

  async go(): Promise<void> {
    const ws = await this.dev.workspace(this.ctx, this.task.workspaceId);
    for (const name of PROJECT_DOCS) {
      const f = await this.dev.readFile(this.ctx, ws.id, name).catch(() => null);
      if (f?.content) this.docs.push({ path: name, content: f.content });
    }
    const changed = (await this.dev.diff(this.ctx, ws.id)).files.map((f) => f.path);
    const { earlier, carried, names } = await this.s.history(this.ctx, this.task);
    const aiName = (a: { providerId: string; model: string }) => `${names.get(a.providerId) ?? 'AI đã xóa'} ${a.model}`;
    this.system = coderSystemPrompt({ branch: ws.branch, baseBranch: ws.baseBranch, maxSteps: this.task.maxSteps, docs: this.docs, canTest: this.task.canTest });
    this.brief = taskPrompt({
      instruction: this.task.instruction,
      changed,
      earlier: earlier.map((t) => ({ instruction: t.instruction, status: t.status, summary: t.summary, ai: aiName(t.coder) })),
      carriedOn: carried ? carried.map(stepLine) : null,
    });

    let round = 1;
    for (;;) {
      const summary = await this.code();
      await this.s.setResult(this.ctx, this.task.id, { summary, rounds: round });
      if (this.task.mode !== 'dual' || !this.task.reviewer) return;
      const review = await this.review(summary);
      await this.s.setResult(this.ctx, this.task.id, { review });
      if (review.verdict === 'approve' || round > DEV_TASK_LIMITS.reviewRounds) return;
      round++;
      await this.s.stage(this.ctx, this.task.id, `AI kiểm tra yêu cầu sửa thêm (lượt ${round})`);
    }
  }

  private checkpoint(): void {
    if (this.abort.signal.aborted) throw new StopRun('cancelled', 'CANCELLED', 'Đã dừng');
    if (this.spent >= Number(this.task.maxCostUsd))
      throw new StopRun('failed', 'DEV_TASK_BUDGET', `Đã chạm giới hạn chi phí ${Number(this.task.maxCostUsd)} USD. Thay đổi đã làm vẫn còn trong nhánh.`);
  }

  private coderUsed(): number {
    return this.steps.filter((x) => x.role === 'coder').length;
  }

  /** The coder works until it finishes; returns its summary. */
  private async code(): Promise<string> {
    let invalid = 0;
    for (;;) {
      this.checkpoint();
      const used = this.coderUsed();
      if (used >= this.task.maxSteps)
        throw new StopRun('failed', 'DEV_TASK_STEP_LIMIT', `Đã dùng hết ${this.task.maxSteps} lượt mà AI chưa xong. Thay đổi đã làm vẫn còn trong nhánh; có thể giao làm tiếp.`);
      await this.s.stage(this.ctx, this.task.id, `AI lập trình đang làm (lượt ${used + 1}/${this.task.maxSteps})`);
      const cands = await this.s.candidates(this.ctx, this.task.coder, this.task.failover);
      if (!cands.length) throw new StopRun('failed', 'DEV_AI_UNAVAILABLE', 'AI lập trình đang tắt, đã bị xóa hoặc đã hết ngân sách');
      const messages = coderMessages(this.system, this.brief, this.steps.map(logged), this.task.maxSteps - used);
      const r = await this.s.call(this.ctx, this.task.id, cands, messages, this.abort.signal);
      this.spent += r.costUsd ?? 0;
      if (r.status !== 'complete') {
        if (r.status === 'cancelled') throw new StopRun('cancelled', 'CANCELLED', 'Đã dừng');
        await this.push({ role: 'coder', providerId: r.provider?.id ?? null, model: r.model, action: 'error', ok: false, observation: r.errorMessage, costUsd: num(r.costUsd) });
        throw new StopRun('failed', r.errorCode ?? 'DEV_AI_FAILED', r.errorMessage ?? 'AI lập trình lỗi');
      }
      const parsed = parseAction(r.content);
      if (!parsed.ok) {
        invalid++;
        await this.push({
          role: 'coder',
          providerId: r.provider?.id ?? null,
          model: r.model,
          action: 'invalid',
          ok: false,
          raw: cut(r.content, 4000),
          observation: `Lỗi: ${parsed.error}. Trả lời lại đúng MỘT đối tượng JSON theo các dạng đã cho.`,
          costUsd: num(r.costUsd),
        });
        if (invalid >= MAX_INVALID) throw new StopRun('failed', 'DEV_TASK_BAD_REPLY', `AI trả lời sai định dạng ${MAX_INVALID} lần liền`);
        continue;
      }
      invalid = 0;
      const a = parsed.value;
      const res = a.action === 'finish' ? { ok: true, text: 'Đã ghi nhận.' } : await this.act(a);
      await this.push({
        role: 'coder',
        providerId: r.provider?.id ?? null,
        model: r.model,
        action: a.action,
        path: 'path' in a ? a.path : a.action === 'search' ? a.query : null,
        thought: a.thought ?? null,
        raw: compact(a),
        observation: res.text,
        ok: res.ok,
        costUsd: num(r.costUsd),
      });
      if (a.action === 'finish') return a.summary;
    }
  }

  /** Carries out one action through DevService; errors the AI can fix become its observation. */
  private async act(a: Exclude<CodingAction, { action: 'finish' }>): Promise<{ ok: boolean; text: string }> {
    const id = this.task.workspaceId;
    const by = { taskId: this.task.id };
    try {
      switch (a.action) {
        case 'tree': {
          const t = await this.dev.tree(this.ctx, id, a.path);
          const lines = t.entries.map((e) => (e.kind === 'dir' ? `${e.path}/` : `${e.path} (${e.size} byte)`));
          return { ok: true, text: `${t.path || '(gốc)'}:\n${lines.join('\n') || '(trống)'}${t.truncated ? '\n…(còn nữa)' : ''}` };
        }
        case 'read': {
          const f = await this.dev.readFile(this.ctx, id, a.path);
          if (f.tooLarge) return { ok: false, text: `File ${f.path} quá lớn (${f.size} byte) để đọc.` };
          if (f.binary || f.content == null) return { ok: false, text: `File ${f.path} là file nhị phân, không đọc được.` };
          this.seen.set(f.path, f.hash);
          const n = numbered(f.content, a.from ?? 1);
          const more = n.shownTo < n.total ? `\n…(còn từ dòng ${n.shownTo + 1} tới ${n.total}; đọc tiếp với "from": ${n.shownTo + 1})` : '';
          return { ok: true, text: `${f.path} (${n.total} dòng; số ở đầu dòng không thuộc nội dung file):\n${n.text}${more}` };
        }
        case 'search': {
          const r = await this.dev.search(this.ctx, id, a.query);
          const lines = r.hits.map((h) => `${h.path}:${h.line}: ${cut(h.text, 300, '…')}`);
          return { ok: true, text: cut(lines.join('\n') || 'Không tìm thấy.', SHOWN_CHARS) + (r.truncated ? '\n…(còn nữa)' : '') };
        }
        case 'write': {
          const cur = await this.dev.readFile(this.ctx, id, a.path).catch((e) => (isCode(e, 'DEV_PATH_NOT_FOUND') ? null : Promise.reject(e)));
          let baseHash: string | null = null;
          if (cur) {
            const seen = this.seen.get(cur.path);
            if (!seen) return { ok: false, text: `File ${cur.path} đã có. Đọc file trước khi ghi đè, hoặc dùng edit.` };
            if (seen !== cur.hash) return { ok: false, text: `File ${cur.path} đã đổi từ lúc bạn đọc. Đọc lại rồi làm tiếp.` };
            baseHash = cur.hash;
          }
          const f = await this.dev.writeFile(this.ctx, id, { path: a.path, content: a.content, baseHash }, by);
          this.seen.set(f.path, f.hash);
          return { ok: true, text: `Đã ${cur ? 'ghi đè' : 'tạo'} ${f.path} (${f.size} byte).` };
        }
        case 'edit': {
          const cur = await this.dev.readFile(this.ctx, id, a.path);
          if (cur.content == null) return { ok: false, text: `Không sửa được ${cur.path} (file nhị phân hoặc quá lớn).` };
          const e = applyEdit(cur.content, a.old, a.new);
          if (!e.ok) return { ok: false, text: e.error };
          const f = await this.dev.writeFile(this.ctx, id, { path: a.path, content: e.content, baseHash: cur.hash }, by);
          this.seen.set(f.path, f.hash);
          return { ok: true, text: `Đã sửa ${f.path}.` };
        }
        case 'delete': {
          await this.dev.deleteFile(this.ctx, id, a.path, by);
          this.seen.delete(a.path);
          return { ok: true, text: `Đã xóa ${a.path}.` };
        }
        case 'test':
          return await this.test();
      }
    } catch (e) {
      const res = (e as { response?: { code?: string; message?: string } }).response;
      if (!(e instanceof HttpException) || FATAL.has(res?.code ?? '')) throw e;
      return { ok: false, text: `Lỗi ${res?.code ?? ''}: ${res?.message ?? (e as Error).message}` };
    }
  }

  /** Runs the repository's tests on a Code Runner and waits for the result. */
  private async test(): Promise<{ ok: boolean; text: string }> {
    if (!this.task.canTest)
      return { ok: false, text: 'Việc này không được chạy kiểm thử (kho chưa có cấu hình kiểm thử, hoặc người giao việc không có quyền chạy mã).' };
    const tests = this.s.testsService;
    const run = await tests.start(this.ctx, this.task.workspaceId, true, this.task.id);
    let last = 0;
    const done = await tests.wait(this.ctx, run.id, this.abort.signal, {
      startWithinMs: TEST_START_MS,
      // Keeps the task fresh (a task that does not move is taken as lost) and shows the progress.
      tick: async (r) => {
        if (Date.now() - last < 15_000) return;
        last = Date.now();
        await this.s.stage(this.ctx, this.task.id, r.status === 'queued' ? 'Đang chờ máy Code Runner chạy kiểm thử' : 'Đang chạy kiểm thử');
      },
    });
    if (this.abort.signal.aborted) throw new StopRun('cancelled', 'CANCELLED', 'Đã dừng');
    return { ok: done.status === 'passed', text: cut(testSummary(done.status, done.steps, done.errors, done.note), SHOWN_CHARS) };
  }

  /** The reviewer reads the task, the coder's summary and the diff, and gives a verdict. */
  private async review(summary: string): Promise<schema.DevTaskReview> {
    this.checkpoint();
    await this.s.stage(this.ctx, this.task.id, 'AI kiểm tra chéo đang xem thay đổi');
    const diff = await this.dev.diff(this.ctx, this.task.workspaceId);
    const text = diff.files.map((f) => (f.binary ? `diff ${f.path}: file nhị phân (${f.state})` : f.patch)).join('\n');
    const messages = reviewerMessages({ instruction: this.task.instruction, summary, diff: cut(text, DIFF_CHARS), docs: this.docs });
    for (let attempt = 1; ; attempt++) {
      this.checkpoint();
      const cands = await this.s.candidates(this.ctx, this.task.reviewer!, this.task.failover);
      // Never let the coder's own AI check its work, even after a failover.
      const others = cands.filter((c) => !(c.provider.id === this.task.coder.providerId && c.model === this.task.coder.model));
      if (!others.length) throw new StopRun('failed', 'DEV_AI_UNAVAILABLE', 'AI kiểm tra đang tắt, đã bị xóa hoặc đã hết ngân sách');
      const r = await this.s.call(this.ctx, this.task.id, others, messages, this.abort.signal);
      this.spent += r.costUsd ?? 0;
      if (r.status !== 'complete') {
        if (r.status === 'cancelled') throw new StopRun('cancelled', 'CANCELLED', 'Đã dừng');
        await this.push({ role: 'reviewer', providerId: r.provider?.id ?? null, model: r.model, action: 'error', ok: false, observation: r.errorMessage, costUsd: num(r.costUsd) });
        throw new StopRun('failed', r.errorCode ?? 'DEV_AI_FAILED', r.errorMessage ?? 'AI kiểm tra lỗi');
      }
      const p = parseReview(r.content);
      if (!p.ok) {
        await this.push({ role: 'reviewer', providerId: r.provider?.id ?? null, model: r.model, action: 'invalid', ok: false, raw: cut(r.content, 4000), observation: p.error, costUsd: num(r.costUsd) });
        if (attempt >= 2) throw new StopRun('failed', 'DEV_TASK_BAD_REPLY', 'AI kiểm tra trả lời sai định dạng');
        messages.push({ role: 'assistant', content: r.content }, { role: 'user', content: `Lỗi: ${p.error}. Trả lời lại đúng một đối tượng JSON {"verdict", "notes"}.` });
        continue;
      }
      const review = { verdict: p.value.verdict, notes: p.value.notes };
      await this.push({
        role: 'reviewer',
        providerId: r.provider?.id ?? null,
        model: r.model,
        action: 'review',
        thought: review.verdict === 'approve' ? 'Đồng ý' : 'Yêu cầu sửa',
        raw: JSON.stringify(review),
        // Only a request for changes goes back to the coder (see coderMessages).
        observation: review.verdict === 'changes' ? review.notes || 'Cần sửa thêm.' : null,
        ok: review.verdict === 'approve',
        costUsd: num(r.costUsd),
      });
      return review;
    }
  }

  private async push(step: Parameters<CodingService['log']>[2]): Promise<void> {
    const row = await this.s.log(this.ctx, this.task.id, step);
    this.steps.push(row);
  }
}

const num = (n: number | null) => (n == null ? null : String(n));
const isCode = (e: unknown, code: string) => (e as { response?: { code?: string } }).response?.code === code;
const logged = (s: StepRow): LoggedStep => ({ role: s.role, action: s.action, path: s.path, raw: s.raw, observation: s.observation, ok: s.ok });
