import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  LOCALIZATION_DUB_STALE_MIN,
  localizeSchema,
  SUBTITLE_LANGUAGE_LABEL,
  type LocalizationResponse,
  type LocalizationsResponse,
  type LocalizationStatus,
  type LocalizeInput,
  type SubtitleDetailResponse,
  type SubtitleLanguage,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { ControlService } from '../ai/control.service';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { ContentVoiceService } from './content-voice.service';
import { ContentService } from './content.service';
import { SubtitlesService, usableSpeech } from './subtitles.service';

const { contentLocalizations, contentSubtitles, users } = schema;
type Row = typeof contentLocalizations.$inferSelect;
const MOVING: LocalizationStatus[] = ['transcribing', 'translating', 'dubbing'];

/**
 * What went wrong, as the service that refused said it. Anything else (a database error, a bug)
 * is not shown to people: it may name tables and values.
 */
function reason(e: unknown): string {
  if (e instanceof HttpException) {
    const r = e.getResponse() as { message?: unknown } | string;
    const m = typeof r === 'string' ? r : r.message;
    if (typeof m === 'string' && m) return m.slice(0, 900);
  }
  return 'Lỗi hệ thống ở bước này; xem nhật ký máy chủ';
}

/**
 * Localization runs (Sprint 60, the agent "AI Phụ đề và Bản địa hóa"). One request does in order
 * what a person did by hand for a video in another language: the speech becomes a subtitle on a
 * worker (a ready one is used when there is one), the AI translates it, and a voice reads the
 * translation at the subtitle's times. Every step is the existing service with its own checks,
 * audit, Emergency Stop and Cost Governor; this service only moves the run from one step to the
 * next. A step is taken by changing the run's status in one conditional update, so that two
 * callers (the end of a step and someone reading the run) never start the same step twice.
 */
@Injectable()
export class ContentLocalizeService {
  private readonly logger = new Logger('ContentLocalize');

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly content: ContentService,
    private readonly subtitles: SubtitlesService,
    private readonly voice: ContentVoiceService,
    private readonly control: ControlService,
  ) {
    this.subtitles.onSettled((tenantId, subtitleId) => this.settled(tenantId, subtitleId));
  }

  /** Starts a run for a video or audio. `canManage`: the person may also start a transcription. */
  async start(
    ctx: Ctx,
    assetId: string,
    raw: LocalizeInput,
    canManage: boolean,
  ): Promise<LocalizationResponse> {
    const body = localizeSchema.parse(raw);
    const latest = await this.latest(ctx, assetId);
    if (latest && MOVING.includes(latest.status)) await this.step(ctx.tenantId, latest.id);

    const { row, source } = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableSpeech(asset);
      const [running] = await tx
        .select({ id: contentLocalizations.id })
        .from(contentLocalizations)
        .where(
          and(
            eq(contentLocalizations.tenantId, ctx.tenantId),
            eq(contentLocalizations.assetId, assetId),
            inArray(contentLocalizations.status, MOVING),
            sql`NOT (${contentLocalizations.status} = 'dubbing' AND ${contentLocalizations.updatedAt} < now() - make_interval(mins => ${LOCALIZATION_DUB_STALE_MIN}))`,
          ),
        );
      if (running)
        throw new ConflictException({
          code: 'LOCALIZE_RUNNING',
          message: 'Video này đang được làm bản tự động; chờ xong rồi mới chạy lần nữa',
        });
      // The latest ready subtitle of the speech (heard by a worker, or imported) is used again.
      const [source] = await tx
        .select({ id: contentSubtitles.id })
        .from(contentSubtitles)
        .where(
          and(
            eq(contentSubtitles.tenantId, ctx.tenantId),
            eq(contentSubtitles.assetId, assetId),
            eq(contentSubtitles.status, 'ready'),
            inArray(contentSubtitles.source, ['speech', 'import']),
            isNotNull(contentSubtitles.language),
            sql`jsonb_array_length(${contentSubtitles.cues}) > 0`,
          ),
        )
        .orderBy(desc(contentSubtitles.createdAt))
        .limit(1);
      if (!source && !canManage)
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'Video chưa có phụ đề lời nói; cần quyền quản lý nội dung để nhận dạng lời nói',
        });
      const [row] = (await tx
        .insert(contentLocalizations)
        .values({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          assetId,
          language: body.language,
          dub: body.dub,
          voice: body.voice,
          style: body.dub ? body.style || null : null,
          budgetUsd: String(body.budgetUsd),
          status: 'transcribing',
          speechSubtitleId: source?.id ?? null,
          createdBy: ctx.userId,
        })
        .returning()) as [Row];
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.localization.started',
        targetType: 'content_localization',
        targetId: row.id,
        metadata: {
          assetId,
          language: body.language,
          dub: body.dub,
          voice: body.voice,
          style: body.dub ? body.style || null : null,
          budgetUsd: body.budgetUsd,
          speechSubtitleId: source?.id ?? null,
        },
        ip: ctx.ip,
      });
      return { row, source };
    });

    if (source) await this.step(ctx.tenantId, row.id);
    else
      try {
        const sub = await this.subtitles.create(ctx, assetId, {
          mode: 'transcribe',
          language: 'auto',
          targetDeviceId: body.targetDeviceId,
        });
        await this.db.withContext(ctx, (tx) =>
          tx
            .update(contentLocalizations)
            .set({ speechSubtitleId: sub.id, updatedAt: new Date() })
            .where(eq(contentLocalizations.id, row.id)),
        );
      } catch (e) {
        await this.fail(ctx.tenantId, row.id, reason(e));
      }
    return (await this.read(ctx, row.id))!;
  }

  /** The latest run for the asset, moved on first when a step of it has ended. */
  async list(ctx: Ctx, assetId: string): Promise<LocalizationsResponse> {
    await this.db.withContext(ctx, (tx) => this.content.assetIn(tx, ctx, assetId));
    const latest = await this.latest(ctx, assetId);
    if (!latest) return { localization: null };
    if (latest.status === 'transcribing' || latest.status === 'translating')
      await this.step(ctx.tenantId, latest.id);
    return { localization: await this.read(ctx, latest.id) };
  }

  // ----------------------------------------------------------------------------------- the steps

  /** A transcription or translation ended: the runs waiting for that subtitle go on. */
  private async settled(tenantId: string, subtitleId: string): Promise<void> {
    const rows = await this.db.withContext({ tenantId }, (tx) =>
      tx
        .select({ id: contentLocalizations.id })
        .from(contentLocalizations)
        .where(
          and(
            eq(contentLocalizations.tenantId, tenantId),
            sql`((${contentLocalizations.status} = 'transcribing' AND ${contentLocalizations.speechSubtitleId} = ${subtitleId})
              OR (${contentLocalizations.status} = 'translating' AND ${contentLocalizations.subtitleId} = ${subtitleId}))`,
          ),
        ),
    );
    for (const r of rows) await this.step(tenantId, r.id);
  }

  /** Moves a run on when the step it waits for has ended. Safe to call at any time. */
  private async step(tenantId: string, id: string): Promise<void> {
    try {
      const [row] = await this.db.withContext({ tenantId }, (tx) =>
        tx.select().from(contentLocalizations).where(eq(contentLocalizations.id, id)),
      );
      if (!row) return;
      const ctx: Ctx = { tenantId, userId: row.createdBy, ip: null };
      const waitsFor =
        row.status === 'transcribing'
          ? row.speechSubtitleId
          : row.status === 'translating'
            ? row.subtitleId
            : null;
      if (row.status !== 'transcribing' && row.status !== 'translating') return;
      // The id is written just after the step starts; without it there is nothing to look at yet.
      if (!waitsFor) return;
      let sub: SubtitleDetailResponse;
      try {
        sub = await this.subtitles.get(ctx, waitsFor);
      } catch {
        return this.fail(tenantId, id, 'Phụ đề của lần chạy này đã bị xóa');
      }
      if (sub.status === 'failed')
        return this.fail(tenantId, id, sub.errorMessage ?? 'Bước phụ đề bị lỗi');
      if (sub.status !== 'ready') return;

      if (row.status === 'transcribing' && sub.language !== row.language) {
        if (!sub.language)
          return this.fail(
            tenantId,
            id,
            'Không nhận ra ngôn ngữ của lời nói. Mở phụ đề, chọn đúng ngôn ngữ rồi chạy lại.',
          );
        if (!(await this.move(tenantId, id, 'transcribing', { status: 'translating' }))) return;
        try {
          // A translation made after the speech subtitle was last changed is used again.
          const [old] = await this.db.withContext({ tenantId }, (tx) =>
            tx
              .select({ id: contentSubtitles.id })
              .from(contentSubtitles)
              .where(
                and(
                  eq(contentSubtitles.tenantId, tenantId),
                  eq(contentSubtitles.fromId, sub.id),
                  eq(contentSubtitles.language, row.language),
                  eq(contentSubtitles.status, 'ready'),
                  gte(contentSubtitles.createdAt, new Date(sub.updatedAt)),
                ),
              )
              .orderBy(desc(contentSubtitles.createdAt))
              .limit(1),
          );
          const made =
            old ??
            (await this.subtitles.translate(ctx, sub.id, {
              language: row.language as SubtitleLanguage,
              budgetUsd: Number(row.budgetUsd),
            }));
          await this.db.withContext({ tenantId }, (tx) =>
            tx
              .update(contentLocalizations)
              .set({ subtitleId: made.id, updatedAt: new Date() })
              .where(eq(contentLocalizations.id, id)),
          );
        } catch (e) {
          if (!(e instanceof HttpException))
            this.logger.error(`localization ${id}: ${(e as Error).message}`);
          return this.fail(tenantId, id, reason(e));
        }
        // The translation may have ended before its id was written here.
        return this.step(tenantId, id);
      }

      const next = row.dub ? 'dubbing' : 'ready';
      if (!(await this.move(tenantId, id, row.status, { status: next, subtitleId: sub.id })))
        return;
      if (next === 'ready') return this.finished(tenantId, id);
      void this.dubbed(ctx, id, sub.id, row.voice, row.style);
    } catch (e) {
      this.logger.error(`localization ${id}: ${(e as Error).message}`);
    }
  }

  /** The voice reads the subtitle; runs after the request that started it has answered. */
  private async dubbed(
    ctx: Ctx,
    id: string,
    subtitleId: string,
    voice: string,
    style: string | null,
  ): Promise<void> {
    try {
      const made = await this.voice.dub(ctx, subtitleId, {
        voice: voice as NonNullable<Parameters<ContentVoiceService['dub']>[2]['voice']>,
        style,
      });
      if (
        await this.move(ctx.tenantId, id, 'dubbing', { status: 'ready', voiceItemId: made.itemId })
      )
        await this.finished(ctx.tenantId, id);
    } catch (e) {
      if (!(e instanceof HttpException))
        this.logger.error(`localization ${id}: ${(e as Error).message}`);
      await this.fail(ctx.tenantId, id, `Lồng tiếng chưa được: ${reason(e)}`).catch((x: Error) =>
        this.logger.error(`localization ${id}: ${x.message}`),
      );
    }
  }

  /** Takes a step: true when this caller changed the status (and nobody else did first). */
  private async move(
    tenantId: string,
    id: string,
    from: LocalizationStatus,
    set: Partial<Pick<Row, 'status' | 'subtitleId' | 'voiceItemId'>>,
  ): Promise<boolean> {
    const rows = await this.db.withContext({ tenantId }, (tx) =>
      tx
        .update(contentLocalizations)
        .set({ ...set, updatedAt: new Date() })
        .where(and(eq(contentLocalizations.id, id), eq(contentLocalizations.status, from)))
        .returning({ id: contentLocalizations.id }),
    );
    return rows.length > 0;
  }

  private async finished(tenantId: string, id: string): Promise<void> {
    await this.db.withContext({ tenantId }, async (tx) => {
      const [row] = await tx
        .select()
        .from(contentLocalizations)
        .where(eq(contentLocalizations.id, id));
      if (!row) return;
      await this.audit.append(tx, {
        tenantId,
        actorUserId: null,
        action: 'content.localization.finished',
        targetType: 'content_localization',
        targetId: id,
        metadata: {
          assetId: row.assetId,
          status: row.status,
          subtitleId: row.subtitleId,
          voiceItemId: row.voiceItemId,
        },
      });
    });
  }

  private async fail(tenantId: string, id: string, message: string): Promise<void> {
    await this.db.withContext({ tenantId }, async (tx) => {
      const [row] = (await tx
        .update(contentLocalizations)
        .set({ status: 'failed', errorMessage: message.slice(0, 1000), updatedAt: new Date() })
        .where(and(eq(contentLocalizations.id, id), inArray(contentLocalizations.status, MOVING)))
        .returning()) as Row[];
      if (!row) return;
      await this.audit.append(tx, {
        tenantId,
        actorUserId: null,
        action: 'content.localization.finished',
        targetType: 'content_localization',
        targetId: id,
        metadata: {
          assetId: row.assetId,
          status: 'failed',
          subtitleId: row.subtitleId,
          voiceItemId: row.voiceItemId,
        },
      });
    });
  }

  // ------------------------------------------------------------------------------------- reading

  private async latest(ctx: Ctx, assetId: string): Promise<Row | null> {
    const [row] = await this.db.withContext(ctx, (tx) =>
      tx
        .select()
        .from(contentLocalizations)
        .where(
          and(
            eq(contentLocalizations.tenantId, ctx.tenantId),
            eq(contentLocalizations.assetId, assetId),
          ),
        )
        .orderBy(desc(contentLocalizations.createdAt))
        .limit(1),
    );
    return row ?? null;
  }

  private async read(ctx: Ctx, id: string): Promise<LocalizationResponse | null> {
    const found = await this.db.withContext(ctx, async (tx) => {
      const [row] = await tx
        .select()
        .from(contentLocalizations)
        .where(
          and(eq(contentLocalizations.tenantId, ctx.tenantId), eq(contentLocalizations.id, id)),
        );
      if (!row) return null;
      const [by] = await tx
        .select({ name: users.displayName })
        .from(users)
        .where(eq(users.id, row.createdBy));
      return { row, name: by?.name ?? '' };
    });
    if (!found) return null;
    const { row } = found;
    let status = row.status;
    let errorMessage = row.errorMessage;
    let note: string | null = null;
    if (status === 'transcribing' && row.speechSubtitleId) {
      const job = (await this.subtitles.get(ctx, row.speechSubtitleId).catch(() => null))?.job;
      if (job)
        note =
          job.status === 'queued'
            ? 'Chờ máy Worker nhận việc nhận dạng lời nói'
            : `${job.progress}%${job.progressNote ? ` · ${job.progressNote}` : ''}`;
    } else if (status === 'translating')
      note = `Dịch sang ${SUBTITLE_LANGUAGE_LABEL[row.language as SubtitleLanguage]}`;
    else if (
      status === 'dubbing' &&
      Date.now() - row.updatedAt.getTime() > LOCALIZATION_DUB_STALE_MIN * 60_000
    ) {
      // The server stopped while the voice was reading; the run can be started again.
      status = 'failed';
      errorMessage = 'Lồng tiếng bị gián đoạn. Bấm làm lại; phụ đề đã dịch được dùng lại.';
    }
    return {
      id: row.id,
      assetId: row.assetId,
      language: row.language as SubtitleLanguage,
      dub: row.dub,
      voice: row.voice as LocalizationResponse['voice'],
      style: row.style,
      status,
      note,
      speechSubtitleId: row.speechSubtitleId,
      subtitleId: row.subtitleId,
      voiceItemId: row.voiceItemId,
      errorMessage,
      createdByName: found.name,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
