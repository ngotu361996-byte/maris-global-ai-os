import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Readable } from 'node:stream';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  analyzeVideoSchema,
  coversFromTextAreas,
  maybeCoversFromTextAreas,
  maybeTextsFromTextAreas,
  createItemSchema,
  findTextSchema,
  IMAGE_PRESET_INFO,
  IMAGE_PRESETS,
  jobFeatures,
  MEDIA_LIMITS,
  OFFLINE_AFTER_SEC,
  processImageSchema,
  processVideoSchema,
  scenesResultSchema,
  textAreasResultSchema,
  textsFromTextAreas,
  textSpans,
  VIDEO_COLOR_LABEL,
  VIDEO_COVER,
  VIDEO_ASSEMBLED,
  VIDEO_SCENES,
  WORKER_FEATURE_LABEL,
  workerJobInputSchemas,
  type AnalyzeVideo,
  type ImagePreset,
  type ProcessVideo,
  type VideoAnalysisResponse,
  type VideoAnalysesResponse,
  type EditStep,
  editStepAssets,
  type MediaJobResponse,
  type MediaJobsResponse,
  type MediaOutputResponse,
  type FindText,
  type ProcessImage,
  type TextSearchResponse,
  type TextSearchesResponse,
  type WorkerFeature,
  type WorkerJobResponse,
} from '@maris/contracts';
import type { z } from 'zod';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { WorkerJobsService, type JobRow } from '../devices/worker-jobs.service';
import { ContentService, type AssetRow } from './content.service';

const { contentMediaOutputs, contentItems, contentItemVersions, contentSceneNotes, contentSubtitles, devices, users } = schema;
type MediaInput = z.output<(typeof workerJobInputSchemas)['media.image']>;
type VideoInput = z.output<(typeof workerJobInputSchemas)['media.video']>;
type MediaKind = 'media.image' | 'media.video';
const KINDS: readonly string[] = ['media.image', 'media.video'];

const KIND = 'media.image';
const VIDEO = 'media.video';
const FIND_TEXT_KIND = 'media.find_text';
const ANALYZE_KIND = 'media.analyze';
const ASSEMBLE_KIND = 'media.assemble';
type AssembleInput = z.output<(typeof workerJobInputSchemas)['media.assemble']>;
/** A video job's outputs: its sizes and, when asked, one cover picture. */
type OutputName = ImagePreset | typeof VIDEO_COVER;
const bad = (code: string, message: string) => new BadRequestException({ code, message });
/** A text search as the content screens show it; what the worker returned is checked again. */
function textSearch(j: WorkerJobResponse): TextSearchResponse {
  const result = j.status === 'completed' ? textAreasResultSchema.safeParse(j.result) : null;
  return {
    id: j.id,
    status: j.status,
    progress: j.progress,
    progressNote: j.progressNote,
    deviceName: j.deviceName,
    errorMessage:
      result && !result.success ? 'Worker trả kết quả không đọc được' : j.errorMessage,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    covers: result?.success ? coversFromTextAreas(result.data) : null,
    texts: result?.success ? textsFromTextAreas(result.data) : null,
    spans: result?.success ? textSpans(result.data) : null,
    maybeCovers: result?.success ? maybeCoversFromTextAreas(result.data) : null,
    maybeTexts: result?.success ? maybeTextsFromTextAreas(result.data) : null,
  };
}
/**
 * An analysis as the content screens show it; what the worker returned is checked again. The
 * scenes are shown only with their sheet of pictures (`sheetItemId`).
 */
function analysis(
  j: WorkerJobResponse,
  sheetItemId: string | null,
  notes: VideoAnalysisResponse['notes'] = null,
): VideoAnalysisResponse {
  const result = j.status === 'completed' ? scenesResultSchema.safeParse(j.result) : null;
  return {
    id: j.id,
    status: j.status,
    progress: j.progress,
    progressNote: j.progressNote,
    deviceName: j.deviceName,
    errorMessage:
      result && !result.success ? 'Worker trả kết quả không đọc được' : j.errorMessage,
    createdAt: j.createdAt,
    finishedAt: j.finishedAt,
    durationSec: result?.success ? result.data.durationSec : null,
    scenes: result?.success ? result.data.scenes : null,
    sheet: result?.success && sheetItemId ? { itemId: sheetItemId, ...result.data.sheet } : null,
    // Descriptions are of these scenes; they are shown only with them.
    notes: result?.success && notes?.scenes.length === result.data.scenes.length ? notes : null,
  };
}
const featureText = (features: WorkerFeature[]) =>
  features.map((f) => WORKER_FEATURE_LABEL[f]).join(', ');
const UPDATE_HINT =
  'Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.';

/** The person who queued the job, acting through the worker that runs it. */
const jobCtx = (job: JobRow): Ctx => ({ tenantId: job.tenantId, userId: job.createdBy, ip: null });

/**
 * Image processing on a Media Worker (spec Part 13: chuẩn hóa kích thước, thumbnail, logo, tỉ lệ
 * khung hình; Part 26: work runs on workers that call in). MARIS checks the image and logo, then
 * queues a media.image job. The worker that takes it may fetch only that image and logo, and only
 * while it runs the job; each image it sends back becomes a new image item in draft, traced to
 * the image, the logo and the job, so a person approves it before it is used.
 */
@Injectable()
export class ContentMediaService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly content: ContentService,
    private readonly jobs: WorkerJobsService,
  ) {}

  processImage(ctx: Ctx, assetId: string, raw: ProcessImage): Promise<MediaJobResponse> {
    const { targetDeviceId, ...rest } = processImageSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableImage(asset, 'Ảnh gốc');
      if (rest.logoAssetId) {
        if (rest.logoAssetId === assetId) throw bad('MEDIA_LOGO_INVALID', 'Logo phải là ảnh khác');
        usableImage(await this.content.assetIn(tx, ctx, rest.logoAssetId), 'Logo');
      }
      if (rest.folderId) await this.content.folderIn(tx, ctx, rest.folderId, 'output');
      const job = await this.jobs.createIn(
        tx,
        ctx,
        {
          kind: KIND,
          title: `Xử lý ảnh: ${asset.title}`.slice(0, 120),
          input: { assetId, ...rest },
          targetDeviceId,
          maxAttempts: 2,
        },
        { canRunCode: false, internal: true },
      );
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.requested',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: {
          jobId: job.id,
          presets: rest.presets,
          logoAssetId: rest.logoAssetId,
          format: rest.format,
        },
        ip: ctx.ip,
      });
      return (await this.responses(tx, ctx, [{ row: null, response: job }]))[0]!;
    });
  }

  /**
   * Queues a video job: the video is cut, resized to each chosen aspect ratio, cleaned up, given
   * the logo and the voice-over, and each result comes back as a new video item in draft.
   */
  processVideo(ctx: Ctx, assetId: string, raw: ProcessVideo): Promise<MediaJobResponse> {
    const { targetDeviceId, ...rest } = processVideoSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableFile(asset, 'video', 'Video gốc');
      // The frame can follow the subject only where the picture is cropped to fill a frame.
      if (rest.reframe) {
        if (rest.fit !== 'cover' || rest.presets.every((p) => p === 'original'))
          throw bad(
            'MEDIA_REFRAME_INVALID',
            'Khung hình bám theo chủ thể chỉ dùng khi chọn một khung khác “Giữ khung gốc” và cách đưa vào khung là cắt cho vừa',
          );
        if (rest.subtitleId && rest.subtitleStyle.position === 'cover')
          throw bad(
            'MEDIA_REFRAME_INVALID',
            'Khung hình bám theo chủ thể chưa dùng được cùng phụ đề đặt đè lên vùng che: chọn vị trí phụ đề khác',
          );
      }
      if (rest.logoAssetId)
        usableImage(await this.content.assetIn(tx, ctx, rest.logoAssetId), 'Logo');
      if (rest.musicAssetId) {
        // Music is often kept as an .mp4: a video of the library may be the music, for its sound.
        if (rest.musicAssetId === assetId)
          throw bad('MEDIA_MUSIC_INVALID', 'Nhạc nền phải là tệp khác với video đang xử lý');
        const music = await this.content.assetIn(tx, ctx, rest.musicAssetId);
        usableFile(music, music.kind === 'video' ? 'video' : 'audio', 'Nhạc nền');
      }
      let voiceVersion: number | null = null;
      if (rest.voiceItemId) voiceVersion = (await this.voice(tx, ctx, rest.voiceItemId)).version;
      if (rest.subtitleId) await this.subtitle(tx, ctx, rest.subtitleId, assetId);
      if (rest.folderId) await this.content.folderIn(tx, ctx, rest.folderId, 'output');
      // A chosen machine whose Worker is older than what the job asks for would never take it.
      const need = jobFeatures(VIDEO, rest);
      if (targetDeviceId && need.length) {
        const [d] = await tx
          .select({ name: devices.name, capabilities: devices.capabilities })
          .from(devices)
          .where(and(eq(devices.tenantId, ctx.tenantId), eq(devices.id, targetDeviceId)));
        const lacks = d ? need.filter((f) => !d.capabilities.includes(f)) : [];
        if (d && lacks.length)
          throw new ConflictException({
            code: 'MEDIA_WORKER_OUTDATED',
            message: `Worker trên máy "${d.name}" cần cập nhật để ${featureText(lacks)}. ${UPDATE_HINT}`,
          });
      }
      const job = await this.jobs.createIn(
        tx,
        ctx,
        {
          kind: VIDEO,
          title: `Xử lý video: ${asset.title}`.slice(0, 120),
          input: { assetId, ...rest, voiceVersion },
          targetDeviceId,
          maxAttempts: 2,
        },
        { canRunCode: false, internal: true },
      );
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.requested',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: {
          jobId: job.id,
          kind: VIDEO,
          presets: rest.presets,
          logoAssetId: rest.logoAssetId,
          voiceItemId: rest.voiceItemId,
          voiceVersion,
          subtitleId: rest.subtitleId,
          covers: rest.covers.length,
          startSec: rest.startSec,
          endSec: rest.endSec,
          stabilize: rest.stabilize,
          color: rest.color,
          reframe: rest.reframe,
          musicAssetId: rest.musicAssetId,
        },
        ip: ctx.ip,
      });
      return (await this.responses(tx, ctx, [{ row: null, response: job }]))[0]!;
    });
  }

  /**
   * Asks a worker to find the text printed in a video (Sprint 55): old subtitles, a watermark. The
   * areas it finds are a proposal: the person sees them on the video and changes them before a
   * video job covers them.
   */
  findText(ctx: Ctx, assetId: string, raw: FindText): Promise<TextSearchResponse> {
    const { targetDeviceId } = findTextSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableFile(asset, 'video', 'Video gốc');
      const job = await this.jobs.createIn(
        tx,
        ctx,
        {
          kind: FIND_TEXT_KIND,
          title: `Tìm chữ trong video: ${asset.title}`.slice(0, 120),
          input: { assetId },
          targetDeviceId,
          maxAttempts: 2,
        },
        { canRunCode: false, internal: true },
      );
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.text_search.requested',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: { jobId: job.id },
        ip: ctx.ip,
      });
      return textSearch(job);
    });
  }

  /** The latest text search of a video, and the workers that can search. */
  textSearches(ctx: Ctx, assetId: string): Promise<TextSearchesResponse> {
    return this.db.withContext(ctx, async (tx) => {
      await this.content.assetIn(tx, ctx, assetId);
      const [found] = await this.jobs.findByInput(tx, ctx, FIND_TEXT_KIND, 'assetId', assetId, 1);
      const workers = await tx
        .select({ id: devices.id, name: devices.name, lastSeenAt: devices.lastSeenAt })
        .from(devices)
        .where(
          and(
            eq(devices.tenantId, ctx.tenantId),
            eq(devices.status, 'active'),
            isNull(devices.deletedAt),
            sql`${FIND_TEXT_KIND} = ANY(${devices.capabilities})`,
          ),
        );
      const now = Date.now();
      return {
        search: found ? textSearch(found.response) : null,
        workers: workers.map((w) => ({
          id: w.id,
          name: w.name,
          online: !!w.lastSeenAt && now - w.lastSeenAt.getTime() < OFFLINE_AFTER_SEC * 1000,
        })),
      };
    });
  }

  /**
   * Asks a worker to split a video into scenes (Sprint 58, skill vid.analyze): where the picture
   * changes, and one picture of every scene on a sheet. Nothing of the video is changed; a person
   * uses the scenes to choose what to keep.
   */
  analyze(ctx: Ctx, assetId: string, raw: AnalyzeVideo): Promise<VideoAnalysisResponse> {
    const { targetDeviceId } = analyzeVideoSchema.parse(raw);
    return this.db.withContext(ctx, async (tx) => {
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableFile(asset, 'video', 'Video gốc');
      const job = await this.jobs.createIn(
        tx,
        ctx,
        {
          kind: ANALYZE_KIND,
          title: `Chia cảnh video: ${asset.title}`.slice(0, 120),
          input: { assetId },
          targetDeviceId,
          maxAttempts: 2,
        },
        { canRunCode: false, internal: true },
      );
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.media.analysis.requested',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: { jobId: job.id },
        ip: ctx.ip,
      });
      return analysis(job, null);
    });
  }

  /** The latest analysis of a video, and the workers that can analyse. */
  analyses(ctx: Ctx, assetId: string): Promise<VideoAnalysesResponse> {
    return this.db.withContext(ctx, async (tx) => {
      await this.content.assetIn(tx, ctx, assetId);
      const [found] = await this.jobs.findByInput(tx, ctx, ANALYZE_KIND, 'assetId', assetId, 1);
      const workers = await tx
        .select({ id: devices.id, name: devices.name, lastSeenAt: devices.lastSeenAt })
        .from(devices)
        .where(
          and(
            eq(devices.tenantId, ctx.tenantId),
            eq(devices.status, 'active'),
            isNull(devices.deletedAt),
            sql`${ANALYZE_KIND} = ANY(${devices.capabilities})`,
          ),
        );
      const now = Date.now();
      return {
        analysis: found
          ? analysis(
              found.response,
              await this.output(tx, found.response.id, VIDEO_SCENES),
              await this.sceneNotes(tx, found.response.id),
            )
          : null,
        workers: workers.map((w) => ({
          id: w.id,
          name: w.name,
          online: !!w.lastSeenAt && now - w.lastSeenAt.getTime() < OFFLINE_AFTER_SEC * 1000,
        })),
      };
    });
  }

  list(ctx: Ctx, assetId: string): Promise<MediaJobsResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const asset = await this.content.assetIn(tx, ctx, assetId);
      const kind: MediaKind = asset.kind === 'video' ? VIDEO : KIND;
      const found = await this.jobs.findByInput(tx, ctx, kind, 'assetId', assetId, 20);
      const workers = await tx
        .select({ id: devices.id, name: devices.name, lastSeenAt: devices.lastSeenAt })
        .from(devices)
        .where(
          and(
            eq(devices.tenantId, ctx.tenantId),
            eq(devices.status, 'active'),
            isNull(devices.deletedAt),
            sql`${kind} = ANY(${devices.capabilities})`,
          ),
        );
      const now = Date.now();
      return {
        jobs: await this.responses(tx, ctx, found),
        workers: workers.map((w) => ({
          id: w.id,
          name: w.name,
          online: !!w.lastSeenAt && now - w.lastSeenAt.getTime() < OFFLINE_AFTER_SEC * 1000,
        })),
      };
    });
  }

  async cancel(ctx: Ctx, jobId: string): Promise<MediaJobResponse> {
    if (!KINDS.includes((await this.jobs.get(ctx, jobId)).kind)) throw notFound();
    const job = await this.jobs.cancel(ctx, jobId);
    return this.db.withContext(
      ctx,
      async (tx) => (await this.responses(tx, ctx, [{ row: null, response: job }]))[0]!,
    );
  }

  // ---------------------------------------------------------------- worker side (device key)

  /** The image, video, audio or logo of a job, for the worker running it, and nothing else. */
  async agentFile(deviceKey: string | undefined, jobId: string, assetId: string) {
    const { job } = await this.jobs.runningJob(deviceKey, jobId);
    // An edit plan's job (Sprint 52), a transcription (Sprint 53), a text search (Sprint 55) and an
    // analysis (Sprint 58) may read only their one source.
    if (
      job.kind === 'media.ai.image' ||
      job.kind === 'media.transcribe' ||
      job.kind === FIND_TEXT_KIND ||
      job.kind === ANALYZE_KIND
    ) {
      const own = (job.input as { assetId?: string }).assetId;
      // An edit plan may also read the background (Sprint 69) and the logo (Sprint 70) its steps name.
      const scenes =
        job.kind === 'media.ai.image'
          ? editStepAssets((job.input as { steps?: EditStep[] }).steps ?? []).map((a) => a.assetId)
          : [];
      if (assetId !== own && !scenes.includes(assetId)) throw notFound();
      return this.content.assetFile(jobCtx(job), assetId);
    }
    // An assembly (Sprint 61) may read the videos of its parts and its music...
    if (job.kind === ASSEMBLE_KIND) {
      const a = job.input as AssembleInput;
      // ...and its opening and closing pictures (Sprint 103) and logo (Sprint 114).
      const stills = [a.intro?.assetId, a.outro?.assetId, a.logoAssetId ?? undefined];
      if (
        assetId !== a.musicAssetId &&
        !stills.includes(assetId) &&
        !a.clips.some((c) => c.assetId === assetId)
      )
        throw notFound();
      return this.content.assetFile(jobCtx(job), assetId);
    }
    if (!KINDS.includes(job.kind)) throw notFound();
    const input = job.input as MediaInput | VideoInput;
    // A video job may also read its music (Sprint 87).
    const music = job.kind === VIDEO ? (input as VideoInput).musicAssetId : null;
    if (assetId !== input.assetId && assetId !== input.logoAssetId && assetId !== music)
      throw notFound();
    return this.content.assetFile(jobCtx(job), assetId);
  }

  /** The voice-over of a job (the version chosen when it was queued), for its worker. */
  async agentVoice(deviceKey: string | undefined, jobId: string, itemId: string) {
    const { job } = await this.jobs.runningJob(deviceKey, jobId);
    // A video job, or an assembly (Sprint 63), may read its one voice-over.
    if (job.kind !== VIDEO && job.kind !== ASSEMBLE_KIND) throw notFound();
    const input = job.input as Pick<VideoInput, 'voiceItemId' | 'voiceVersion'>;
    if (!input.voiceItemId || itemId !== input.voiceItemId || !input.voiceVersion) throw notFound();
    return this.content.versionFile(jobCtx(job), itemId, input.voiceVersion);
  }

  /**
   * One output image from the worker running the job. It must really be an image; it becomes a
   * new image item with one version. Sending the same size again returns the item made before.
   */
  async agentOutput(
    deviceKey: string | undefined,
    jobId: string,
    preset: OutputName | typeof VIDEO_SCENES | typeof VIDEO_ASSEMBLED,
    rawName: string,
    body: Readable,
  ): Promise<MediaOutputResponse> {
    const { job, device } = await this.jobs.runningJob(deviceKey, jobId);
    if (job.kind === ASSEMBLE_KIND) {
      if (preset !== VIDEO_ASSEMBLED)
        throw bad('MEDIA_PRESET_NOT_IN_JOB', 'Việc này không yêu cầu kết quả đó');
      return this.agentAssembled(job, device, rawName, body);
    }
    if (job.kind === ANALYZE_KIND) {
      if (preset !== VIDEO_SCENES)
        throw bad('MEDIA_PRESET_NOT_IN_JOB', 'Việc này không yêu cầu kết quả đó');
      return this.agentScenes(job, device, rawName, body);
    }
    if (!KINDS.includes(job.kind)) throw notFound();
    if (preset === VIDEO_SCENES || preset === VIDEO_ASSEMBLED)
      throw bad('MEDIA_PRESET_NOT_IN_JOB', 'Việc này không yêu cầu kết quả đó');
    const video = job.kind === VIDEO;
    const input = job.input as MediaInput | VideoInput;
    const asked =
      preset === VIDEO_COVER
        ? video && (input as VideoInput).coverAtSec !== null
        : (input.presets as string[]).includes(preset);
    if (!asked) throw bad('MEDIA_PRESET_NOT_IN_JOB', 'Việc này không yêu cầu kết quả đó');
    const outKind: 'image' | 'video' = video && preset !== VIDEO_COVER ? 'video' : 'image';
    const ctx = jobCtx(job);
    const before = await this.db.withContext(ctx, (tx) => this.output(tx, jobId, preset));
    if (before) return { itemId: before, duplicate: true };

    const file = await this.content.receiveFile(ctx, rawName, body);
    try {
      if (file.type.kind !== outKind)
        throw new HttpException(
          outKind === 'image'
            ? { code: 'MEDIA_OUTPUT_NOT_IMAGE', message: 'Kết quả gửi lên không phải ảnh' }
            : { code: 'MEDIA_OUTPUT_NOT_VIDEO', message: 'Kết quả gửi lên không phải video' },
          415,
        );
      const out = await this.db.withContext(ctx, async (tx) => {
        await this.jobs.lockRunningIn(tx, device, jobId);
        const again = await this.output(tx, jobId, preset);
        if (again) return { itemId: again, duplicate: true };
        const source = await this.content.assetIn(tx, ctx, input.assetId);
        const v = video ? (input as VideoInput) : null;
        const voice = v?.voiceItemId ? await this.voiceSources(tx, ctx, v) : null;
        const label = preset === VIDEO_COVER ? 'Ảnh bìa' : IMAGE_PRESET_INFO[preset].label;
        const info = preset === VIDEO_COVER ? null : IMAGE_PRESET_INFO[preset];
        const folderId = input.folderId
          ? await this.content
              .folderIn(tx, ctx, input.folderId, 'output')
              .then((f) => f.id)
              .catch(() => null)
          : null;
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title:
              `${source.title} · ${video && preset !== VIDEO_COVER ? `Video ${label}` : label}`.slice(
                0,
                200,
              ),
            kind: outKind,
            folderId,
            tags: ['media-worker', preset],
          }),
          null,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: [
            ...new Set([
              input.assetId,
              ...(input.logoAssetId ? [input.logoAssetId] : []),
              // Jobs queued before Sprint 87 have no music.
              ...(v?.musicAssetId ? [v.musicAssetId] : []),
              ...(voice?.sources ?? []),
            ]),
          ],
          workerJobId: jobId,
          note: outputNote(device.name, label, info, input, v, voice?.title ?? null),
        });
        await tx.insert(contentMediaOutputs).values({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          jobId,
          preset,
          itemId: item.id,
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'content.media.output_saved',
          targetType: 'content_item',
          targetId: item.id,
          metadata: {
            jobId,
            kind: job.kind,
            deviceId: device.id,
            preset,
            mime: file.type.mime,
            sizeBytes: file.size,
            sha256: file.sha256,
          },
          ip: null,
        });
        await file.staged.commit();
        return { itemId: item.id, duplicate: false };
      });
      if (out.duplicate) await file.staged.discard();
      return out;
    } catch (e) {
      await file.staged.discard();
      throw e;
    }
  }

  /**
   * The sheet of scene pictures from the worker running an analysis: an image item in draft with
   * the video as its source. Sending it again returns the item made before.
   */
  private async agentScenes(
    job: JobRow,
    device: Awaited<ReturnType<WorkerJobsService['runningJob']>>['device'],
    rawName: string,
    body: Readable,
  ): Promise<MediaOutputResponse> {
    const ctx = jobCtx(job);
    const { assetId } = job.input as { assetId: string };
    const before = await this.db.withContext(ctx, (tx) => this.output(tx, job.id, VIDEO_SCENES));
    if (before) return { itemId: before, duplicate: true };
    const file = await this.content.receiveFile(ctx, rawName, body);
    try {
      if (file.type.kind !== 'image')
        throw new HttpException(
          { code: 'MEDIA_OUTPUT_NOT_IMAGE', message: 'Kết quả gửi lên không phải ảnh' },
          415,
        );
      const out = await this.db.withContext(ctx, async (tx) => {
        await this.jobs.lockRunningIn(tx, device, job.id);
        const again = await this.output(tx, job.id, VIDEO_SCENES);
        if (again) return { itemId: again, duplicate: true };
        const source = await this.content.assetIn(tx, ctx, assetId);
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title: `${source.title} · Bảng cảnh`.slice(0, 200),
            kind: 'image',
            tags: ['media-worker', VIDEO_SCENES],
          }),
          null,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: [assetId],
          workerJobId: job.id,
          note: `Bảng ảnh các cảnh của video, do Worker “${device.name}” làm bằng FFmpeg`,
        });
        await tx.insert(contentMediaOutputs).values({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          jobId: job.id,
          preset: VIDEO_SCENES,
          itemId: item.id,
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'content.media.output_saved',
          targetType: 'content_item',
          targetId: item.id,
          metadata: {
            jobId: job.id,
            kind: job.kind,
            deviceId: device.id,
            preset: VIDEO_SCENES,
            mime: file.type.mime,
            sizeBytes: file.size,
            sha256: file.sha256,
          },
          ip: null,
        });
        await file.staged.commit();
        return { itemId: item.id, duplicate: false };
      });
      if (out.duplicate) await file.staged.discard();
      return out;
    } catch (e) {
      await file.staged.discard();
      throw e;
    }
  }

  /**
   * The video from the worker running an assembly (Sprint 61): a video item in draft whose sources
   * are every video of its parts and its music. Sending it again returns the item made before.
   */
  private async agentAssembled(
    job: JobRow,
    device: Awaited<ReturnType<WorkerJobsService['runningJob']>>['device'],
    rawName: string,
    body: Readable,
  ): Promise<MediaOutputResponse> {
    const ctx = jobCtx(job);
    const input = job.input as AssembleInput;
    const before = await this.db.withContext(ctx, (tx) => this.output(tx, job.id, VIDEO_ASSEMBLED));
    if (before) return { itemId: before, duplicate: true };
    const file = await this.content.receiveFile(ctx, rawName, body);
    try {
      if (file.type.kind !== 'video')
        throw new HttpException(
          { code: 'MEDIA_OUTPUT_NOT_VIDEO', message: 'Kết quả gửi lên không phải video' },
          415,
        );
      const out = await this.db.withContext(ctx, async (tx) => {
        await this.jobs.lockRunningIn(tx, device, job.id);
        const again = await this.output(tx, job.id, VIDEO_ASSEMBLED);
        if (again) return { itemId: again, duplicate: true };
        const first = await this.content.assetIn(tx, ctx, input.clips[0]!.assetId);
        const folderId = input.folderId
          ? await this.content
              .folderIn(tx, ctx, input.folderId, 'output')
              .then((f) => f.id)
              .catch(() => null)
          : null;
        // The voice-over's own sources carry over, so its rights are checked with the video's.
        const voice = input.voiceItemId ? await this.voiceSources(tx, ctx, input) : null;
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title: (input.title ?? `${first.title} · Video dựng`).slice(0, 200),
            kind: 'video',
            folderId,
            tags: ['media-worker', VIDEO_ASSEMBLED],
          }),
          null,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: [
            ...new Set([
              ...input.clips.map((c) => c.assetId),
              ...(input.musicAssetId ? [input.musicAssetId] : []),
              ...(input.intro ? [input.intro.assetId] : []),
              ...(input.outro ? [input.outro.assetId] : []),
              ...(input.logoAssetId ? [input.logoAssetId] : []),
              ...(voice?.sources ?? []),
            ]),
          ],
          workerJobId: job.id,
          note: `Video dựng từ ${input.clips.length} đoạn${input.musicAssetId ? ', có nhạc nền' : ''}${input.clips.some((c) => c.covers.length > 0) ? ', có che chữ cũ' : ''}${input.clips.some((c) => c.subtitleId) ? ', có phụ đề' : ''}${input.intro ? ', có ảnh mở đầu' : ''}${input.outro ? ', có ảnh kết' : ''}${input.logoAssetId ? ', có logo' : ''}${voice ? `, giọng đọc “${voice.title}”` : ''}, do Worker “${device.name}” làm bằng FFmpeg`,
        });
        await tx.insert(contentMediaOutputs).values({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          jobId: job.id,
          preset: VIDEO_ASSEMBLED,
          itemId: item.id,
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'content.media.output_saved',
          targetType: 'content_item',
          targetId: item.id,
          metadata: {
            jobId: job.id,
            kind: job.kind,
            deviceId: device.id,
            preset: VIDEO_ASSEMBLED,
            mime: file.type.mime,
            sizeBytes: file.size,
            sha256: file.sha256,
          },
          ip: null,
        });
        await file.staged.commit();
        return { itemId: item.id, duplicate: false };
      });
      if (out.duplicate) await file.staged.discard();
      return out;
    } catch (e) {
      await file.staged.discard();
      throw e;
    }
  }

  // ---------------------------------------------------------------------------------------------

  /** A voice-over that a video job may use: an audio item with a file, not rejected or archived. */
  async voice(tx: Tx, ctx: Ctx, itemId: string) {
    const item = await this.content.itemIn(tx, ctx, itemId);
    if (item.kind !== 'audio' || item.currentVersion < 1)
      throw bad('MEDIA_VOICE_INVALID', 'Giọng đọc phải là mục âm thanh trong kho thành phẩm');
    if (item.status === 'rejected' || item.status === 'archived')
      throw bad('MEDIA_VOICE_INVALID', `Giọng đọc “${item.title}” đã bị từ chối hoặc lưu trữ`);
    const [version] = await tx
      .select()
      .from(contentItemVersions)
      .where(
        and(
          eq(contentItemVersions.itemId, item.id),
          eq(contentItemVersions.version, item.currentVersion),
        ),
      );
    if (!version?.storageKey || !version.mime?.startsWith('audio/'))
      throw bad('MEDIA_VOICE_INVALID', 'Giọng đọc chưa có tệp âm thanh');
    if ((version.sizeBytes ?? 0) > MEDIA_LIMITS.videoMaxMb * 1024 * 1024)
      throw bad('MEDIA_TOO_LARGE', `Giọng đọc lớn hơn ${MEDIA_LIMITS.videoMaxMb} MB`);
    return version;
  }

  /** Subtitles a video job may print: of this video, ready, with text (Sprint 53). */
  async subtitle(tx: Tx, ctx: Ctx, id: string, assetId: string): Promise<void> {
    const [s] = await tx
      .select({ assetId: contentSubtitles.assetId, status: contentSubtitles.status, cues: contentSubtitles.cues })
      .from(contentSubtitles)
      .where(and(eq(contentSubtitles.tenantId, ctx.tenantId), eq(contentSubtitles.id, id)));
    if (!s || s.assetId !== assetId)
      throw bad('MEDIA_SUBTITLE_INVALID', 'Phụ đề phải là phụ đề của chính video này');
    if (s.status !== 'ready' || s.cues.length === 0)
      throw bad('MEDIA_SUBTITLE_INVALID', 'Phụ đề chưa sẵn sàng hoặc chưa có dòng nào');
  }

  /** The voice-over's title and the sources of the version used, so rights carry over. */
  private async voiceSources(
    tx: Tx,
    ctx: Ctx,
    input: Pick<VideoInput, 'voiceItemId' | 'voiceVersion'>,
  ) {
    const item = await this.content.itemIn(tx, ctx, input.voiceItemId!);
    const [version] = await tx
      .select({ sources: contentItemVersions.sourceAssetIds })
      .from(contentItemVersions)
      .where(
        and(
          eq(contentItemVersions.itemId, item.id),
          eq(contentItemVersions.version, input.voiceVersion ?? item.currentVersion),
        ),
      );
    return { title: item.title, sources: version?.sources ?? [] };
  }

  /** What the AI wrote about the scenes of an analysis, if it was asked (Sprint 59). */
  private async sceneNotes(tx: Tx, jobId: string): Promise<VideoAnalysisResponse['notes']> {
    const [n] = await tx.select().from(contentSceneNotes).where(eq(contentSceneNotes.jobId, jobId));
    return n
      ? { scenes: n.scenes, summary: n.summary, model: n.model, at: n.updatedAt.toISOString() }
      : null;
  }

  private async output(tx: Tx, jobId: string, preset: string): Promise<string | null> {
    const [o] = await tx
      .select({ itemId: contentMediaOutputs.itemId })
      .from(contentMediaOutputs)
      .where(and(eq(contentMediaOutputs.jobId, jobId), eq(contentMediaOutputs.preset, preset)));
    return o?.itemId ?? null;
  }

  private async responses(
    tx: Tx,
    ctx: Ctx,
    jobs: { row: JobRow | null; response: WorkerJobResponse }[],
  ): Promise<MediaJobResponse[]> {
    if (jobs.length === 0) return [];
    const ids = jobs.map((j) => j.response.id);
    const outputs = await tx
      .select({
        jobId: contentMediaOutputs.jobId,
        preset: contentMediaOutputs.preset,
        itemId: contentItems.id,
        title: contentItems.title,
        status: contentItems.status,
      })
      .from(contentMediaOutputs)
      .innerJoin(contentItems, eq(contentItems.id, contentMediaOutputs.itemId))
      .where(
        and(
          eq(contentMediaOutputs.tenantId, ctx.tenantId),
          inArray(contentMediaOutputs.jobId, ids),
        ),
      );
    const creators = [...new Set(jobs.map((j) => j.row?.createdBy ?? ctx.userId))];
    const people = await tx
      .select({ id: users.id, name: users.displayName })
      .from(users)
      .where(inArray(users.id, creators));
    const name = new Map(people.map((p) => [p.id, p.name]));
    const order = (p: string) => (p === VIDEO_COVER ? 99 : IMAGE_PRESETS.indexOf(p as ImagePreset));
    // A waiting job that asks for something no Worker here understands yet says so.
    const waiting = jobs.filter(
      (j) => j.response.status === 'queued' && jobFeatures(j.response.kind, j.response.input).length,
    );
    const workers = waiting.length
      ? await tx
          .select({ id: devices.id, capabilities: devices.capabilities })
          .from(devices)
          .where(
            and(
              eq(devices.tenantId, ctx.tenantId),
              eq(devices.status, 'active'),
              isNull(devices.deletedAt),
              sql`${VIDEO} = ANY(${devices.capabilities})`,
            ),
          )
      : [];
    const waitingNote = (j: WorkerJobResponse) => {
      const need = jobFeatures(j.kind, j.input);
      if (j.status !== 'queued' || !need.length) return null;
      const able = workers.filter((w) => !j.targetDeviceId || w.id === j.targetDeviceId);
      if (!able.length || able.some((w) => need.every((f) => w.capabilities.includes(f))))
        return null;
      const lacks = need.filter((f) => !able.some((w) => w.capabilities.includes(f)));
      return `Worker cần cập nhật để ${featureText(lacks.length ? lacks : need)}. ${UPDATE_HINT}`;
    };
    return jobs.map(({ row, response: j }) => {
      const input = j.input as MediaInput | VideoInput;
      const video = j.kind === VIDEO;
      return {
        id: j.id,
        kind: video ? VIDEO : KIND,
        title: j.title,
        status: j.status,
        progress: j.progress,
        progressNote: j.progressNote,
        presets: input.presets,
        logoAssetId: input.logoAssetId ?? null,
        voiceItemId: ('voiceItemId' in input ? input.voiceItemId : null) ?? null,
        deviceName: j.deviceName,
        errorMessage: j.errorMessage,
        waitingNote: waitingNote(j),
        cancelRequested: j.cancelRequested,
        createdByName: name.get(row?.createdBy ?? ctx.userId) ?? '',
        createdAt: j.createdAt,
        finishedAt: j.finishedAt,
        outputs: outputs
          .filter((o) => o.jobId === j.id)
          .sort((a, b) => order(a.preset) - order(b.preset))
          .map((o) => ({
            preset: o.preset as OutputName,
            kind: video && o.preset !== VIDEO_COVER ? ('video' as const) : ('image' as const),
            itemId: o.itemId,
            title: o.title,
            status: o.status,
          })),
      };
    });
  }
}

const notFound = () =>
  new NotFoundException({ code: 'CONTENT_NOT_FOUND', message: 'Không tìm thấy việc xử lý ảnh' });

/** The version note: who made it, which size, and what was added. */
function outputNote(
  deviceName: string,
  label: string,
  info: { width: number | null; height: number | null } | null,
  input: MediaInput | VideoInput,
  video: VideoInput | null,
  voiceTitle: string | null,
): string {
  const parts = [`${label}${info?.width ? ` ${info.width}×${info.height}` : ''}`];
  if (video) {
    if (video.startSec > 0 || video.endSec !== null)
      parts.push(
        `cắt ${clock(video.startSec)}–${video.endSec === null ? 'hết' : clock(video.endSec)}`,
      );
    if (voiceTitle)
      parts.push(
        `giọng đọc “${voiceTitle}” (${video.voiceMix === 'replace' ? 'thay tiếng gốc' : 'trộn tiếng gốc'})`,
      );
    // Jobs queued before Sprint 54 have no covers.
    const covers = (video.covers as VideoInput['covers'] | undefined)?.length ?? 0;
    if (covers) parts.push(`che ${covers} vùng`);
    if (video.subtitleId) parts.push('in phụ đề');
    if (video.denoise) parts.push('giảm nhiễu');
    if (video.sharpen) parts.push('tăng nét');
    // Jobs queued before Sprint 65 have neither.
    if (video.stabilize) parts.push('chống rung');
    // Jobs queued before Sprint 68 have no reframe.
    if (video.reframe) parts.push('khung hình bám theo chủ thể');
    // Jobs queued before Sprint 87 have no music.
    if (video.musicAssetId) parts.push('có nhạc nền');
    if (video.color && video.color !== 'none')
      parts.push(`màu ${VIDEO_COLOR_LABEL[video.color].split(' (')[0]!.toLowerCase()}`);
  }
  if (input.logoAssetId) parts.push('gắn logo');
  return `Media Worker ${deviceName}: ${parts.join(', ')}`;
}

const clock = (sec: number) => {
  const s = Math.floor(sec);
  const t = `${Math.floor((s % 3600) / 60)}:${String(s % 60).padStart(2, '0')}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${t.padStart(5, '0')}` : t;
};

/** An image file of the library that may be used for new content. */
export function usableImage(a: AssetRow, what: string): void {
  usableFile(a, 'image', what);
}

/** A file of the library, of that kind, that may be used for new content. */
export function usableFile(a: AssetRow, kind: 'image' | 'video' | 'audio', what: string): void {
  if (a.kind !== kind || !a.storageKey)
    throw kind === 'image'
      ? bad('MEDIA_NOT_IMAGE', `${what} phải là ảnh đã tải lên kho nội dung gốc`)
      : kind === 'audio'
        ? bad('MEDIA_NOT_AUDIO', `${what} phải là tệp âm thanh đã tải lên kho nội dung gốc`)
        : bad('MEDIA_NOT_VIDEO', `${what} phải là video đã tải lên kho nội dung gốc`);
  if (a.archivedAt)
    throw new ConflictException({ code: 'CONTENT_STATE', message: `${what} đã được lưu trữ` });
  if (a.rightsStatus === 'restricted')
    throw bad('MEDIA_RIGHTS_RESTRICTED', `${what} “${a.title}” được đánh dấu Không được dùng`);
  const maxMb = kind === 'image' ? MEDIA_LIMITS.imageMaxMb : MEDIA_LIMITS.videoMaxMb;
  if ((a.sizeBytes ?? 0) > maxMb * 1024 * 1024)
    throw bad('MEDIA_TOO_LARGE', `${what} lớn hơn ${maxMb} MB`);
}
