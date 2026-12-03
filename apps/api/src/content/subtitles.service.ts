import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  createSubtitleSchema,
  cuesSchema,
  OFFLINE_AFTER_SEC,
  parseSubtitleFile,
  segmentsToCues,
  SUBTITLE_LANGUAGE_LABEL,
  SUBTITLE_LANGUAGES,
  SUBTITLE_LIMITS,
  toSrt,
  toVtt,
  transcriptResultSchema,
  translateSubtitleSchema,
  updateSubtitleSchema,
  type CreateSubtitle,
  type Cue,
  type SubtitleDetailResponse,
  type SubtitleFormat,
  type SubtitleJob,
  type SubtitleLanguage,
  type SubtitleResponse,
  type SubtitlesResponse,
  type TranscriptResult,
  type TranslateSubtitle,
  type UpdateSubtitle,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { ControlService } from '../ai/control.service';
import { TasksService } from '../ai/tasks.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { WorkerJobsService, type JobRow } from '../devices/worker-jobs.service';
import { ContentService, type AssetRow } from './content.service';

const { contentSubtitles, devices, users, aiTasks } = schema;
type SubtitleRow = typeof contentSubtitles.$inferSelect;
const KIND = 'media.transcribe';
const ENDED = ['failed', 'cancelled'];
/** How long the AI may take to translate one subtitle. */
const TRANSLATE_TIMEOUT_SEC = 600;

const bad = (code: string, message: string) => new BadRequestException({ code, message });
const notFound = () =>
  new NotFoundException({ code: 'SUBTITLE_NOT_FOUND', message: 'Không tìm thấy phụ đề' });
const state = (message: string) => new ConflictException({ code: 'SUBTITLE_STATE', message });
const jobCtx = (job: JobRow): Ctx => ({ tenantId: job.tenantId, userId: job.createdBy, ip: null });
const isLanguage = (l: string | null): l is SubtitleLanguage =>
  !!l && (SUBTITLE_LANGUAGES as readonly string[]).includes(l);

/** A video or audio of the library that new content may be made from. */
export function usableSpeech(a: AssetRow): void {
  if ((a.kind !== 'video' && a.kind !== 'audio') || !a.storageKey)
    throw bad(
      'SUBTITLE_NOT_MEDIA',
      'Phụ đề chỉ làm cho video hoặc âm thanh đã tải lên kho nội dung gốc',
    );
  if (a.archivedAt)
    throw new ConflictException({ code: 'CONTENT_STATE', message: 'Nội dung gốc đã được lưu trữ' });
  if (a.rightsStatus === 'restricted')
    throw bad('MEDIA_RIGHTS_RESTRICTED', `“${a.title}” được đánh dấu Không được dùng`);
}

/** The prompt of a translation: numbered lines in, the same numbered lines out. */
export function translatePrompt(cues: readonly Cue[], from: string, to: string): string {
  return [
    `Dịch phụ đề video từ ${from} sang ${to}.`,
    'Quy tắc:',
    '- Mỗi dòng có dạng [số] nội dung. Trả về đúng từng dòng theo dạng [số] bản dịch: cùng số, cùng thứ tự, không gộp, không tách, không bỏ dòng nào.',
    '- Chỉ trả về các dòng đã dịch, không giải thích, không thêm tiêu đề hay ghi chú.',
    '- Giữ nguyên tên riêng, tên thương hiệu, số điện thoại, giá, con số và đơn vị.',
    '- Câu ngắn gọn, tự nhiên, dễ đọc như phụ đề.',
    '',
    'Phụ đề:',
    ...cues.map((c, i) => `[${i + 1}] ${c.text.replace(/\s*\n\s*/g, ' ')}`),
  ].join('\n');
}

/** One numbered line of the AI's answer: "[3] text", also "**[3]** text", "[3]: text", "3. text". */
const NUMBERED = /^\s*(?:[-*]\s*)?\**\s*(?:\[(\d{1,5})\]|(\d{1,5})[.):：])\**\s*[:：.\-–]?\s*(.*)$/;

/**
 * The translated cues: the source's times with the AI's text. A line the AI left out keeps its
 * source text and is named in `missing`, so a person can fix it by hand; when more than half are
 * missing the answer is not a translation and this throws.
 */
export function parseTranslation(
  answer: string,
  source: readonly Cue[],
): { cues: Cue[]; missing: number[] } {
  const text = new Map<number, string>();
  for (const line of answer.split(/\r?\n/)) {
    const m = NUMBERED.exec(line);
    if (!m) continue;
    const n = Number(m[1] ?? m[2]);
    const t = m[3]!.replace(/\*+$/, '').trim();
    if (t && n >= 1 && n <= source.length && !text.has(n)) text.set(n, t);
  }
  const missing = source.map((_, i) => i + 1).filter((n) => !text.has(n));
  if (missing.length * 2 > source.length)
    throw new Error(`AI trả thiếu ${missing.length} trên ${source.length} dòng phụ đề`);
  return {
    cues: source.map((c, i) => ({
      start: c.start,
      end: c.end,
      text: (text.get(i + 1) ?? c.text).slice(0, SUBTITLE_LIMITS.cueTextMax),
    })),
    missing,
  };
}

/** The note shown on a translation with lines the AI left out. */
export function missingNote(missing: readonly number[], total: number): string | null {
  if (missing.length === 0) return null;
  const list = missing.slice(0, 20).join(', ') + (missing.length > 20 ? ', …' : '');
  return `AI bỏ sót ${missing.length} trên ${total} dòng (dòng ${list}); các dòng này còn chữ gốc, bấm Sửa để dịch tay.`;
}

/**
 * Subtitles (Sprint 53, Media AI Sprint B). Speech becomes timed text on a worker (job
 * media.transcribe: Whisper in the locked Media AI container), or a person imports an SRT or
 * WebVTT file. People fix the text by hand; the AI translates it through an AI task (same router,
 * cost governor, Emergency Stop and audit as other AI work); a video job prints it on the picture.
 */
@Injectable()
export class SubtitlesService implements OnModuleInit {
  private readonly logger = new Logger('Subtitles');

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly content: ContentService,
    private readonly jobs: WorkerJobsService,
    private readonly tasks: TasksService,
    private readonly control: ControlService,
  ) {}

  onModuleInit(): void {
    this.tasks.onFinished((tenantId, taskId) => this.translated(tenantId, taskId));
  }

  private readonly settledListeners: ((tenantId: string, subtitleId: string) => Promise<void>)[] =
    [];

  /** Called after a transcription or a translation of a subtitle ended, well or badly. */
  onSettled(listener: (tenantId: string, subtitleId: string) => Promise<void>): void {
    this.settledListeners.push(listener);
  }

  private async notifySettled(tenantId: string, subtitleId: string): Promise<void> {
    for (const l of this.settledListeners)
      await l(tenantId, subtitleId).catch((e: Error) =>
        this.logger.error(`settled listener: ${e.message}`),
      );
  }

  list(ctx: Ctx, assetId: string): Promise<SubtitlesResponse> {
    return this.db.withContext(ctx, async (tx) => {
      await this.content.assetIn(tx, ctx, assetId);
      const rows = await tx
        .select()
        .from(contentSubtitles)
        .where(
          and(eq(contentSubtitles.tenantId, ctx.tenantId), eq(contentSubtitles.assetId, assetId)),
        )
        .orderBy(desc(contentSubtitles.createdAt))
        .limit(50);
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
        subtitles: await this.responses(tx, ctx, rows),
        workers: workers.map((w) => ({
          id: w.id,
          name: w.name,
          online: !!w.lastSeenAt && now - w.lastSeenAt.getTime() < OFFLINE_AFTER_SEC * 1000,
        })),
      };
    });
  }

  get(ctx: Ctx, id: string): Promise<SubtitleDetailResponse> {
    return this.db.withContext(ctx, async (tx) =>
      this.detail(tx, ctx, await this.row(tx, ctx, id)),
    );
  }

  /** Transcribes the speech on a worker, or imports an SRT or WebVTT file. */
  create(ctx: Ctx, assetId: string, raw: CreateSubtitle): Promise<SubtitleDetailResponse> {
    const body = createSubtitleSchema.parse(raw);
    let cues: Cue[] = [];
    if (body.mode === 'import') {
      try {
        cues = cuesSchema.parse(parseSubtitleFile(body.file));
      } catch (e) {
        throw bad(
          'SUBTITLE_FILE_INVALID',
          e instanceof Error && !('issues' in e) ? e.message : 'Tệp phụ đề không hợp lệ',
        );
      }
    }
    return this.db.withContext(ctx, async (tx) => {
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableSpeech(asset);
      const id = uuidv7();
      const language = body.language === 'auto' ? null : body.language;
      await tx.insert(contentSubtitles).values({
        id,
        tenantId: ctx.tenantId,
        assetId,
        title:
          `${asset.title} · Phụ đề${language ? ` ${SUBTITLE_LANGUAGE_LABEL[language]}` : ''}`.slice(
            0,
            SUBTITLE_LIMITS.titleMax,
          ),
        language,
        source: body.mode === 'import' ? 'import' : 'speech',
        status: body.mode === 'import' ? 'ready' : 'transcribing',
        cues,
        createdBy: ctx.userId,
      });
      let row = await this.row(tx, ctx, id);
      if (body.mode === 'transcribe') {
        row = await this.queue(tx, ctx, row, asset, body.language, body.targetDeviceId);
        await this.log(tx, ctx, 'content.subtitle.transcribe_requested', row, {
          jobId: row.jobId,
          language: body.language,
        });
      } else await this.log(tx, ctx, 'content.subtitle.imported', row, { cues: cues.length });
      return this.detail(tx, ctx, row);
    });
  }

  /** Hand edits: title, language or cues. The revision guards against overwriting someone's save. */
  update(ctx: Ctx, id: string, raw: UpdateSubtitle): Promise<SubtitleDetailResponse> {
    const body = updateSubtitleSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const row = await this.row(tx, ctx, id, true);
      if (row.status !== 'ready') throw state('Chỉ sửa được phụ đề đã sẵn sàng');
      if (row.revision !== body.revision)
        throw new ConflictException({
          code: 'SUBTITLE_CHANGED',
          message: 'Phụ đề vừa được người khác lưu. Tải lại rồi sửa tiếp.',
        });
      const [next] = (await tx
        .update(contentSubtitles)
        .set({
          ...(body.title ? { title: body.title } : {}),
          ...(body.language ? { language: body.language } : {}),
          ...(body.cues ? { cues: body.cues, errorMessage: null } : {}),
          revision: row.revision + 1,
          updatedBy: ctx.userId,
          updatedAt: new Date(),
        })
        .where(eq(contentSubtitles.id, id))
        .returning()) as [SubtitleRow];
      await this.log(tx, ctx, 'content.subtitle.updated', next, {
        revision: next.revision,
        cues: next.cues.length,
        fields: Object.keys(body).filter((k) => k !== 'revision'),
      });
      return this.detail(tx, ctx, next);
    });
  }

  /** The subtitle as an SRT or WebVTT file. */
  async file(
    ctx: Ctx,
    id: string,
    format: SubtitleFormat,
  ): Promise<{ name: string; body: string; mime: string }> {
    const row = await this.db.withContext(ctx, (tx) => this.row(tx, ctx, id));
    if (row.status !== 'ready') throw state('Phụ đề chưa sẵn sàng');
    const name = `${row.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'phu-de'}.${format}`;
    return format === 'srt'
      ? { name, body: toSrt(row.cues), mime: 'application/x-subrip; charset=utf-8' }
      : { name, body: toVtt(row.cues), mime: 'text/vtt; charset=utf-8' };
  }

  /** Transcribes again after the job failed or was stopped. */
  retry(ctx: Ctx, id: string): Promise<SubtitleDetailResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const row = await this.row(tx, ctx, id, true);
      if (
        row.source !== 'speech' ||
        row.status !== 'transcribing' ||
        !(await this.ended(tx, ctx, row.jobId))
      )
        throw state('Chỉ chạy lại khi lần nhận dạng trước bị lỗi hoặc đã dừng');
      const asset = await this.content.assetIn(tx, ctx, row.assetId);
      usableSpeech(asset);
      const language = row.language ?? 'auto';
      const next = await this.queue(
        tx,
        ctx,
        row,
        asset,
        language as SubtitleLanguage | 'auto',
        null,
      );
      await this.log(tx, ctx, 'content.subtitle.transcribe_retried', next, { jobId: next.jobId });
      return this.detail(tx, ctx, next);
    });
  }

  /** The AI translates a ready subtitle into a new one, keeping its times. */
  async translate(ctx: Ctx, id: string, raw: TranslateSubtitle): Promise<SubtitleDetailResponse> {
    const body = translateSubtitleSchema.parse(raw);
    const { detail, taskId } = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const src = await this.row(tx, ctx, id);
      if (src.status !== 'ready' || src.cues.length === 0)
        throw state('Chỉ dịch được phụ đề đã sẵn sàng và có nội dung');
      if (!isLanguage(src.language))
        throw bad('SUBTITLE_LANGUAGE_UNKNOWN', 'Chọn ngôn ngữ của phụ đề gốc trước khi dịch');
      if (src.language === body.language)
        throw bad('SUBTITLE_SAME_LANGUAGE', 'Chọn ngôn ngữ khác với phụ đề gốc');
      if (src.cues.length > SUBTITLE_LIMITS.translateMaxCues)
        throw bad(
          'SUBTITLE_TOO_LONG',
          `AI dịch tối đa ${SUBTITLE_LIMITS.translateMaxCues} dòng phụ đề một lần`,
        );
      const asset = await this.content.assetIn(tx, ctx, src.assetId);
      usableSpeech(asset);
      const newId = uuidv7();
      const to = SUBTITLE_LANGUAGE_LABEL[body.language];
      await tx.insert(contentSubtitles).values({
        id: newId,
        tenantId: ctx.tenantId,
        assetId: src.assetId,
        title: `${asset.title} · Phụ đề ${to}`.slice(0, SUBTITLE_LIMITS.titleMax),
        language: body.language,
        source: 'translation',
        fromId: src.id,
        status: 'translating',
        createdBy: ctx.userId,
      });
      const task = await this.tasks.insert(tx, ctx, {
        title: `AI dịch phụ đề: ${asset.title} → ${to}`.slice(0, 200),
        goal: `Dịch phụ đề “${src.title}” sang ${to}`,
        scope: 'Chỉ dịch các dòng phụ đề được đưa; không đăng, không gửi',
        successCriteria: 'Đủ từng dòng, đúng thứ tự, giữ tên riêng và con số',
        budgetUsd: body.budgetUsd,
        agentId: body.agentId,
        requiredLevel: 'prepare',
        timeoutSec: TRANSLATE_TIMEOUT_SEC,
        subtitle: {
          id: newId,
          prompt: translatePrompt(src.cues, SUBTITLE_LANGUAGE_LABEL[src.language], to),
        },
        approvedBy: ctx.userId,
      });
      const [row] = (await tx
        .update(contentSubtitles)
        .set({ taskId: task.id })
        .where(eq(contentSubtitles.id, newId))
        .returning()) as [SubtitleRow];
      await this.log(tx, ctx, 'content.subtitle.translation_started', row, {
        fromId: src.id,
        fromRevision: src.revision,
        taskId: task.id,
        budgetUsd: body.budgetUsd,
        cues: src.cues.length,
      });
      return { detail: await this.detail(tx, ctx, row), taskId: task.id };
    });
    await this.tasks.start(ctx.tenantId, taskId, ctx.userId);
    return detail;
  }

  /** Deletes a subtitle; a transcription still running is stopped. */
  async remove(ctx: Ctx, id: string): Promise<{ deleted: true }> {
    const row = await this.db.withContext(ctx, async (tx) => {
      const r = await this.row(tx, ctx, id, true);
      if (r.status === 'translating') throw state('AI đang dịch phụ đề này, chờ xong rồi mới xóa');
      await tx.delete(contentSubtitles).where(eq(contentSubtitles.id, id));
      await this.log(tx, ctx, 'content.subtitle.deleted', r, {
        cues: r.cues.length,
        source: r.source,
      });
      return r;
    });
    if (
      row.status === 'transcribing' &&
      row.jobId &&
      !(await this.db.withContext(ctx, (tx) => this.ended(tx, ctx, row.jobId)))
    )
      await this.jobs.cancel(ctx, row.jobId).catch(() => undefined);
    return { deleted: true };
  }

  /**
   * Called when any AI task ends. For a subtitle translation: the answer becomes the cues (the
   * source's times), or the subtitle is marked failed with the reason.
   */
  async translated(tenantId: string, taskId: string): Promise<void> {
    const settled = await this.db
      .withContext({ tenantId }, async (tx) => {
        const [row] = await tx
          .select()
          .from(contentSubtitles)
          .where(and(eq(contentSubtitles.taskId, taskId), eq(contentSubtitles.tenantId, tenantId)))
          .for('update');
        if (!row || row.status !== 'translating') return null;
        const [task] = await tx.select().from(aiTasks).where(eq(aiTasks.id, taskId));
        if (
          !task ||
          !['completed', 'failed', 'cancelled', 'rejected', 'paused'].includes(task.status)
        )
          return null;
        if (task.status === 'paused') await this.tasks.cancelInTx(tx, tenantId, taskId);
        let cues: Cue[] | null = null;
        let note: string | null = null;
        let error: string | null = null;
        if (task.status === 'completed') {
          const src = row.fromId
            ? (
                await tx.select().from(contentSubtitles).where(eq(contentSubtitles.id, row.fromId))
              )[0]
            : undefined;
          if (!src) error = 'Phụ đề gốc đã bị xóa trong lúc AI dịch';
          else
            try {
              const parsed = parseTranslation(task.result ?? '', src.cues);
              cues = parsed.cues;
              note = missingNote(parsed.missing, src.cues.length);
            } catch (e) {
              error = (e as Error).message;
            }
        } else
          error =
            task.status === 'failed'
              ? `AI dịch lỗi: ${task.progress ?? task.errorCode ?? 'không rõ'}`
              : 'Đã dừng (hủy, tạm dừng hoặc Dừng khẩn cấp). Bấm AI dịch để chạy lại.';
        const [next] = (await tx
          .update(contentSubtitles)
          .set(
            cues
              ? { status: 'ready', cues, errorMessage: note, updatedAt: new Date() }
              : {
                  status: 'failed',
                  errorMessage: (error ?? 'Lỗi').slice(0, 1000),
                  updatedAt: new Date(),
                },
          )
          .where(eq(contentSubtitles.id, row.id))
          .returning()) as [SubtitleRow];
        await this.audit.append(tx, {
          tenantId,
          actorUserId: null,
          action: 'content.subtitle.translation_finished',
          targetType: 'content_subtitle',
          targetId: row.id,
          metadata: {
            assetId: row.assetId,
            taskId,
            status: next.status,
            cues: next.cues.length,
            costUsd: task.costUsd,
          },
        });
        return row.id;
      })
      .catch((e: Error) => {
        this.logger.error(`subtitle translation for task ${taskId}: ${e.message}`);
        return null;
      });
    if (settled) await this.notifySettled(tenantId, settled);
  }

  // ---------------------------------------------------------------- worker side (device key)

  /** The timed text of a transcription job, from the worker running it. Sending it again is safe. */
  async agentTranscript(
    deviceKey: string | undefined,
    jobId: string,
    raw: TranscriptResult,
  ): Promise<{ subtitleId: string; cues: number; duplicate: boolean }> {
    const { job, device } = await this.jobs.runningJob(deviceKey, jobId);
    if (job.kind !== KIND) throw notFound();
    const parsed = transcriptResultSchema.safeParse(raw);
    if (!parsed.success) throw bad('SUBTITLE_RESULT_INVALID', 'Kết quả nhận dạng không hợp lệ');
    const result = parsed.data;
    const ctx = jobCtx(job);
    const subtitleId = (job.input as { subtitleId: string }).subtitleId;
    const saved = await this.db.withContext(ctx, async (tx) => {
      await this.jobs.lockRunningIn(tx, device, jobId);
      const row = await this.row(tx, ctx, subtitleId, true).catch(() => null);
      if (!row || row.jobId !== jobId) throw notFound();
      if (row.status !== 'transcribing')
        return { subtitleId, cues: row.cues.length, duplicate: true };
      const cues = cuesSchema.parse(segmentsToCues(result.segments));
      const detected = result.language.toLowerCase();
      const language = row.language ?? (isLanguage(detected) ? detected : null);
      const [next] = (await tx
        .update(contentSubtitles)
        .set({
          status: cues.length ? 'ready' : 'failed',
          cues,
          language,
          detectedLanguage: detected.slice(0, 10),
          errorMessage: cues.length
            ? null
            : 'Không nghe thấy lời nói trong video hoặc âm thanh này',
          title:
            row.language || !isLanguage(language)
              ? row.title
              : `${row.title} ${SUBTITLE_LANGUAGE_LABEL[language]}`.slice(
                  0,
                  SUBTITLE_LIMITS.titleMax,
                ),
          updatedAt: new Date(),
        })
        .where(eq(contentSubtitles.id, row.id))
        .returning()) as [SubtitleRow];
      await this.log(tx, ctx, 'content.subtitle.transcribed', next, {
        jobId,
        deviceId: device.id,
        detectedLanguage: detected,
        languageProbability: result.languageProbability ?? null,
        durationSec: result.durationSec,
        cues: cues.length,
      });
      return { subtitleId, cues: cues.length, duplicate: false };
    });
    if (!saved.duplicate) await this.notifySettled(job.tenantId, subtitleId);
    return saved;
  }

  /** The cues a video job prints on its picture, for the worker running it. */
  async agentCues(
    deviceKey: string | undefined,
    jobId: string,
    /** For an assembly (Sprint 93): which of its parts' subtitles. */
    wanted?: string,
  ): Promise<{ cues: Cue[] }> {
    const { job } = await this.jobs.runningJob(deviceKey, jobId);
    let subtitleId: string | null | undefined;
    let assetId: string | undefined;
    if (job.kind === 'media.assemble') {
      // Only a subtitle one of the job's parts names, for the video of that part.
      const clips = (job.input as { clips?: { assetId: string; subtitleId?: string | null }[] })
        .clips;
      const clip = wanted ? clips?.find((c) => c.subtitleId === wanted) : undefined;
      subtitleId = clip?.subtitleId;
      assetId = clip?.assetId;
    } else if (job.kind === 'media.video') {
      subtitleId = (job.input as { subtitleId?: string | null }).subtitleId;
      assetId = (job.input as { assetId: string }).assetId;
    }
    if (!subtitleId || !assetId) throw notFound();
    const ctx = jobCtx(job);
    const id = subtitleId;
    const row = await this.db.withContext(ctx, (tx) => this.row(tx, ctx, id)).catch(() => null);
    if (!row || row.assetId !== assetId || row.status !== 'ready') throw notFound();
    return { cues: row.cues };
  }

  // ---------------------------------------------------------------------------------------------

  private async queue(
    tx: Tx,
    ctx: Ctx,
    row: SubtitleRow,
    asset: AssetRow,
    language: SubtitleLanguage | 'auto',
    targetDeviceId: string | null,
  ): Promise<SubtitleRow> {
    const job = await this.jobs.createIn(
      tx,
      ctx,
      {
        kind: KIND,
        title: `Phụ đề: ${asset.title}`.slice(0, 120),
        input: { subtitleId: row.id, assetId: asset.id, language },
        targetDeviceId,
        maxAttempts: 2,
      },
      { canRunCode: false, internal: true },
    );
    const [next] = (await tx
      .update(contentSubtitles)
      .set({ jobId: job.id, errorMessage: null, updatedAt: new Date() })
      .where(eq(contentSubtitles.id, row.id))
      .returning()) as [SubtitleRow];
    return next;
  }

  private async ended(tx: Tx, ctx: Ctx, jobId: string | null): Promise<boolean> {
    if (!jobId) return true;
    const j = (await this.jobs.responsesIn(tx, ctx, [jobId])).get(jobId);
    return !j || ENDED.includes(j.status);
  }

  private async row(tx: Tx, ctx: Ctx, id: string, lock = false): Promise<SubtitleRow> {
    const q = tx
      .select()
      .from(contentSubtitles)
      .where(and(eq(contentSubtitles.tenantId, ctx.tenantId), eq(contentSubtitles.id, id)));
    const [row] = lock ? await q.for('update') : await q;
    if (!row) throw notFound();
    return row;
  }

  private async detail(tx: Tx, ctx: Ctx, row: SubtitleRow): Promise<SubtitleDetailResponse> {
    const [r] = await this.responses(tx, ctx, [row]);
    return { ...r!, cues: row.cues };
  }

  private async responses(tx: Tx, ctx: Ctx, rows: SubtitleRow[]): Promise<SubtitleResponse[]> {
    if (rows.length === 0) return [];
    const jobIds = rows.map((r) => r.jobId).filter((x): x is string => !!x);
    const jobs = jobIds.length ? await this.jobs.responsesIn(tx, ctx, jobIds) : new Map();
    const people = [
      ...new Set(rows.flatMap((r) => [r.createdBy, r.updatedBy]).filter((x): x is string => !!x)),
    ];
    const names = new Map(
      (
        await tx
          .select({ id: users.id, name: users.displayName })
          .from(users)
          .where(inArray(users.id, people))
      ).map((u) => [u.id, u.name]),
    );
    return rows.map((r) => {
      const j = r.jobId ? jobs.get(r.jobId) : undefined;
      const job: SubtitleJob | null = j
        ? {
            id: j.id,
            status: j.status,
            progress: j.progress,
            progressNote: j.progressNote,
            deviceName: j.deviceName,
            errorMessage: j.errorMessage,
          }
        : null;
      // A transcription whose job failed or was stopped shows as failed until it is run again.
      const failedJob = r.status === 'transcribing' && !!job && ENDED.includes(job.status);
      return {
        id: r.id,
        assetId: r.assetId,
        title: r.title,
        language: isLanguage(r.language) ? r.language : null,
        source: r.source,
        fromId: r.fromId,
        status: failedJob ? 'failed' : r.status,
        revision: r.revision,
        cueCount: r.cues.length,
        durationSec: r.cues.length ? r.cues[r.cues.length - 1]!.end : 0,
        detectedLanguage: r.detectedLanguage,
        job,
        aiTaskId: r.taskId,
        errorMessage: failedJob ? (job?.errorMessage ?? 'Việc nhận dạng đã dừng') : r.errorMessage,
        createdByName: names.get(r.createdBy) ?? '',
        updatedByName: r.updatedBy ? (names.get(r.updatedBy) ?? null) : null,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    });
  }

  private log(
    tx: Tx,
    ctx: Ctx,
    action: string,
    row: SubtitleRow,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.append(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      targetType: 'content_subtitle',
      targetId: row.id,
      metadata: { assetId: row.assetId, language: row.language, ...metadata },
      ip: ctx.ip,
    });
  }
}
