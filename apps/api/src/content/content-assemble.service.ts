import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { schema } from '@maris/db';
import {
  ASSEMBLE_LIMITS,
  assembleVariantsSchema,
  assembleVideoSchema,
  assemblyVariants,
  jobFeatures,
  OFFLINE_AFTER_SEC,
  VIDEO_ASSEMBLED,
  WORKER_FEATURE_LABEL,
  workerJobInputSchemas,
  type AssembleVariants,
  type AssembleVideo,
  type AssembliesResponse,
  type AssemblyVariantsResponse,
  type AssemblyResponse,
  type WorkerJobResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { WorkerJobsService } from '../devices/worker-jobs.service';
import { ContentMediaService, usableFile } from './content-media.service';
import { ContentService } from './content.service';

const { contentAssets, contentItems, contentMediaOutputs, devices } = schema;
const KIND = 'media.assemble';
/** An assembly as asked, without the machine it is meant for. */
type AssembleInput = Omit<z.output<typeof assembleVideoSchema>, 'targetDeviceId'>;
const notFound = () =>
  new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy việc dựng video' });

/**
 * Assembling a video on a Media Worker (Sprint 61, skill vid.assemble of the Media AI design).
 * Parts of one or several videos of the library are laid end to end, with an audio of the library
 * (or the sound of a video) as music under them. MARIS checks every video and the music (kind, rights, archive) and queues a
 * media.assemble job; the worker that takes it may fetch only those files, and the video it sends
 * back becomes one video item in draft, traced to all of them, for a person to approve.
 */
@Injectable()
export class ContentAssembleService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly content: ContentService,
    private readonly jobs: WorkerJobsService,
    private readonly media: ContentMediaService,
  ) {}

  assemble(ctx: Ctx, raw: AssembleVideo): Promise<AssemblyResponse> {
    const { targetDeviceId, ...input } = assembleVideoSchema.parse(raw);
    this.longEnough(input);
    return this.db.withContext(ctx, async (tx) => {
      const job = await this.queue(tx, ctx, input, targetDeviceId, null);
      return (await this.responses(tx, ctx, [job]))[0]!;
    });
  }

  /**
   * Several variants of one assembly (Sprint 66, skill vid.variants): every combination of the
   * openings, end texts and voices asked for is queued as its own assembly, all of them or none.
   */
  variants(ctx: Ctx, raw: AssembleVariants): Promise<AssemblyVariantsResponse> {
    const made = assemblyVariants(assembleVariantsSchema.parse(raw));
    if (typeof made === 'string')
      throw new BadRequestException({ code: 'ASSEMBLE_VARIANTS_INVALID', message: made });
    for (const v of made) this.longEnough(v.video);
    return this.db.withContext(ctx, async (tx) => {
      // Every variant carries the name of the assembly as asked, then its own number.
      const name =
        made[0]!.video.title ?? (await this.content.assetIn(tx, ctx, raw.clips[0]!.assetId)).title;
      const jobs: WorkerJobResponse[] = [];
      for (const [i, v] of made.entries()) {
        const { targetDeviceId, ...input } = v.video;
        const tail = ` · Biến thể ${i + 1}`;
        jobs.push(
          await this.queue(
            tx,
            ctx,
            { ...input, title: `${name.slice(0, 160 - tail.length)}${tail}` },
            targetDeviceId,
            {
              variant: i + 1,
              variants: made.length,
              opening: v.opening === null ? null : v.opening + 1,
              endText: v.endText,
            },
          ),
        );
      }
      return { assemblies: await this.responses(tx, ctx, jobs) };
    });
  }

  /** A part fades in and out, so with a fade it is at least twice the fade long. */
  private longEnough(input: Pick<AssembleInput, 'transition' | 'clips'>): void {
    const least = ASSEMBLE_LIMITS.transitionSec * 2;
    if (input.transition !== 'fade' || input.clips.length < 2) return;
    const short = input.clips.findIndex((c) => c.endSec !== null && c.endSec - c.startSec < least);
    if (short >= 0)
      throw new BadRequestException({
        code: 'ASSEMBLE_PART_TOO_SHORT',
        message: `Đoạn ${short + 1} cần dài ít nhất ${least} giây để làm hiệu ứng chuyển cảnh`,
      });
  }

  /** Checks what one assembly is made from and queues its job, with the audit entry. */
  private async queue(
    tx: Tx,
    ctx: Ctx,
    input: AssembleInput,
    targetDeviceId: string | null,
    variant: Record<string, unknown> | null,
  ): Promise<WorkerJobResponse> {
    const titles = new Map<string, string>();
    for (const [i, c] of input.clips.entries()) {
      if (titles.has(c.assetId)) continue;
      const asset = await this.content.assetIn(tx, ctx, c.assetId);
      usableFile(asset, 'video', `Video của đoạn ${i + 1}`);
      titles.set(c.assetId, asset.title);
    }
    // The opening and closing pictures (Sprint 103) are pictures of the library, free to use.
    if (input.intro)
      usableFile(await this.content.assetIn(tx, ctx, input.intro.assetId), 'image', 'Ảnh mở đầu');
    if (input.outro)
      usableFile(await this.content.assetIn(tx, ctx, input.outro.assetId), 'image', 'Ảnh kết');
    // The owner's logo (Sprint 114) is a picture of the library too.
    if (input.logoAssetId)
      usableFile(await this.content.assetIn(tx, ctx, input.logoAssetId), 'image', 'Logo');
    // A part's subtitles are those of its own video, ready and with lines.
    for (const c of input.clips)
      if (c.subtitleId) await this.media.subtitle(tx, ctx, c.subtitleId, c.assetId);
    if (input.musicAssetId) {
      // Music is often kept as an .mp4: a video of the library may be the music, for its sound.
      const music = await this.content.assetIn(tx, ctx, input.musicAssetId);
      usableFile(music, music.kind === 'video' ? 'video' : 'audio', 'Nhạc nền');
    }
    // The voice-over is an audio item of the output library; its version is fixed now.
    const voiceVersion = input.voiceItemId
      ? (await this.media.voice(tx, ctx, input.voiceItemId)).version
      : null;
    if (input.folderId) await this.content.folderIn(tx, ctx, input.folderId, 'output');
    const first = titles.get(input.clips[0]!.assetId)!;
    const job = await this.jobs.createIn(
      tx,
      ctx,
      {
        kind: KIND,
        title: `Dựng video: ${input.title ?? first}`.slice(0, 120),
        input: { ...input, voiceVersion },
        targetDeviceId,
        maxAttempts: 2,
      },
      { canRunCode: false, internal: true },
    );
    // The audit entry is on the first video; the others are named in it.
    await this.audit.append(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: 'content.media.requested',
      targetType: 'content_asset',
      targetId: input.clips[0]!.assetId,
      metadata: {
        jobId: job.id,
        kind: KIND,
        clips: input.clips,
        preset: input.preset,
        musicAssetId: input.musicAssetId,
        voiceItemId: input.voiceItemId,
        voiceVersion,
        voiceStartSec: input.voiceStartSec,
        transition: input.transition,
        texts: input.texts.map((t) => t.text),
        intro: input.intro,
        outro: input.outro,
        captionAt: input.captionAt,
        logoAssetId: input.logoAssetId,
        ...(variant ?? {}),
      },
      ip: ctx.ip,
    });
    return job;
  }

  /** The latest assemblies, and the workers that can assemble. */
  list(ctx: Ctx): Promise<AssembliesResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const found = await this.jobs.findByKind(tx, ctx, KIND, 10);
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
        assemblies: await this.responses(
          tx,
          ctx,
          found.map((f) => f.response),
        ),
        workers: workers.map((w) => ({
          id: w.id,
          name: w.name,
          online: !!w.lastSeenAt && now - w.lastSeenAt.getTime() < OFFLINE_AFTER_SEC * 1000,
        })),
      };
    });
  }

  async cancel(ctx: Ctx, jobId: string): Promise<AssemblyResponse> {
    if ((await this.jobs.get(ctx, jobId)).kind !== KIND) throw notFound();
    const job = await this.jobs.cancel(ctx, jobId);
    return this.db.withContext(ctx, async (tx) => (await this.responses(tx, ctx, [job]))[0]!);
  }

  private async responses(
    tx: Tx,
    ctx: Ctx,
    jobs: WorkerJobResponse[],
  ): Promise<AssemblyResponse[]> {
    if (jobs.length === 0) return [];
    const inputs = jobs.map((j) => workerJobInputSchemas[KIND].safeParse(j.input));
    const assetIds = [
      ...new Set(inputs.flatMap((i) => (i.success ? i.data.clips.map((c) => c.assetId) : []))),
    ];
    const titles = new Map(
      assetIds.length
        ? (
            await tx
              .select({ id: contentAssets.id, title: contentAssets.title })
              .from(contentAssets)
              .where(
                and(eq(contentAssets.tenantId, ctx.tenantId), inArray(contentAssets.id, assetIds)),
              )
          ).map((a) => [a.id, a.title])
        : [],
    );
    const outputs = new Map(
      (
        await tx
          .select({
            jobId: contentMediaOutputs.jobId,
            itemId: contentItems.id,
            title: contentItems.title,
            status: contentItems.status,
          })
          .from(contentMediaOutputs)
          .innerJoin(contentItems, eq(contentItems.id, contentMediaOutputs.itemId))
          .where(
            and(
              eq(contentMediaOutputs.tenantId, ctx.tenantId),
              eq(contentMediaOutputs.preset, VIDEO_ASSEMBLED),
              inArray(
                contentMediaOutputs.jobId,
                jobs.map((j) => j.id),
              ),
            ),
          )
      ).map((o) => [o.jobId, { itemId: o.itemId, title: o.title, status: o.status }]),
    );
    // A waiting assembly that asks for something no Worker here knows yet says so.
    const waiting = jobs.some((j) => j.status === 'queued' && jobFeatures(j.kind, j.input).length);
    const able = waiting
      ? await tx
          .select({ id: devices.id, capabilities: devices.capabilities })
          .from(devices)
          .where(
            and(
              eq(devices.tenantId, ctx.tenantId),
              eq(devices.status, 'active'),
              isNull(devices.deletedAt),
              sql`${KIND} = ANY(${devices.capabilities})`,
            ),
          )
      : [];
    const waitingNote = (j: WorkerJobResponse) => {
      const need = jobFeatures(j.kind, j.input);
      if (j.status !== 'queued' || !need.length) return null;
      const can = able.filter((w) => !j.targetDeviceId || w.id === j.targetDeviceId);
      if (!can.length || can.some((w) => need.every((f) => w.capabilities.includes(f))))
        return null;
      const lacks = need.filter((f) => !can.some((w) => w.capabilities.includes(f)));
      return `Worker cần cập nhật để ${(lacks.length ? lacks : need).map((f) => WORKER_FEATURE_LABEL[f]).join(', ')}. Trên máy đó: cập nhật MARIS (git pull, pnpm install, pnpm build) rồi chạy lại Worker.`;
    };
    return jobs.map((j, i) => {
      const input = inputs[i]!.success ? inputs[i]!.data : null;
      return {
        id: j.id,
        title: j.title,
        status: j.status,
        progress: j.progress,
        progressNote: j.progressNote,
        deviceName: j.deviceName,
        errorMessage: j.errorMessage,
        cancelRequested: j.cancelRequested,
        createdAt: j.createdAt,
        finishedAt: j.finishedAt,
        clips: (input?.clips ?? []).map((c) => ({
          assetId: c.assetId,
          title: titles.get(c.assetId) ?? null,
          startSec: c.startSec,
          endSec: c.endSec,
        })),
        musicAssetId: input?.musicAssetId ?? null,
        voiceItemId: input?.voiceItemId ?? null,
        transition: input?.transition ?? 'none',
        texts: input?.texts.length ?? 0,
        intro: input?.intro ?? null,
        outro: input?.outro ?? null,
        waitingNote: waitingNote(j),
        output: outputs.get(j.id) ?? null,
      };
    });
  }
}
