import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import { schema, uuidv7 } from '@maris/db';
import { and, eq } from 'drizzle-orm';
import {
  LOGO_POSITION_LABEL,
  VISUAL_ASSEMBLED_RULES,
  visualAssembledPrompt,
  COVER_REVIEW_LIMITS,
  COVER_REVIEW_RULES,
  coverReviewPrompt,
  parseCoverReview,
  parseVisualCheck,
  type CoverReviewArea,
  type CoverReviewResponse,
  VISUAL_CHECK_LIMITS,
  VIDEO_CHECK_LIMITS,
  VISUAL_CHECK_RULES,
  VISUAL_VIDEO_RULES,
  visualCheckPrompt,
  visualVideoPrompt,
  type ItemDetailResponse,
} from '@maris/contracts';
import type { ChatImage, ChatTurn } from '../ai/adapters';
import { AiProvidersService } from '../ai/ai-providers.service';
import { AiRouterService, type Candidate, type ProviderRow, type RouteResult } from '../ai/ai-router.service';
import { orderCandidates, type Ctx } from '../ai/chat.service';
import { ControlService, estopKey } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { applyRegistry, ModelsService } from '../ai/models.service';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mediaInfo } from '../files/media-info';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { ContentService } from './content.service';

const { aiProviderCalls, contentVisualChecks, workerJobs } = schema;
const bad = (code: string, message: string) => new BadRequestException({ code, message });
const SENDABLE = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_BYTES = VISUAL_CHECK_LIMITS.maxImageMb * 1024 * 1024;

/**
 * An AI that looks at pictures compares an image item with the image it was made from (Sprint 76,
 * skill qa.visual): it is shown both and lists what a reviewer must see before the item is used,
 * such as a changed product, wrong text or a drawing fault. The call goes through the Emergency
 * Stop, the Cost Governor and the AI Router like any other AI call and is recorded with them. What
 * it finds is kept for that version of the item and shown as warnings with the automatic quality
 * checks; it never approves or rejects anything.
 */
@Injectable()
export class ContentVisualCheckService {
  private readonly logger = new Logger('ContentVisualCheck');

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly providers: AiProvidersService,
    private readonly models: ModelsService,
    private readonly governor: CostGovernorService,
    private readonly router: AiRouterService,
    private readonly control: ControlService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
  ) {}

  async check(ctx: Ctx, itemId: string): Promise<ItemDetailResponse> {
    const prepared = await this.prepare(ctx, itemId, 'image');
    const images = [
      await read(this.content.assetFile(ctx, prepared.source.id), prepared.source.mime),
      await read(this.content.versionFile(ctx, itemId, prepared.version), prepared.mime),
    ];
    return this.compare(ctx, itemId, prepared, [
      { role: 'system', content: VISUAL_CHECK_RULES },
      { role: 'user', content: visualCheckPrompt(prepared.note), images },
    ]);
  }

  /**
   * The same for a video item (Sprint 78): the AI is shown the source image and one sheet of
   * frames of the video. The API has no FFmpeg, so the reviewer's browser, which plays the video
   * anyway, takes the frames and sends the sheet; that is said in the audit record. The findings
   * are warnings only, like those of an image.
   */
  async checkVideo(
    ctx: Ctx,
    itemId: string,
    times: number[],
    body: Readable,
  ): Promise<ItemDetailResponse> {
    const prepared = await this.prepare(ctx, itemId, 'video');
    const sheet = await readSheet(body, VIDEO_CHECK_LIMITS);
    const frames = { mime: 'image/jpeg', data: sheet.toString('base64') };
    const more = {
      mode: prepared.assembled ? 'assembled' : 'source',
      frames: times,
      framesFrom: 'browser',
      sheetSha256: createHash('sha256').update(sheet).digest('hex'),
    };
    // A video assembled from other videos (Sprint 116) has no image to compare with: the AI checks
    // its frames alone, told which lines and logo were put on it.
    if (prepared.assembled)
      return this.compare(
        ctx,
        itemId,
        prepared,
        [
          { role: 'system', content: VISUAL_ASSEMBLED_RULES },
          {
            role: 'user',
            content: visualAssembledPrompt({ note: prepared.note, times, ...prepared.assembled }),
            images: [frames],
          },
        ],
        more,
      );
    const images = [
      await read(this.content.assetFile(ctx, prepared.source.id), prepared.source.mime),
      frames,
    ];
    return this.compare(
      ctx,
      itemId,
      prepared,
      [
        { role: 'system', content: VISUAL_VIDEO_RULES },
        { role: 'user', content: visualVideoPrompt(prepared.note, times), images },
      ],
      more,
    );
  }

  private prepare(ctx: Ctx, itemId: string, kind: 'image' | 'video') {
    return this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const { item, version } = await this.content.itemWithVersion(tx, ctx, itemId);
      if (item.status === 'archived')
        throw new ConflictException({
          code: 'CONTENT_STATE',
          message: 'Thành phẩm đã được lưu trữ',
        });
      if (kind === 'video') {
        if (item.kind !== 'video' || !version?.storageKey || !version.mime?.startsWith('video/'))
          throw bad('VISUAL_NOT_VIDEO', 'Thành phẩm này không phải video có tệp');
      } else if (item.kind !== 'image' || !version?.storageKey || !SENDABLE.has(version.mime ?? ''))
        throw bad('VISUAL_NOT_IMAGE', 'Chỉ so được thành phẩm là ảnh PNG, JPEG hoặc WebP');
      if (kind === 'image' && (version.sizeBytes ?? 0) > MAX_BYTES)
        throw bad(
          'VISUAL_TOO_LARGE',
          `Ảnh lớn hơn ${VISUAL_CHECK_LIMITS.maxImageMb} MB nên không gửi cho AI được`,
        );
      // The first source that is an image the AI can read is the one compared with. A video made
      // from other videos (Sprint 116) is checked on its own: its first video stands as the source.
      let source: { id: string; title: string; mime: string } | null = null;
      let assembled: Awaited<ReturnType<ContentVisualCheckService['assembledLook']>> | null = null;
      for (const id of version.sourceAssetIds) {
        const a = await this.content.assetIn(tx, ctx, id);
        if (kind === 'video' && a.storageKey && a.mime?.startsWith('video/')) {
          source = { id: a.id, title: a.title, mime: a.mime };
          assembled = await this.assembledLook(tx, version.workerJobId);
          break;
        }
      }
      if (!source)
        for (const id of version.sourceAssetIds) {
          const a = await this.content.assetIn(tx, ctx, id);
          if (a.storageKey && SENDABLE.has(a.mime ?? '') && (a.sizeBytes ?? 0) <= MAX_BYTES) {
            source = { id: a.id, title: a.title, mime: a.mime! };
            break;
          }
        }
      if (!source)
        throw bad(
          'VISUAL_NO_SOURCE',
          'Thành phẩm này không có ảnh gốc trong kho để so (hoặc ảnh gốc quá lớn)',
        );
      const candidates = await this.lookers(tx, ctx);
      return {
        version: version.version,
        mime: version.mime!,
        note: version.note ?? '',
        source,
        assembled,
        candidates,
      };
    });
  }

  /**
   * The new lines and the logo the assembly job put on a video (Sprint 116), for the AI to tell
   * them from old text; nothing when the video was not made by an assembly job.
   */
  private async assembledLook(
    tx: Parameters<Parameters<DbService['withContext']>[1]>[0],
    jobId: string | null,
  ): Promise<{
    known: boolean;
    lines: string[];
    subtitles: boolean;
    logo: { at: string; sizePct: number } | null;
  }> {
    const none = { known: false, lines: [], subtitles: false, logo: null };
    if (!jobId) return none;
    const [job] = await tx
      .select({ input: workerJobs.input })
      .from(workerJobs)
      .where(and(eq(workerJobs.id, jobId), eq(workerJobs.kind, 'media.assemble')));
    if (!job) return none;
    const input = job.input as {
      clips?: { caption?: unknown; subtitleId?: unknown }[];
      logoAssetId?: unknown;
      logo?: { position?: keyof typeof LOGO_POSITION_LABEL; sizePct?: number };
    };
    const lines = (input.clips ?? [])
      .map((c) => (typeof c?.caption === 'string' ? c.caption : ''))
      .filter((l) => l.trim());
    const logo =
      typeof input.logoAssetId === 'string'
        ? {
            at: LOGO_POSITION_LABEL[input.logo?.position ?? 'top-left'] ?? 'Góc trên trái',
            sizePct: Number(input.logo?.sizePct) || 22,
          }
        : null;
    const subtitles = (input.clips ?? []).some((c) => typeof c?.subtitleId === 'string');
    return { known: true, lines, subtitles, logo };
  }

  /** The providers that may look at pictures, a model marked "vision" first; refuses when none. */
  private async lookers(tx: Parameters<Parameters<DbService['withContext']>[1]>[0], ctx: Ctx) {
    const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
    const candidates = await this.governor.filter(
      tx,
      ctx.tenantId,
      // A model marked "vision" in the Model Registry is preferred to the provider's default
      // model: small models miss small marks.
      applyRegistry(
        orderCandidates(rows, null, null),
        await this.models.rows(tx, ctx.tenantId),
        'vision',
      ),
    );
    if (!candidates.length)
      throw new ConflictException({
        code: 'NO_PROVIDER',
        message: 'Chưa có AI Provider nào đang bật',
      });
    return candidates;
  }

  /** Asks the providers in turn, stopping on the Emergency Stop or after the time limit. */
  private async ask(ctx: Ctx, candidates: Candidate[], messages: ChatTurn[]) {
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), VISUAL_CHECK_LIMITS.timeoutSec * 1000);
    try {
      return await this.router.route({
        candidates,
        messages,
        signal: abort.signal,
        emit: () => undefined,
        resolveKey: (p: ProviderRow) =>
          p.secretRef
            ? this.db.withContext(ctx, (tx) => this.vault.resolve(tx, ctx.tenantId, p.secretRef!))
            : Promise.resolve(null),
      });
    } finally {
      clearTimeout(timer);
      unwatch();
    }
  }

  /**
   * Which areas of a video to cover (Sprint 98): the AI is shown one sheet with a frame for each
   * area the text search found, the area outlined and numbered, and says for each whether it is
   * old text laid over the video (cover) or text of the scene, such as a label on a product (keep).
   * The browser takes the frames, as for a video check. Nothing is kept but the call record and
   * the audit record: the page applies the verdicts, and the person can change them.
   */
  async reviewCovers(
    ctx: Ctx,
    assetId: string,
    areas: CoverReviewArea[],
    body: Readable,
  ): Promise<CoverReviewResponse> {
    const candidates = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const asset = await this.content.assetIn(tx, ctx, assetId);
      if (!asset.storageKey || !asset.mime?.startsWith('video/'))
        throw bad('COVER_REVIEW_NOT_VIDEO', 'Tệp này không phải video');
      return this.lookers(tx, ctx);
    });
    const sheet = await readSheet(body, COVER_REVIEW_LIMITS);
    const routed = await this.ask(ctx, candidates, [
      { role: 'system', content: COVER_REVIEW_RULES },
      {
        role: 'user',
        content: coverReviewPrompt(areas),
        images: [{ mime: 'image/jpeg', data: sheet.toString('base64') }],
      },
    ]);
    let verdicts: CoverReviewResponse['areas'] | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        verdicts = parseCoverReview(routed.content, areas.length);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    await this.db.withContext(ctx, async (tx) => {
      await this.record(tx, ctx, null, routed);
      if (!verdicts) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.asset.covers_reviewed',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: {
          areas: areas.length,
          cover: verdicts.map((v) => v.cover),
          framesFrom: 'browser',
          sheetSha256: createHash('sha256').update(sheet).digest('hex'),
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });
    if (!verdicts)
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'COVER_REVIEW_UNREADABLE' : 'COVER_REVIEW_FAILED',
          message: `AI chưa xem được các vùng che: ${problem}`,
        },
        502,
      );
    return { areas: verdicts, model: routed.model ?? '' };
  }

  /** The calls made to providers, and what they spent, for the Cost Governor. */
  private async record(
    tx: Parameters<Parameters<DbService['withContext']>[1]>[0],
    ctx: Ctx,
    itemId: string | null,
    routed: RouteResult,
  ) {
    if (!routed.calls.length) return;
    await tx.insert(aiProviderCalls).values(
      routed.calls.map((c) => ({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        contentItemId: itemId,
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
  }

  /** Asks the AI, records the call, and keeps what it found for that version of the item. */
  private async compare(
    ctx: Ctx,
    itemId: string,
    prepared: Awaited<ReturnType<ContentVisualCheckService['prepare']>>,
    messages: ChatTurn[],
    more: Record<string, unknown> = {},
  ): Promise<ItemDetailResponse> {
    const routed = await this.ask(ctx, prepared.candidates, messages);

    let found: ReturnType<typeof parseVisualCheck> | null = null;
    let problem: string | null = null;
    if (routed.status === 'complete')
      try {
        found = parseVisualCheck(routed.content);
      } catch (e) {
        problem = (e as Error).message;
      }
    else problem = routed.errorMessage ?? 'AI không trả lời';

    await this.db.withContext(ctx, async (tx) => {
      await this.record(tx, ctx, itemId, routed);
      if (!found) return;
      const row = {
        sourceAssetId: prepared.source.id,
        verdict: found.verdict,
        findings: found.findings,
        summary: found.summary,
        providerId: routed.provider?.id ?? null,
        model: routed.model ?? '',
        createdBy: ctx.userId,
        updatedAt: new Date(),
      };
      await tx
        .insert(contentVisualChecks)
        .values({ itemId, version: prepared.version, tenantId: ctx.tenantId, ...row })
        .onConflictDoUpdate({
          target: [contentVisualChecks.itemId, contentVisualChecks.version],
          set: row,
        });
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.item.visual_checked',
        targetType: 'content_item',
        targetId: itemId,
        metadata: {
          version: prepared.version,
          mode: 'source',
          sourceAssetId: prepared.source.id,
          verdict: found.verdict,
          findings: found.findings.map((f) => f.kind),
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
          ...more,
        },
        ip: ctx.ip,
      });
    });

    if (!found) {
      this.logger.warn(
        `visual check of item ${itemId} failed: ${routed.errorCode ?? 'UNREADABLE'}`,
      );
      throw new HttpException(
        {
          code: routed.status === 'complete' ? 'VISUAL_AI_UNREADABLE' : 'VISUAL_AI_FAILED',
          message: `AI chưa so được: ${problem}`,
        },
        502,
      );
    }
    return this.content.getItem(ctx, itemId);
  }
}

async function read(
  file: Promise<{ stream: NodeJS.ReadableStream }>,
  mime: string,
): Promise<ChatImage> {
  const chunks: Buffer[] = [];
  for await (const c of (await file).stream) chunks.push(c as Buffer);
  return { mime, data: Buffer.concat(chunks).toString('base64') };
}

/** A JPEG sheet of frames sent by the browser, checked for its size and kind. */
async function readSheet(
  body: Readable,
  limits: { maxSheetMb: number; minSidePx: number },
): Promise<Buffer> {
  const max = limits.maxSheetMb * 1024 * 1024;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of body) {
    size += (c as Buffer).length;
    if (size > max)
      throw bad('VISUAL_FRAMES_INVALID', `Bảng khung hình lớn hơn ${limits.maxSheetMb} MB`);
    chunks.push(c as Buffer);
  }
  const sheet = Buffer.concat(chunks);
  const info = mediaInfo(sheet.subarray(0, 64 * 1024), 'image/jpeg');
  if (
    sheet.length < 4 ||
    sheet[0] !== 0xff ||
    sheet[1] !== 0xd8 ||
    !info?.width ||
    !info.height ||
    Math.min(info.width, info.height) < limits.minSidePx
  )
    throw bad('VISUAL_FRAMES_INVALID', 'Bảng khung hình gửi lên không phải ảnh JPEG dùng được');
  return sheet;
}
