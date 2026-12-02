import { BadRequestException, HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { Readable } from 'node:stream';
import { schema, uuidv7 } from '@maris/db';
import {
  AI_IMAGE_TAG,
  createItemSchema,
  IMAGE_EDIT_LIMITS,
  imageEditCostUsd,
  imageEditSchema,
  IMAGE_BACKGROUND_TAG,
  imageBackgroundPrompt,
  imageBackgroundSchema,
  type ImageBackgroundInput,
  IMAGE_ERASE_LIMITS,
  IMAGE_ERASE_TAG,
  imageErasePrompt,
  imageEraseSchema,
  type ImageEraseInput,
  type ImageRegion,
  IMAGE_LIGHT_FROM_LABEL,
  IMAGE_LIGHT_LABEL,
  IMAGE_RELIGHT_TAG,
  IMAGE_TRANSLATE_TAG,
  imageRelightPrompt,
  imageRelightSchema,
  imageTranslatePrompt,
  imageTranslateSchema,
  SUBTITLE_LANGUAGE_LABEL,
  type ImageEditModel,
  type ImageEditQuality,
  type ImageEditSize,
  type ImageRelightInput,
  type ImageRelightResponse,
  type ImageTranslateInput,
  type ImageTranslateResponse,
  type ImageEditInput,
  type ImageEditResponse,
  type ImageEditUsage,
} from '@maris/contracts';
import { baseUrlFor } from '../ai/adapters';
import type { ProviderRow } from '../ai/ai-router.service';
import { AiProvidersService } from '../ai/ai-providers.service';
import type { Ctx } from '../ai/chat.service';
import { ControlService } from '../ai/control.service';
import { CostGovernorService } from '../ai/cost-governor.service';
import { assertAllowedProviderUrl } from '../ai/url-guard';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { mediaInfo } from '../files/media-info';
import { usableImage } from './content-media.service';
import { ContentService } from './content.service';
import { maskPng } from './mask-png';

const { aiProviderCalls } = schema;
const bad = (code: string, message: string) => new BadRequestException({ code, message });
const SENDABLE = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * Editing an image by a description (Sprint 72, skill img.edit_prompt): an image of the library and
 * a person's words go to the company's OpenAI provider, which draws a new image. The call goes
 * through the Emergency Stop and the Cost Governor and is recorded with the other AI calls. The
 * new image is an item in draft, tagged as made by AI and traced to its source, so a person
 * approves it like any content before it is used. The source image is never changed.
 */
@Injectable()
export class ContentImageEditService {
  private readonly logger = new Logger('ContentImageEdit');

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly providers: AiProvidersService,
    private readonly governor: CostGovernorService,
    private readonly control: ControlService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  edit(ctx: Ctx, assetId: string, raw: ImageEditInput): Promise<ImageEditResponse> {
    const body = imageEditSchema.parse(raw);
    return this.run(ctx, assetId, {
      ...body,
      language: null,
      tags: [AI_IMAGE_TAG],
      suffix: 'AI sửa',
      action: 'content.image_edit.created',
      note: (from) =>
        `Ảnh do AI vẽ lại từ “${from}” (${body.model}, chất lượng ${body.quality}). Yêu cầu: ${body.prompt}`,
      more: { prompt: body.prompt },
    });
  }

  /**
   * Translating the text in an image (Sprint 73): the same paid call, with the words written by
   * the system so the AI changes the text and nothing else. The item is in the target language.
   */
  async translate(
    ctx: Ctx,
    assetId: string,
    raw: ImageTranslateInput,
  ): Promise<ImageTranslateResponse> {
    const body = imageTranslateSchema.parse(raw);
    const label = SUBTITLE_LANGUAGE_LABEL[body.language];
    const made = await this.run(ctx, assetId, {
      ...body,
      prompt: imageTranslatePrompt(body.language, body.keep),
      tags: [AI_IMAGE_TAG, IMAGE_TRANSLATE_TAG],
      suffix: label,
      action: 'content.image_translate.created',
      note: (from) =>
        `Chữ trong ảnh “${from}” do AI dịch sang ${label} (${body.model}, chất lượng ${body.quality})${body.keep ? `. Giữ nguyên: ${body.keep}` : ''}. AI vẽ lại cả ảnh: cần so với ảnh gốc`,
      more: { language: body.language, keep: body.keep },
    });
    return { ...made, language: body.language };
  }

  /**
   * Erasing what is inside the rectangles a person marked (Sprint 74): the same paid call with a
   * mask, so the AI is to redraw only those places. The result has the size of the source.
   */
  erase(ctx: Ctx, assetId: string, raw: ImageEraseInput): Promise<ImageEditResponse> {
    const body = imageEraseSchema.parse(raw);
    return this.run(ctx, assetId, {
      ...body,
      size: 'auto',
      prompt: imageErasePrompt(body.what),
      regions: body.regions,
      language: null,
      tags: [AI_IMAGE_TAG, IMAGE_ERASE_TAG],
      suffix: 'AI xóa vật thừa',
      action: 'content.image_erase.created',
      note: (from) =>
        `AI xóa ${body.what ? `“${body.what}”` : 'vật thừa'} trong ${body.regions.length} vùng khoanh của “${from}” (${body.model}, chất lượng ${body.quality}). Cần so với ảnh gốc`,
      more: { what: body.what, regions: body.regions },
    });
  }

  /**
   * Relighting an image (Sprint 75): the same paid call, with the words written by the system from
   * a kind of light and where it comes from, so the AI changes light and shadows and nothing else.
   */
  async relight(ctx: Ctx, assetId: string, raw: ImageRelightInput): Promise<ImageRelightResponse> {
    const body = imageRelightSchema.parse(raw);
    const label = IMAGE_LIGHT_LABEL[body.light];
    const made = await this.run(ctx, assetId, {
      ...body,
      prompt: imageRelightPrompt(body.light, body.from),
      language: null,
      tags: [AI_IMAGE_TAG, IMAGE_RELIGHT_TAG],
      suffix: 'AI chỉnh sáng',
      action: 'content.image_relight.created',
      note: (from) =>
        `AI chỉnh ánh sáng của “${from}”: ${label}${body.from === 'auto' ? '' : `, ${IMAGE_LIGHT_FROM_LABEL[body.from].toLowerCase()}`} (${body.model}, chất lượng ${body.quality}). AI vẽ lại cả ảnh: cần so với ảnh gốc`,
      more: { light: body.light, from: body.from },
    });
    return { ...made, light: body.light, from: body.from };
  }

  /**
   * A new background drawn around the product (Sprint 79): the same paid call with the mask the
   * other way round, so the AI is to draw everywhere but inside the rectangle a person marked.
   */
  background(ctx: Ctx, assetId: string, raw: ImageBackgroundInput): Promise<ImageEditResponse> {
    const body = imageBackgroundSchema.parse(raw);
    return this.run(ctx, assetId, {
      ...body,
      size: 'auto',
      prompt: imageBackgroundPrompt(body.scene),
      regions: [body.keep],
      open: 'outside',
      language: null,
      tags: [AI_IMAGE_TAG, IMAGE_BACKGROUND_TAG],
      suffix: 'AI vẽ nền',
      action: 'content.image_background.created',
      note: (from) =>
        `AI vẽ nền mới quanh sản phẩm của “${from}” (${body.model}, chất lượng ${body.quality}). Cảnh nền: ${body.scene}. Cần so với ảnh gốc`,
      more: { scene: body.scene, keep: body.keep },
    });
  }

  private async run(
    ctx: Ctx,
    assetId: string,
    body: {
      prompt: string;
      model: ImageEditModel;
      quality: ImageEditQuality;
      size: ImageEditSize;
      title: string | null;
      folderId: string | null;
      /** The language of the new item; null keeps the default. */
      language: string | null;
      tags: string[];
      /** Added to the source's title when no title is given. */
      suffix: string;
      action: string;
      note: (sourceTitle: string) => string;
      more: Record<string, unknown>;
      /** Where the AI may draw; without regions it redraws the whole image. */
      regions?: ImageRegion[];
      /** "outside": the AI draws everywhere but inside the regions. */
      open?: 'inside' | 'outside';
    },
  ): Promise<ImageEditResponse> {
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const asset = await this.content.assetIn(tx, ctx, assetId);
      usableImage(asset, 'Ảnh gốc');
      if (!SENDABLE.has(asset.mime ?? ''))
        throw bad('IMAGE_EDIT_FORMAT', 'AI chỉ nhận ảnh PNG, JPEG hoặc WebP');
      if ((asset.sizeBytes ?? 0) > IMAGE_EDIT_LIMITS.maxInputMb * 1024 * 1024)
        throw bad(
          'IMAGE_EDIT_TOO_LARGE',
          `Ảnh lớn hơn ${IMAGE_EDIT_LIMITS.maxInputMb} MB, hãy thu nhỏ trước`,
        );
      if (body.folderId) await this.content.folderIn(tx, ctx, body.folderId, 'output');
      const enabled = (await this.providers.rows(tx, ctx.tenantId)).filter(
        (p) => p.enabled && p.kind === 'openai',
      );
      if (!enabled.length)
        throw bad(
          'IMAGE_EDIT_NO_PROVIDER',
          'Cần một AI Provider loại OpenAI đang bật (AI sửa ảnh dùng OpenAI). Thêm ở trang AI Provider.',
        );
      const kept = await this.governor.filter(
        tx,
        ctx.tenantId,
        enabled.map((provider) => ({ provider, model: body.model })),
      );
      const provider = kept[0]!.provider;
      const apiKey = provider.secretRef
        ? await this.vault.resolve(tx, ctx.tenantId, provider.secretRef)
        : null;
      return { asset, provider, apiKey };
    });

    const source = await this.content.assetFile(ctx, assetId);
    const chunks: Buffer[] = [];
    for await (const c of source.stream) chunks.push(c as Buffer);
    const image = Buffer.concat(chunks);
    let mask: Buffer | null = null;
    if (body.regions) {
      const info = mediaInfo(image.subarray(0, 64 * 1024), plan.asset.mime ?? '');
      if (!info?.width || !info.height)
        throw bad('IMAGE_EDIT_NO_SIZE', 'Không đọc được kích thước ảnh để khoanh vùng');
      if (info.width * info.height > IMAGE_ERASE_LIMITS.maxPixels)
        throw bad('IMAGE_EDIT_TOO_LARGE', 'Ảnh quá lớn để khoanh vùng, hãy thu nhỏ trước');
      mask = maskPng(info.width, info.height, body.regions, body.open);
    }

    const started = Date.now();
    const failed = async (code: string, outcome: 'error' | 'timeout') =>
      this.db.withContext(ctx, async (tx) => {
        await tx.insert(aiProviderCalls).values({
          id: uuidv7(),
          tenantId: ctx.tenantId,
          providerId: plan.provider.id,
          model: body.model,
          outcome,
          errorCode: code,
          latencyMs: Date.now() - started,
        });
      });
    let made: { png: Buffer; usage: ImageEditUsage | null };
    try {
      made = await this.draw(plan.provider, plan.apiKey, {
        model: body.model,
        prompt: body.prompt,
        images: [{ image_url: `data:${plan.asset.mime};base64,${image.toString('base64')}` }],
        ...(mask
          ? { mask: { image_url: `data:image/png;base64,${mask.toString('base64')}` } }
          : {}),
        quality: body.quality,
        size: body.size,
        output_format: 'png',
        n: 1,
      });
    } catch (e) {
      const err = e instanceof ImageEditError ? e : new ImageEditError('UPSTREAM', String(e));
      await failed(err.code, err.code === 'TIMEOUT' ? 'timeout' : 'error');
      this.logger.warn(`image edit on provider ${plan.provider.id} failed: ${err.code}`);
      throw new HttpException(
        { code: 'IMAGE_EDIT_PROVIDER_ERROR', message: `AI không sửa được ảnh: ${err.message}` },
        502,
      );
    }
    const latencyMs = Date.now() - started;
    const costUsd = made.usage ? imageEditCostUsd(made.usage) : null;

    const call = {
      tenantId: ctx.tenantId,
      providerId: plan.provider.id,
      model: body.model,
      inputTokens: made.usage ? made.usage.textIn + made.usage.imageIn : null,
      outputTokens: made.usage?.imageOut ?? null,
      costUsd: costUsd === null ? null : String(costUsd),
      latencyMs,
    };
    // The provider was paid even when what it sent is not an image, so that call is kept too.
    const notImage = async (): Promise<never> => {
      await this.db.withContext(ctx, async (tx) => {
        await tx
          .insert(aiProviderCalls)
          .values({ id: uuidv7(), ...call, outcome: 'error', errorCode: 'NOT_IMAGE' });
        await this.governor.afterSpend(tx, ctx.tenantId);
      });
      throw new HttpException(
        { code: 'IMAGE_EDIT_PROVIDER_ERROR', message: 'Dịch vụ AI không trả về ảnh' },
        502,
      );
    };
    const file = await this.content
      .receiveFile(ctx, 'anh-ai-sua.png', Readable.from([made.png]))
      .catch(() => null);
    if (!file) return notImage();
    if (file.type.kind !== 'image') {
      await file.staged.discard();
      return notImage();
    }
    try {
      const saved = await this.db.withContext(ctx, async (tx) => {
        await tx.insert(aiProviderCalls).values({ id: uuidv7(), ...call, outcome: 'ok' });
        await this.governor.afterSpend(tx, ctx.tenantId);
        const title = (body.title ?? `${plan.asset.title} · ${body.suffix}`).slice(0, 200);
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title,
            kind: 'image',
            folderId: body.folderId,
            tags: body.tags,
            ...(body.language ? { language: body.language } : {}),
          }),
          null,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: [plan.asset.id],
          workerJobId: null,
          note: body.note(plan.asset.title).slice(0, 1000),
        });
        await this.audit.append(tx, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: body.action,
          targetType: 'content_item',
          targetId: item.id,
          metadata: {
            assetId: plan.asset.id,
            providerId: plan.provider.id,
            model: body.model,
            quality: body.quality,
            size: body.size,
            ...body.more,
            usage: made.usage,
            costUsd,
            sha256: file.sha256,
          },
          ip: ctx.ip,
        });
        await file.staged.commit();
        return item;
      });
      return {
        itemId: saved.id,
        title: saved.title,
        model: body.model,
        quality: body.quality,
        width: file.media?.width ?? null,
        height: file.media?.height ?? null,
        costUsd,
      };
    } catch (e) {
      await file.staged.discard().catch(() => {});
      throw e;
    }
  }

  /** One call to the provider's image edit endpoint; the key is sent only to that provider. */
  private async draw(
    provider: ProviderRow,
    apiKey: string | null,
    payload: Record<string, unknown>,
  ): Promise<{ png: Buffer; usage: ImageEditUsage | null }> {
    const baseUrl = baseUrlFor(provider.kind, provider.baseUrl);
    await assertAllowedProviderUrl(baseUrl, {
      kind: provider.kind,
      allowPrivate: this.config.AI_ALLOW_PRIVATE_URLS,
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), IMAGE_EDIT_LIMITS.timeoutSec * 1000);
    try {
      const res = await fetch(`${baseUrl}/images/edits`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
        redirect: 'error',
      });
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const j = (await res.json()) as { error?: { message?: string } };
          if (j.error?.message) message = `${message}: ${j.error.message.slice(0, 300)}`;
        } catch {
          /* not JSON */
        }
        throw new ImageEditError(
          res.status === 401 || res.status === 403 ? 'AUTH' : 'UPSTREAM',
          message,
        );
      }
      const j = (await res.json()) as {
        data?: { b64_json?: string }[];
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          input_tokens_details?: { image_tokens?: number; text_tokens?: number };
        };
      };
      const b64 = j.data?.[0]?.b64_json;
      if (!b64) throw new ImageEditError('UPSTREAM', 'Không nhận được ảnh');
      const u = j.usage;
      const usage: ImageEditUsage | null =
        u && typeof u.output_tokens === 'number'
          ? {
              textIn: u.input_tokens_details?.text_tokens ?? 0,
              // Without the split, all input is counted at the image price (the higher one).
              imageIn:
                u.input_tokens_details?.image_tokens ??
                (u.input_tokens_details ? 0 : (u.input_tokens ?? 0)),
              imageOut: u.output_tokens,
            }
          : null;
      return { png: Buffer.from(b64, 'base64'), usage };
    } catch (e) {
      if (e instanceof ImageEditError) throw e;
      if (ctrl.signal.aborted)
        throw new ImageEditError(
          'TIMEOUT',
          `Quá ${IMAGE_EDIT_LIMITS.timeoutSec} giây không có phản hồi`,
        );
      throw new ImageEditError('UPSTREAM', 'Không kết nối được dịch vụ AI');
    } finally {
      clearTimeout(timer);
    }
  }
}

class ImageEditError extends Error {
  constructor(
    readonly code: 'AUTH' | 'UPSTREAM' | 'TIMEOUT',
    message: string,
  ) {
    super(message);
  }
}
