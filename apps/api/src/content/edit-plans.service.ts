import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  createEditPlanSchema,
  createItemSchema,
  decideEditPlanSchema,
  EDIT_RECIPE_INFO,
  editStepsSchema,
  IMAGE_SKILL_INFO,
  jobFeatures,
  OFFLINE_AFTER_SEC,
  WORKER_FEATURE_LABEL,
  type CreateEditPlan,
  editPlanVariantsSchema,
  editVariantSteps,
  IMAGE_PRESET_INFO,
  type EditPlanVariants,
  type EditPlanVariantsResponse,
  type DecideEditPlan,
  type EditPlanJob,
  type EditPlanResponse,
  type EditPlansResponse,
  type EditResultStage,
  type EditStep,
  editStepAssets,
  type WorkerJobResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import type { DeviceRow } from '../devices/devices.service';
import { WorkerJobsService, type JobRow } from '../devices/worker-jobs.service';
import { LocalFileStorage } from '../files/file-storage';
import { mediaInfo } from '../files/media-info';
import { usableImage } from './content-media.service';
import { ContentService } from './content.service';

const { contentEditPlans, contentItems, devices, users } = schema;
type PlanRow = typeof contentEditPlans.$inferSelect;
const KIND = 'media.ai.image';
/** Largest preview a worker may send. */
const PREVIEW_MAX_BYTES = 5 * 1024 * 1024;
const ENDED = ['failed', 'cancelled'];

const bad = (code: string, message: string) => new BadRequestException({ code, message });
const notFound = () =>
  new NotFoundException({ code: 'EDIT_PLAN_NOT_FOUND', message: 'Không tìm thấy kế hoạch chỉnh sửa' });
const state = (message: string) => new ConflictException({ code: 'EDIT_PLAN_STATE', message });
const jobCtx = (job: JobRow): Ctx => ({ tenantId: job.tenantId, userId: job.createdBy, ip: null });

/** The image type of a preview from its first bytes (PNG, JPEG or WebP), or null. */
function imageMime(b: Buffer): string | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP')
    return 'image/webp';
  return null;
}

async function readLimited(body: Readable, max: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += (chunk as Buffer).length;
    if (size > max)
      throw new HttpException({ code: 'FILE_TOO_LARGE', message: 'Ảnh xem trước quá lớn' }, 413);
    parts.push(chunk as Buffer);
  }
  return Buffer.concat(parts);
}

/** "Tách nền → Nền màu → …" */
const describe = (steps: EditStep[]) => steps.map((s) => IMAGE_SKILL_INFO[s.skill].label).join(' → ');

/**
 * Edit plans (Sprint 52, Media AI Sprint A): an image of the content library, a list of fixed media
 * skills, a small preview made by a worker, a person's decision, then the full edit on a worker. The
 * plan never runs anything but these skills, and nothing is edited before someone with
 * content.approve has seen the preview. The edited image is a new item in draft, traced to the
 * source image and the job.
 */
@Injectable()
export class EditPlansService {
  private readonly previews: LocalFileStorage;

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly content: ContentService,
    private readonly jobs: WorkerJobsService,
    @Inject(APP_CONFIG) config: AppConfig,
  ) {
    this.previews = new LocalFileStorage(join(config.FILE_STORAGE_DIR, 'edit-previews'));
  }

  create(ctx: Ctx, assetId: string, raw: CreateEditPlan): Promise<EditPlanResponse> {
    const body = createEditPlanSchema.parse(raw);
    const recipe = body.recipe ? EDIT_RECIPE_INFO[body.recipe] : null;
    const steps = recipe ? editStepsSchema.parse(recipe.steps) : body.steps!;
    return this.db.withContext(ctx, (tx) =>
      this.make(tx, ctx, assetId, {
        steps,
        format: body.format ?? recipe?.format ?? 'png',
        title: body.title ?? recipe?.label ?? describe(steps),
        recipe: body.recipe ?? null,
        folderId: body.folderId,
        targetDeviceId: body.targetDeviceId,
      }),
    );
  }

  /**
   * Several plans at once (Sprint 71, skill img.market_variants): the same steps, once per platform
   * size. Each is a plan of its own, with its own preview and decision; all are made or none is.
   */
  variants(ctx: Ctx, assetId: string, raw: EditPlanVariants): Promise<EditPlanVariantsResponse> {
    const body = editPlanVariantsSchema.parse(raw);
    const made = body.presets.map((preset) => ({
      preset,
      steps: editStepsSchema.safeParse(editVariantSteps(body.steps, preset, body.fit, body.background)),
    }));
    const wrong = made.find((m) => !m.steps.success);
    if (wrong)
      throw bad('EDIT_VARIANTS_INVALID', wrong.steps.error?.issues[0]?.message ?? 'Các bước không hợp lệ');
    return this.db.withContext(ctx, async (tx) => {
      const plans: EditPlanResponse[] = [];
      for (const m of made)
        plans.push(
          await this.make(
            tx,
            ctx,
            assetId,
            {
              steps: m.steps.data!,
              format: body.format ?? 'jpeg',
              title: `${body.title ?? describe(body.steps)} · ${IMAGE_PRESET_INFO[m.preset].label}`,
              recipe: null,
              folderId: body.folderId,
              targetDeviceId: body.targetDeviceId,
            },
            { variantOf: body.presets.length, preset: m.preset },
          ),
        );
      return { plans };
    });
  }

  /** Checks and stores one plan and queues its preview, in the caller's transaction. */
  private async make(
    tx: Tx,
    ctx: Ctx,
    assetId: string,
    p: {
      steps: EditStep[];
      format: PlanRow['format'];
      title: string;
      recipe: PlanRow['recipe'];
      folderId: string | null;
      targetDeviceId: string | null;
    },
    more: Record<string, unknown> = {},
  ): Promise<EditPlanResponse> {
    const { steps, format } = p;
    const asset = await this.content.assetIn(tx, ctx, assetId);
    usableImage(asset, 'Ảnh gốc');
    await this.checkScene(tx, ctx, steps, assetId);
    if (p.folderId) await this.content.folderIn(tx, ctx, p.folderId, 'output');
    // A chosen machine whose Worker is older than what the plan asks for would never take it.
    const need = jobFeatures(KIND, { steps });
    if (p.targetDeviceId && need.length) {
      const [d] = await tx
        .select({ name: devices.name, capabilities: devices.capabilities })
        .from(devices)
        .where(and(eq(devices.tenantId, ctx.tenantId), eq(devices.id, p.targetDeviceId)));
      const lacks = d ? need.filter((f) => !d.capabilities.includes(f)) : [];
      if (d && lacks.length)
        throw new ConflictException({
          code: 'MEDIA_WORKER_OUTDATED',
          message: `Worker trên máy “${d.name}” cần cập nhật để ${lacks.map((f) => WORKER_FEATURE_LABEL[f]).join(', ')}`,
        });
    }
    const id = uuidv7();
    await tx.insert(contentEditPlans).values({
      id,
      tenantId: ctx.tenantId,
      assetId,
      folderId: p.folderId,
      title: p.title.slice(0, 120),
      recipe: p.recipe,
      steps,
      format,
      status: 'previewing',
      targetDeviceId: p.targetDeviceId,
      createdBy: ctx.userId,
    });
    const plan = await this.queue(tx, ctx, await this.row(tx, ctx, id), asset.title, true);
    await this.log(tx, ctx, 'content.edit_plan.created', plan, {
      assetId,
      recipe: plan.recipe,
      skills: steps.map((s) => s.skill),
      format,
      previewJobId: plan.previewJobId,
      ...more,
    });
    return (await this.responses(tx, ctx, [plan]))[0]!;
  }

  /**
   * The other pictures a plan uses: the background its subject is placed on (Sprint 69) and the
   * logo of an advertising layout (Sprint 70). Each is another usable image of the library.
   */
  private async checkScene(tx: Tx, ctx: Ctx, steps: EditStep[], assetId: string): Promise<void> {
    for (const a of editStepAssets(steps)) {
      const logo = a.what === 'logo';
      if (a.assetId === assetId)
        throw bad(
          logo ? 'EDIT_LAYOUT_INVALID' : 'EDIT_SCENE_INVALID',
          `${logo ? 'Logo' : 'Ảnh nền'} phải là ảnh khác với ảnh đang sửa`,
        );
      usableImage(await this.content.assetIn(tx, ctx, a.assetId), logo ? 'Logo' : 'Ảnh nền');
    }
  }

  list(ctx: Ctx, assetId: string): Promise<EditPlansResponse> {
    return this.db.withContext(ctx, async (tx) => {
      await this.content.assetIn(tx, ctx, assetId);
      const rows = await tx
        .select()
        .from(contentEditPlans)
        .where(and(eq(contentEditPlans.tenantId, ctx.tenantId), eq(contentEditPlans.assetId, assetId)))
        .orderBy(desc(contentEditPlans.createdAt))
        .limit(20);
      const workers = await tx
        .select({ id: devices.id, name: devices.name, lastSeenAt: devices.lastSeenAt })
        .from(devices)
        .where(
          and(
            eq(devices.tenantId, ctx.tenantId),
            eq(devices.status, 'active'),
            isNull(devices.deletedAt),
            sql`${KIND} = ANY(${devices.capabilities})`,
          ),
        );
      const now = Date.now();
      return {
        plans: await this.responses(tx, ctx, rows),
        workers: workers.map((w) => ({
          id: w.id,
          name: w.name,
          online: !!w.lastSeenAt && now - w.lastSeenAt.getTime() < OFFLINE_AFTER_SEC * 1000,
        })),
      };
    });
  }

  get(ctx: Ctx, id: string): Promise<EditPlanResponse> {
    return this.db.withContext(ctx, async (tx) => (await this.responses(tx, ctx, [await this.row(tx, ctx, id)]))[0]!);
  }

  async previewFile(ctx: Ctx, id: string) {
    const plan = await this.db.withContext(ctx, (tx) => this.row(tx, ctx, id));
    if (!plan.previewKey) throw new NotFoundException({ code: 'EDIT_PREVIEW_NOT_READY', message: 'Chưa có bản xem trước' });
    const data = await this.previews.get(plan.previewKey);
    return { data, mime: imageMime(data) ?? 'application/octet-stream' };
  }

  /** Makes the preview again after its job failed or was stopped. */
  retryPreview(ctx: Ctx, id: string): Promise<EditPlanResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const plan = await this.row(tx, ctx, id, true);
      if (plan.status !== 'previewing' || !(await this.ended(tx, ctx, plan.previewJobId)))
        throw state('Chỉ làm lại bản xem trước khi lần trước bị lỗi hoặc đã dừng');
      const asset = await this.content.assetIn(tx, ctx, plan.assetId);
      usableImage(asset, 'Ảnh gốc');
      await this.checkScene(tx, ctx, plan.steps as EditStep[], plan.assetId);
      const next = await this.queue(tx, ctx, plan, asset.title, true);
      await this.log(tx, ctx, 'content.edit_plan.preview_retried', next, { previewJobId: next.previewJobId });
      return (await this.responses(tx, ctx, [next]))[0]!;
    });
  }

  /**
   * Approves the plan after its preview: queues the full edit. Also runs it again when the full
   * edit failed or was stopped.
   */
  approve(ctx: Ctx, id: string, raw: DecideEditPlan): Promise<EditPlanResponse> {
    const { note } = decideEditPlanSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const plan = await this.row(tx, ctx, id, true);
      const again = plan.status === 'approved' && !plan.itemId && (await this.ended(tx, ctx, plan.jobId));
      if (plan.status !== 'ready' && !again)
        throw state(
          plan.status === 'previewing'
            ? 'Chưa có bản xem trước: xem trước rồi mới duyệt'
            : 'Kế hoạch này đã được quyết định',
        );
      const asset = await this.content.assetIn(tx, ctx, plan.assetId);
      usableImage(asset, 'Ảnh gốc');
      // The background may have been archived or marked not to be used since the preview.
      await this.checkScene(tx, ctx, plan.steps as EditStep[], plan.assetId);
      let next = await this.queue(tx, ctx, plan, asset.title, false);
      if (!again) {
        [next] = (await tx
          .update(contentEditPlans)
          .set({ status: 'approved', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: note, updatedAt: new Date() })
          .where(eq(contentEditPlans.id, id))
          .returning()) as [PlanRow];
      }
      await this.log(tx, ctx, again ? 'content.edit_plan.rerun' : 'content.edit_plan.approved', next, {
        jobId: next.jobId,
        note,
      });
      return (await this.responses(tx, ctx, [next]))[0]!;
    });
  }

  async reject(ctx: Ctx, id: string, raw: DecideEditPlan): Promise<EditPlanResponse> {
    const { note } = decideEditPlanSchema.parse(raw);
    if (!note) throw bad('EDIT_PLAN_NOTE_REQUIRED', 'Ghi lý do từ chối');
    const out = await this.db.withContext(ctx, async (tx) => {
      const plan = await this.row(tx, ctx, id, true);
      if (plan.status !== 'previewing' && plan.status !== 'ready') throw state('Kế hoạch này đã được quyết định');
      const [next] = (await tx
        .update(contentEditPlans)
        .set({ status: 'rejected', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: note, updatedAt: new Date() })
        .where(eq(contentEditPlans.id, id))
        .returning()) as [PlanRow];
      await this.log(tx, ctx, 'content.edit_plan.rejected', next, { note });
      return next;
    });
    // A preview still being made is no longer needed.
    if (out.previewJobId) await this.jobs.cancel(ctx, out.previewJobId).catch(() => undefined);
    return this.get(ctx, id);
  }

  // ---------------------------------------------------------------- worker side (device key)

  /**
   * A result from the worker running a plan's job: the preview (kept with the plan, shown before
   * the decision) or the full edit (a new image item in draft). Sending it again is safe.
   */
  async agentResult(
    deviceKey: string | undefined,
    jobId: string,
    stage: EditResultStage,
    rawName: string,
    body: Readable,
  ): Promise<{ planId: string; itemId: string | null; duplicate: boolean }> {
    const { job, device } = await this.jobs.runningJob(deviceKey, jobId);
    if (job.kind !== KIND) throw notFound();
    const ctx = jobCtx(job);
    const planId = (job.input as { planId: string }).planId;
    const preview = (job.input as { preview: boolean }).preview;
    if ((stage === 'preview') !== preview)
      throw bad('EDIT_STAGE_NOT_IN_JOB', 'Việc này không gửi loại kết quả đó');
    const plan = await this.db.withContext(ctx, (tx) => this.row(tx, ctx, planId)).catch(() => null);
    if (!plan || (preview ? plan.previewJobId : plan.jobId) !== jobId) throw notFound();
    return preview
      ? this.savePreview(ctx, plan, job, device, body)
      : this.saveFinal(ctx, plan, job, device, rawName, body);
  }

  private async savePreview(
    ctx: Ctx,
    plan: PlanRow,
    job: JobRow,
    device: DeviceRow,
    body: Readable,
  ): Promise<{ planId: string; itemId: null; duplicate: boolean }> {
    if (plan.previewKey && plan.status !== 'previewing') {
      body.resume();
      return { planId: plan.id, itemId: null, duplicate: true };
    }
    const data = await readLimited(body, PREVIEW_MAX_BYTES);
    const mime = imageMime(data);
    if (!mime) throw new HttpException({ code: 'MEDIA_OUTPUT_NOT_IMAGE', message: 'Bản xem trước phải là ảnh PNG, JPEG hoặc WebP' }, 415);
    const info = mediaInfo(data.subarray(0, 64 * 1024), mime);
    const key = `${job.tenantId}/${uuidv7()}`;
    await this.previews.put(key, data);
    try {
      return await this.db.withContext(ctx, async (tx) => {
        await this.jobs.lockRunningIn(tx, device, job.id);
        const cur = await this.row(tx, ctx, plan.id, true);
        if (cur.previewJobId !== job.id || cur.status !== 'previewing') {
          await this.previews.remove(key).catch(() => undefined);
          return { planId: plan.id, itemId: null, duplicate: true };
        }
        const [next] = (await tx
          .update(contentEditPlans)
          .set({
            status: 'ready',
            previewKey: key,
            previewWidth: info?.width ?? null,
            previewHeight: info?.height ?? null,
            updatedAt: new Date(),
          })
          .where(eq(contentEditPlans.id, plan.id))
          .returning()) as [PlanRow];
        await this.log(tx, ctx, 'content.edit_plan.preview_saved', next, {
          jobId: job.id,
          deviceId: device.id,
          sizeBytes: data.length,
          sha256: createHash('sha256').update(data).digest('hex'),
        });
        return { planId: plan.id, itemId: null, duplicate: false };
      });
    } catch (e) {
      await this.previews.remove(key).catch(() => undefined);
      throw e;
    }
  }

  private async saveFinal(
    ctx: Ctx,
    plan: PlanRow,
    job: JobRow,
    device: DeviceRow,
    rawName: string,
    body: Readable,
  ): Promise<{ planId: string; itemId: string | null; duplicate: boolean }> {
    if (plan.itemId) {
      body.resume();
      return { planId: plan.id, itemId: plan.itemId, duplicate: true };
    }
    const file = await this.content.receiveFile(ctx, rawName, body);
    try {
      if (file.type.kind !== 'image')
        throw new HttpException({ code: 'MEDIA_OUTPUT_NOT_IMAGE', message: 'Kết quả gửi lên không phải ảnh' }, 415);
      const out = await this.db.withContext(ctx, async (tx) => {
        await this.jobs.lockRunningIn(tx, device, job.id);
        const cur = await this.row(tx, ctx, plan.id, true);
        if (cur.itemId) return { planId: plan.id, itemId: cur.itemId, duplicate: true };
        const source = await this.content.assetIn(tx, ctx, plan.assetId);
        const folderId = plan.folderId
          ? await this.content
              .folderIn(tx, ctx, plan.folderId, 'output')
              .then((f) => f.id)
              .catch(() => null)
          : null;
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title: `${source.title} · ${plan.title}`.slice(0, 200),
            kind: 'image',
            folderId,
            tags: ['media-ai', ...(plan.recipe ? [plan.recipe] : [])],
          }),
          null,
        );
        const steps = editStepsSchema.parse(plan.steps);
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: [plan.assetId],
          workerJobId: job.id,
          note: `Media AI trên ${device.name}: ${describe(steps)}`.slice(0, 500),
        });
        const [next] = (await tx
          .update(contentEditPlans)
          .set({ status: 'done', itemId: item.id, updatedAt: new Date() })
          .where(eq(contentEditPlans.id, plan.id))
          .returning()) as [PlanRow];
        await this.log(tx, ctx, 'content.edit_plan.output_saved', next, {
          jobId: job.id,
          deviceId: device.id,
          itemId: item.id,
          mime: file.type.mime,
          sizeBytes: file.size,
          sha256: file.sha256,
        });
        await file.staged.commit();
        return { planId: plan.id, itemId: item.id, duplicate: false };
      });
      if (out.duplicate) await file.staged.discard();
      return out;
    } catch (e) {
      await file.staged.discard();
      throw e;
    }
  }

  // ---------------------------------------------------------------------------------------------

  /** Queues the plan's preview or full edit and records the job on the plan. */
  private async queue(tx: Tx, ctx: Ctx, plan: PlanRow, assetTitle: string, preview: boolean): Promise<PlanRow> {
    const job = await this.jobs.createIn(
      tx,
      ctx,
      {
        kind: KIND,
        title: `${preview ? 'Xem trước' : 'Sửa ảnh'}: ${assetTitle} · ${plan.title}`.slice(0, 120),
        input: { planId: plan.id, assetId: plan.assetId, steps: plan.steps, format: plan.format, preview },
        targetDeviceId: plan.targetDeviceId,
        maxAttempts: 2,
      },
      { canRunCode: false, internal: true },
    );
    const [row] = (await tx
      .update(contentEditPlans)
      .set(preview ? { previewJobId: job.id, updatedAt: new Date() } : { jobId: job.id, updatedAt: new Date() })
      .where(eq(contentEditPlans.id, plan.id))
      .returning()) as [PlanRow];
    return row!;
  }

  /** The job failed or was stopped (or there is none). */
  private async ended(tx: Tx, ctx: Ctx, jobId: string | null): Promise<boolean> {
    if (!jobId) return true;
    const j = (await this.jobs.responsesIn(tx, ctx, [jobId])).get(jobId);
    return !j || ENDED.includes(j.status);
  }

  private async row(tx: Tx, ctx: Ctx, id: string, lock = false): Promise<PlanRow> {
    const q = tx
      .select()
      .from(contentEditPlans)
      .where(and(eq(contentEditPlans.tenantId, ctx.tenantId), eq(contentEditPlans.id, id)));
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw notFound();
    return row;
  }

  private async responses(tx: Tx, ctx: Ctx, plans: PlanRow[]): Promise<EditPlanResponse[]> {
    if (plans.length === 0) return [];
    const jobIds = plans.flatMap((p) => [p.previewJobId, p.jobId]).filter((x): x is string => !!x);
    const jobs = await this.jobs.responsesIn(tx, ctx, jobIds);
    const people = [...new Set(plans.flatMap((p) => [p.createdBy, p.decidedBy]).filter((x): x is string => !!x))];
    const names = new Map(
      (await tx.select({ id: users.id, name: users.displayName }).from(users).where(inArray(users.id, people))).map(
        (u) => [u.id, u.name],
      ),
    );
    const itemIds = plans.map((p) => p.itemId).filter((x): x is string => !!x);
    const items = new Map(
      itemIds.length
        ? (
            await tx
              .select({ id: contentItems.id, title: contentItems.title, status: contentItems.status })
              .from(contentItems)
              .where(and(eq(contentItems.tenantId, ctx.tenantId), inArray(contentItems.id, itemIds)))
          ).map((i) => [i.id, i])
        : [],
    );
    const job = (id: string | null): EditPlanJob | null => {
      const j: WorkerJobResponse | undefined = id ? jobs.get(id) : undefined;
      return j
        ? {
            id: j.id,
            status: j.status,
            progress: j.progress,
            progressNote: j.progressNote,
            deviceName: j.deviceName,
            errorMessage: j.errorMessage,
          }
        : null;
    };
    return plans.map((p) => ({
      id: p.id,
      assetId: p.assetId,
      title: p.title,
      recipe: (p.recipe as EditPlanResponse['recipe']) ?? null,
      steps: editStepsSchema.parse(p.steps),
      format: p.format,
      status: p.status,
      preview: p.previewKey ? { width: p.previewWidth ?? 0, height: p.previewHeight ?? 0 } : null,
      previewJob: job(p.previewJobId),
      job: job(p.jobId),
      item: p.itemId ? (items.get(p.itemId) ?? null) : null,
      folderId: p.folderId,
      createdByName: names.get(p.createdBy) ?? '',
      createdAt: p.createdAt.toISOString(),
      decidedByName: p.decidedBy ? (names.get(p.decidedBy) ?? null) : null,
      decidedAt: p.decidedAt?.toISOString() ?? null,
      decisionNote: p.decisionNote,
    }));
  }

  private log(tx: Tx, ctx: Ctx, action: string, plan: PlanRow, metadata: Record<string, unknown>) {
    return this.audit.append(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      targetType: 'content_edit_plan',
      targetId: plan.id,
      metadata: { assetId: plan.assetId, title: plan.title, ...metadata },
      ip: ctx.ip,
    });
  }
}
