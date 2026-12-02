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
import {
  parseVisualCheck,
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
import { AiRouterService, type ProviderRow, type RouteResult } from '../ai/ai-router.service';
import { orderCandidates, type Ctx } from '../ai/chat.service';
import { ControlService, estopKey } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { applyRegistry, ModelsService } from '../ai/models.service';
import { AuditService } from '../audit/audit.service';
import { DbService } from '../db/db.service';
import { mediaInfo } from '../files/media-info';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { ContentService } from './content.service';

const { aiProviderCalls, contentVisualChecks } = schema;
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
    const max = VIDEO_CHECK_LIMITS.maxSheetMb * 1024 * 1024;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of body) {
      size += (c as Buffer).length;
      if (size > max)
        throw bad(
          'VISUAL_FRAMES_INVALID',
          `Bảng khung hình lớn hơn ${VIDEO_CHECK_LIMITS.maxSheetMb} MB`,
        );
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
      Math.min(info.width, info.height) < VIDEO_CHECK_LIMITS.minSidePx
    )
      throw bad('VISUAL_FRAMES_INVALID', 'Bảng khung hình gửi lên không phải ảnh JPEG dùng được');
    const images = [
      await read(this.content.assetFile(ctx, prepared.source.id), prepared.source.mime),
      { mime: 'image/jpeg', data: sheet.toString('base64') },
    ];
    return this.compare(
      ctx,
      itemId,
      prepared,
      [
        { role: 'system', content: VISUAL_VIDEO_RULES },
        { role: 'user', content: visualVideoPrompt(prepared.note, times), images },
      ],
      {
        frames: times,
        framesFrom: 'browser',
        sheetSha256: createHash('sha256').update(sheet).digest('hex'),
      },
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
      // The first source that is an image the AI can read is the one compared with.
      let source: { id: string; title: string; mime: string } | null = null;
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
      return {
        version: version.version,
        mime: version.mime!,
        note: version.note ?? '',
        source,
        candidates,
      };
    });
  }

  /** Asks the AI, records the call, and keeps what it found for that version of the item. */
  private async compare(
    ctx: Ctx,
    itemId: string,
    prepared: Awaited<ReturnType<ContentVisualCheckService['prepare']>>,
    messages: ChatTurn[],
    more: Record<string, unknown> = {},
  ): Promise<ItemDetailResponse> {
    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), VISUAL_CHECK_LIMITS.timeoutSec * 1000);
    let routed: RouteResult;
    try {
      routed = await this.router.route({
        candidates: prepared.candidates,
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
      if (routed.calls.length) {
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
