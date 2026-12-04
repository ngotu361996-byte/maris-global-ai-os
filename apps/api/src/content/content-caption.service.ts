import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  CAPTION_LIMITS,
  captionPrompt,
  captionRules,
  parseYoutubeDraft,
  tidyCaption,
  type CaptionDraft,
  type CaptionDraftResponse,
  captionDraftSchema,
} from '@maris/contracts';
import { AiProvidersService } from '../ai/ai-providers.service';
import { AiRouterService, type ProviderRow } from '../ai/ai-router.service';
import { orderCandidates, type Ctx } from '../ai/chat.service';
import { ControlService, estopKey } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { applyRegistry, ModelsService } from '../ai/models.service';
import { AuditService } from '../audit/audit.service';
import { DbService, type Tx } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { ContentService } from './content.service';
import { factsBlock } from './content-prompt';
import { factWarnings } from './fact-check';

const { aiProviderCalls, contentAssets, contentSubtitles } = schema;
const bad = (code: string, message: string) => new BadRequestException({ code, message });

/**
 * A caption for posting an item, written by AI (Sprint 100). The AI is given what is known of the
 * item: its title and note, the titles of its sources, the Vietnamese subtitles of its source
 * videos and the verified product facts it was made from or the person picked. The call goes
 * through the Emergency Stop, the Cost Governor and the AI Router and is recorded with them; the
 * caption is only returned, for the person to edit before posting, and numbers or claims not in
 * the facts are listed as warnings. Since Sprint 101 it is written for Facebook and Instagram,
 * TikTok or YouTube (where a title and tags come with it).
 */
@Injectable()
export class ContentCaptionService {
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

  async draft(ctx: Ctx, itemId: string, raw: CaptionDraft): Promise<CaptionDraftResponse> {
    const body = captionDraftSchema.parse(raw);
    const prepared = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const { item, version } = await this.content.itemWithVersion(tx, ctx, itemId);
      if (item.status === 'archived')
        throw new ConflictException({
          code: 'CONTENT_STATE',
          message: 'Thành phẩm đã được lưu trữ',
        });
      const sourceIds = version?.sourceAssetIds ?? [];
      const sources = sourceIds.length
        ? await tx
            .select()
            .from(contentAssets)
            .where(
              and(eq(contentAssets.tenantId, ctx.tenantId), inArray(contentAssets.id, sourceIds)),
            )
        : [];
      // Products the item was made from count when verified; those the person picks must be.
      const made = sources.filter((a) => a.kind === 'product' && a.product && a.verifiedAt);
      const picked = await this.products(tx, ctx, body.productAssetIds);
      const products = [...made, ...picked.filter((p) => !made.some((m) => m.id === p.id))];
      const subtitles = await this.subtitles(
        tx,
        ctx,
        sources.filter((a) => a.kind === 'video').map((a) => a.id),
      );
      const facts = factsBlock(products.map((p) => ({ title: p.title, facts: p.product! })));
      const rows = (await this.providers.rows(tx, ctx.tenantId)).filter((p) => p.enabled);
      const candidates = await this.governor.filter(
        tx,
        ctx.tenantId,
        applyRegistry(
          orderCandidates(rows, null, null),
          await this.models.rows(tx, ctx.tenantId),
          'chat',
        ),
      );
      if (!candidates.length)
        throw new ConflictException({
          code: 'NO_PROVIDER',
          message: 'Chưa có AI Provider nào đang bật',
        });
      return {
        candidates,
        facts,
        products: products.map((p) => p.id),
        prompt: captionPrompt({
          title: item.title,
          note: version?.note ?? '',
          sources: sources.filter((a) => a.kind !== 'product').map((a) => a.title),
          subtitles,
          facts,
          hint: body.hint,
        }),
        allowed: [facts, body.hint, item.title].join('\n'),
      };
    });

    const abort = new AbortController();
    const unwatch = this.control.watch([estopKey(ctx.tenantId)], abort);
    const timer = setTimeout(() => abort.abort(), CAPTION_LIMITS.timeoutSec * 1000);
    let routed: Awaited<ReturnType<AiRouterService['route']>>;
    try {
      routed = await this.router.route({
        candidates: prepared.candidates,
        messages: [
          { role: 'system', content: captionRules(body.platform) },
          { role: 'user', content: prepared.prompt },
        ],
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
    const answer = routed.status === 'complete' ? routed.content : '';
    const youtube = body.platform === 'youtube' ? parseYoutubeDraft(answer) : null;
    const caption = youtube ? youtube.description : tidyCaption(answer);
    const warnings = caption
      ? factWarnings([youtube?.title ?? '', caption].join('\n'), prepared.allowed)
      : [];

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
      if (!caption) return;
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.item.caption_drafted',
        targetType: 'content_item',
        targetId: itemId,
        metadata: {
          platform: body.platform,
          products: prepared.products,
          hint: body.hint.length > 0,
          chars: caption.length,
          warnings: warnings.length,
          providerId: routed.provider?.id ?? null,
          model: routed.model,
          costUsd: routed.costUsd,
        },
        ip: ctx.ip,
      });
    });
    if (!caption)
      throw new HttpException(
        {
          code: 'CAPTION_AI_FAILED',
          message: `AI chưa viết được chú thích: ${
            routed.status === 'complete'
              ? 'AI trả lời rỗng'
              : (routed.errorMessage ?? 'AI không trả lời')
          }`,
        },
        502,
      );
    return {
      caption,
      ...(youtube ? { title: youtube.title, tags: youtube.tags } : {}),
      warnings,
      model: routed.model ?? '',
      costUsd: routed.costUsd ?? null,
    };
  }

  /** Product facts the person picked: each must be a verified product of this company. */
  private async products(tx: Tx, ctx: Ctx, ids: string[]) {
    if (ids.length === 0) return [];
    const rows = await tx
      .select()
      .from(contentAssets)
      .where(and(eq(contentAssets.tenantId, ctx.tenantId), inArray(contentAssets.id, ids)));
    if (rows.length !== ids.length)
      throw bad('CONTENT_SOURCE_NOT_FOUND', 'Có nội dung gốc không tồn tại');
    for (const r of rows) {
      if (r.kind !== 'product' || !r.product)
        throw bad('CONTENT_NOT_PRODUCT', `“${r.title}” không phải thông tin sản phẩm`);
      if (!r.verifiedAt)
        throw bad(
          'CONTENT_FACTS_UNVERIFIED',
          `Thông tin sản phẩm “${r.title}” chưa được xác minh. Người có quyền duyệt cần bấm Xác minh trước khi AI dùng.`,
        );
    }
    return rows;
  }

  /** The newest ready Vietnamese subtitles of each video, as plain text, cut to a total size. */
  private async subtitles(tx: Tx, ctx: Ctx, videoIds: string[]): Promise<string> {
    if (videoIds.length === 0) return '';
    const rows = await tx
      .select({ assetId: contentSubtitles.assetId, cues: contentSubtitles.cues })
      .from(contentSubtitles)
      .where(
        and(
          eq(contentSubtitles.tenantId, ctx.tenantId),
          inArray(contentSubtitles.assetId, videoIds),
          eq(contentSubtitles.language, 'vi'),
          eq(contentSubtitles.status, 'ready'),
        ),
      )
      .orderBy(desc(contentSubtitles.updatedAt));
    const seen = new Set<string>();
    const texts: string[] = [];
    for (const r of rows) {
      if (seen.has(r.assetId)) continue;
      seen.add(r.assetId);
      texts.push(r.cues.map((c) => c.text.replace(/\s+/g, ' ').trim()).join(' '));
    }
    return texts.join('\n').slice(0, CAPTION_LIMITS.subtitleChars);
  }
}
