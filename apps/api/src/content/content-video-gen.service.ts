import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Readable } from 'node:stream';
import { and, desc, eq } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  AI_VIDEO_TAG,
  createItemSchema,
  KLING_SECRET_NAME,
  VIDEO_GEN_LIMITS,
  videoGenCostUsd,
  videoGenSchema,
  type VideoGenInput,
  type VideoGenModel,
  type VideoGenResponse,
  type VideoGensResponse,
  type VideoGenStatus,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { ControlService } from '../ai/control.service';
import { assertAllowedProviderUrl } from '../ai/url-guard';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { mediaInfo } from '../files/media-info';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { usableImage } from './content-media.service';
import { ContentService } from './content.service';

const { contentVideoGenerations, secrets } = schema;
type AssetRow = typeof schema.contentAssets.$inferSelect;
type Row = typeof contentVideoGenerations.$inferSelect;
const bad = (code: string, message: string) => new BadRequestException({ code, message });
const SENDABLE = new Set(['image/png', 'image/jpeg']);

/** What Kling says about a task (its "new design" API: /tasks?task_ids=). */
interface KlingTask {
  id?: string;
  status?: string;
  message?: string;
  outputs?: { type?: string; url?: string; duration?: string }[];
  usage?: { output_duration?: string };
}

/**
 * A short video made from an image of the library by a cloud AI (Sprint 77, skill
 * vid.image_to_video). The image and a person's words go to Kling with the company's own API key,
 * kept in the Secret Vault. Kling needs minutes, so the run is a row that is asked about again;
 * when the video is ready it is downloaded and becomes a draft item traced to its source, which a
 * person reviews like any content. Starting a run goes through the Emergency Stop. Kling bills its
 * own account, so the cost shown is worked out from Kling's price list and the seconds made.
 */
@Injectable()
export class ContentVideoGenService {
  private readonly logger = new Logger('ContentVideoGen');

  constructor(
    private readonly db: DbService,
    private readonly content: ContentService,
    private readonly control: ControlService,
    private readonly vault: SecretVaultService,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  list(ctx: Ctx, assetId: string): Promise<VideoGensResponse> {
    return this.db.withContext(ctx, async (tx) => {
      await this.content.assetIn(tx, ctx, assetId);
      const rows = await tx
        .select()
        .from(contentVideoGenerations)
        .where(
          and(
            eq(contentVideoGenerations.tenantId, ctx.tenantId),
            eq(contentVideoGenerations.assetId, assetId),
          ),
        )
        .orderBy(desc(contentVideoGenerations.createdAt))
        .limit(VIDEO_GEN_LIMITS.listMax);
      return { ready: (await this.key(tx, ctx)) !== null, runs: rows.map(toResponse) };
    });
  }

  async start(ctx: Ctx, assetId: string, raw: VideoGenInput): Promise<VideoGenResponse> {
    const body = videoGenSchema.parse(raw);
    const plan = await this.db.withContext(ctx, async (tx) => {
      await this.control.assertRunning(tx, ctx.tenantId);
      const asset = await this.content.assetIn(tx, ctx, assetId);
      sendable(asset, 'Ảnh gốc');
      if (body.endAssetId === assetId)
        throw bad('VIDEO_GEN_SAME_IMAGE', 'Ảnh kết thúc phải là một ảnh khác ảnh bắt đầu');
      const end = body.endAssetId ? await this.content.assetIn(tx, ctx, body.endAssetId) : null;
      if (end) sendable(end, 'Ảnh kết thúc');
      if (body.folderId) await this.content.folderIn(tx, ctx, body.folderId, 'output');
      const apiKey = await this.key(tx, ctx);
      if (!apiKey)
        throw bad(
          'VIDEO_GEN_NO_KEY',
          `Chưa có API key của Kling. Vào Secret Vault, thêm secret tên “${KLING_SECRET_NAME}” với API key lấy từ trang Kling.`,
        );
      return { asset, end, apiKey };
    });

    const image = await this.frame(ctx, plan.asset, 'Ảnh gốc');
    const last = plan.end ? await this.frame(ctx, plan.end, 'Ảnh kết thúc') : null;

    const id = uuidv7();
    let task: KlingTask;
    try {
      task = await this.call<KlingTask>(plan.apiKey, 'POST', `/image-to-video/${body.model}`, {
        contents: [
          { type: 'prompt', text: body.prompt },
          { type: 'first_frame', url: image.toString('base64') },
          // Kling: the frames go in the order they are shown.
          ...(last ? [{ type: 'last_frame', url: last.toString('base64') }] : []),
        ],
        settings: { resolution: body.resolution, duration: body.durationSec },
        options: { external_task_id: id, watermark_info: { enabled: false } },
      });
    } catch (e) {
      const err = e instanceof KlingError ? e : new KlingError(String(e));
      this.logger.warn(`kling create failed: ${err.message}`);
      throw new HttpException(
        { code: 'VIDEO_GEN_PROVIDER_ERROR', message: `Kling không nhận yêu cầu: ${err.message}` },
        502,
      );
    }
    if (!task?.id)
      throw new HttpException(
        { code: 'VIDEO_GEN_PROVIDER_ERROR', message: 'Kling không trả về mã công việc' },
        502,
      );

    return this.db.withContext(ctx, async (tx) => {
      const [row] = await tx
        .insert(contentVideoGenerations)
        .values({
          id,
          tenantId: ctx.tenantId,
          assetId,
          endAssetId: plan.end?.id ?? null,
          model: body.model,
          resolution: body.resolution,
          durationSec: body.durationSec,
          prompt: body.prompt,
          title: body.title,
          folderId: body.folderId,
          status: statusOf(task.status) === 'processing' ? 'processing' : 'submitted',
          providerTask: String(task.id).slice(0, 200),
          costUsd: cost(body.model, body.resolution, body.durationSec),
          createdBy: ctx.userId,
        })
        .returning();
      await this.audit.append(tx, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'content.video_gen.started',
        targetType: 'content_asset',
        targetId: assetId,
        metadata: {
          runId: id,
          model: body.model,
          resolution: body.resolution,
          durationSec: body.durationSec,
          prompt: body.prompt,
          ...(plan.end ? { endAssetId: plan.end.id } : {}),
          providerTask: row!.providerTask,
          estimateUsd: videoGenCostUsd(body.model, body.resolution, body.durationSec),
        },
        ip: ctx.ip,
      });
      return toResponse(row!);
    });
  }

  /** Asks Kling where the run is; a finished video is downloaded into a draft item. */
  async refresh(ctx: Ctx, id: string): Promise<VideoGenResponse> {
    const plan = await this.db.withContext(ctx, async (tx) => {
      const row = await this.row(tx, ctx, id);
      const done = row.status === 'succeeded' || row.status === 'failed';
      return { row, apiKey: done ? null : await this.key(tx, ctx) };
    });
    if (plan.row.status === 'succeeded' || plan.row.status === 'failed')
      return toResponse(plan.row);
    if (!plan.apiKey)
      throw bad('VIDEO_GEN_NO_KEY', `Chưa có secret “${KLING_SECRET_NAME}” trong Secret Vault`);

    let task: KlingTask | undefined;
    try {
      const list = await this.call<KlingTask[]>(
        plan.apiKey,
        'GET',
        `/tasks?task_ids=${encodeURIComponent(plan.row.providerTask)}`,
      );
      task = Array.isArray(list) ? list[0] : undefined;
    } catch (e) {
      const err = e instanceof KlingError ? e : new KlingError(String(e));
      throw new HttpException(
        { code: 'VIDEO_GEN_PROVIDER_ERROR', message: `Không hỏi được Kling: ${err.message}` },
        502,
      );
    }
    const status = statusOf(task?.status);
    if (!task || !status)
      throw new HttpException(
        { code: 'VIDEO_GEN_PROVIDER_ERROR', message: 'Kling không trả về trạng thái công việc' },
        502,
      );

    if (status === 'failed') {
      const message = (task.message || 'Kling không cho biết lý do').slice(0, 1000);
      return this.finish(ctx, id, (tx, row) =>
        this.close(tx, ctx, row, { status: 'failed', message, costUsd: null, itemId: null }),
      );
    }
    if (status !== 'succeeded') {
      if (status === plan.row.status) return toResponse(plan.row);
      return this.db.withContext(ctx, async (tx) => {
        const row = await this.row(tx, ctx, id, true);
        if (row.status !== 'submitted') return toResponse(row);
        const [next] = await tx
          .update(contentVideoGenerations)
          .set({ status: 'processing', updatedAt: new Date() })
          .where(eq(contentVideoGenerations.id, id))
          .returning();
        return toResponse(next!);
      });
    }

    const url = task.outputs?.find((o) => o.type === 'video' && o.url)?.url;
    if (!url)
      throw new HttpException(
        { code: 'VIDEO_GEN_PROVIDER_ERROR', message: 'Kling báo xong nhưng không có video' },
        502,
      );
    const file = await this.download(ctx, url);
    const seconds = Number(task.usage?.output_duration) || plan.row.durationSec;
    let used = false;
    try {
      return await this.finish(ctx, id, async (tx, row) => {
        const asset = await this.content.assetIn(tx, ctx, row.assetId);
        const end = row.endAssetId ? await this.content.assetIn(tx, ctx, row.endAssetId) : null;
        const title = (row.title ?? `${asset.title} · AI video`).slice(0, 200);
        let item = await this.content.createItemIn(
          tx,
          ctx,
          createItemSchema.parse({
            title,
            kind: 'video',
            folderId: row.folderId,
            tags: [AI_VIDEO_TAG],
          }),
          null,
        );
        item = await this.content.addFileVersionIn(tx, ctx, item, file, {
          sourceAssetIds: end ? [asset.id, end.id] : [asset.id],
          workerJobId: null,
          note: `Video do AI làm từ ảnh “${asset.title}”${end ? `, kết thúc ở ảnh “${end.title}”` : ''} (${row.model}, ${row.resolution}, ${seconds} giây). Yêu cầu: ${row.prompt}`.slice(
            0,
            1000,
          ),
        });
        const next = await this.close(tx, ctx, row, {
          status: 'succeeded',
          message: null,
          costUsd: cost(row.model as VideoGenModel, row.resolution, seconds),
          itemId: item.id,
          sha256: file.sha256,
        });
        await file.staged.commit();
        used = true;
        return next;
      });
    } finally {
      // Also when another request ended the run first: its video is the one kept.
      if (!used) await file.staged.discard().catch(() => {});
    }
  }

  /**
   * Ends a run under a lock on its row. A run another request already ended is returned as it is,
   * and a downloaded file that was not used is thrown away by the caller's `discard`.
   */
  private finish(
    ctx: Ctx,
    id: string,
    end: (tx: Tx, row: Row) => Promise<Row>,
  ): Promise<VideoGenResponse> {
    return this.db
      .withContext(ctx, async (tx) => {
        const row = await this.row(tx, ctx, id, true);
        if (row.status === 'succeeded' || row.status === 'failed') throw new AlreadyEnded(row);
        return toResponse(await end(tx, row));
      })
      .catch((e) => {
        if (e instanceof AlreadyEnded) return toResponse(e.row);
        throw e;
      });
  }

  private async close(
    tx: Tx,
    ctx: Ctx,
    row: Row,
    end: {
      status: 'succeeded' | 'failed';
      message: string | null;
      costUsd: string | null;
      itemId: string | null;
      sha256?: string;
    },
  ): Promise<Row> {
    const [next] = await tx
      .update(contentVideoGenerations)
      .set({
        status: end.status,
        message: end.message,
        costUsd: end.costUsd,
        itemId: end.itemId,
        updatedAt: new Date(),
      })
      .where(eq(contentVideoGenerations.id, row.id))
      .returning();
    await this.audit.append(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action: end.status === 'succeeded' ? 'content.video_gen.created' : 'content.video_gen.failed',
      targetType: end.itemId ? 'content_item' : 'content_asset',
      targetId: end.itemId ?? row.assetId,
      metadata: {
        runId: row.id,
        assetId: row.assetId,
        ...(row.endAssetId ? { endAssetId: row.endAssetId } : {}),
        model: row.model,
        providerTask: row.providerTask,
        costUsd: end.costUsd === null ? null : Number(end.costUsd),
        ...(end.message ? { message: end.message } : {}),
        ...(end.sha256 ? { sha256: end.sha256 } : {}),
      },
      ip: ctx.ip,
    });
    return next!;
  }

  /** The bytes of an image Kling can take: it is read and its shape checked. */
  private async frame(ctx: Ctx, asset: AssetRow, what: string): Promise<Buffer> {
    const source = await this.content.assetFile(ctx, asset.id);
    const chunks: Buffer[] = [];
    for await (const c of source.stream) chunks.push(c as Buffer);
    const image = Buffer.concat(chunks);
    const info = mediaInfo(image.subarray(0, 64 * 1024), asset.mime ?? '');
    if (!info?.width || !info.height)
      throw bad('VIDEO_GEN_NO_SIZE', `Không đọc được kích thước của ${what.toLowerCase()}`);
    const aspect = info.width / info.height;
    if (
      Math.min(info.width, info.height) < VIDEO_GEN_LIMITS.minSidePx ||
      aspect < VIDEO_GEN_LIMITS.minAspect ||
      aspect > VIDEO_GEN_LIMITS.maxAspect
    )
      throw bad(
        'VIDEO_GEN_IMAGE_SHAPE',
        `Kling cần ảnh mỗi cạnh từ ${VIDEO_GEN_LIMITS.minSidePx} px và tỉ lệ từ 2:5 đến 5:2 (${what.toLowerCase()} này ${info.width}×${info.height})`,
      );
    return image;
  }

  private async row(tx: Tx, ctx: Ctx, id: string, lock = false): Promise<Row> {
    const q = tx
      .select()
      .from(contentVideoGenerations)
      .where(
        and(eq(contentVideoGenerations.tenantId, ctx.tenantId), eq(contentVideoGenerations.id, id)),
      );
    const [row] = await (lock ? q.for('update') : q);
    if (!row)
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy lần làm video' });
    return row;
  }

  /** The Kling API key of the tenant, or null when it is not in the Secret Vault yet. */
  private async key(tx: Tx, ctx: Ctx): Promise<string | null> {
    const [has] = await tx
      .select({ id: secrets.id })
      .from(secrets)
      .where(and(eq(secrets.tenantId, ctx.tenantId), eq(secrets.name, KLING_SECRET_NAME)));
    if (!has) return null;
    return this.vault.resolveByName(tx, ctx.tenantId, KLING_SECRET_NAME).catch(() => null);
  }

  /** One call to Kling; the key is sent only to the configured Kling host. */
  private async call<T>(apiKey: string, method: 'GET' | 'POST', path: string, body?: unknown) {
    const base = this.config.KLING_API_URL.replace(/\/+$/, '');
    await assertAllowedProviderUrl(base, {
      kind: 'kling',
      allowPrivate: this.config.AI_ALLOW_PRIVATE_URLS,
    }).catch((e) => {
      throw new KlingError(e instanceof Error ? e.message : 'Địa chỉ Kling không hợp lệ');
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), VIDEO_GEN_LIMITS.createTimeoutSec * 1000);
    try {
      const res = await fetch(`${base}${path}`, {
        method,
        headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: ctrl.signal,
        redirect: 'error',
      });
      const j = (await res.json().catch(() => null)) as {
        code?: number;
        message?: string;
        data?: T;
      } | null;
      if (!res.ok || !j || j.code !== 0)
        throw new KlingError(explain(res.status, j?.code, j?.message));
      return j.data as T;
    } catch (e) {
      if (e instanceof KlingError) throw e;
      if (ctrl.signal.aborted)
        throw new KlingError(`Quá ${VIDEO_GEN_LIMITS.createTimeoutSec} giây không có phản hồi`);
      throw new KlingError('Không kết nối được Kling');
    } finally {
      clearTimeout(timer);
    }
  }

  /** Brings the finished video into the file store; only https on a public address is read. */
  private async download(ctx: Ctx, url: string) {
    const fail = (message: string) =>
      new HttpException({ code: 'VIDEO_GEN_DOWNLOAD_FAILED', message }, 502);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), VIDEO_GEN_LIMITS.downloadTimeoutSec * 1000);
    try {
      // A file host may send the request on; every address on the way is checked first.
      let res: Response | null = null;
      for (let hop = 0, at = url; hop < 4 && !res; hop++) {
        await assertAllowedProviderUrl(at, {
          kind: 'kling',
          allowPrivate: this.config.AI_ALLOW_PRIVATE_URLS,
        }).catch(() => {
          throw fail('Địa chỉ video Kling trả về không được phép tải');
        });
        const r = await fetch(at, { signal: ctrl.signal, redirect: 'manual' });
        const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
        if (next) at = new URL(next, at).toString();
        else res = r;
      }
      if (!res) throw fail('Địa chỉ video của Kling chuyển hướng quá nhiều lần');
      if (!res.ok || !res.body) throw fail(`Không tải được video từ Kling (HTTP ${res.status})`);
      const size = Number(res.headers.get('content-length') ?? 0);
      if (size > VIDEO_GEN_LIMITS.maxOutputMb * 1024 * 1024)
        throw fail(`Video lớn hơn ${VIDEO_GEN_LIMITS.maxOutputMb} MB`);
      const file = await this.content
        .receiveFile(
          ctx,
          'video-ai.mp4',
          Readable.fromWeb(res.body as import('node:stream/web').ReadableStream),
        )
        .catch(() => null);
      if (!file) throw fail('Tệp Kling trả về không dùng được (không phải video hoặc quá lớn)');
      if (file.type.kind !== 'video') {
        await file.staged.discard();
        throw fail('Tệp Kling trả về không phải video');
      }
      return file;
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw fail(
        ctrl.signal.aborted
          ? `Quá ${VIDEO_GEN_LIMITS.downloadTimeoutSec} giây chưa tải xong video`
          : 'Không tải được video từ Kling',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/** An image of the library that may be used and that Kling takes. */
function sendable(asset: AssetRow, what: string): void {
  usableImage(asset, what);
  if (!SENDABLE.has(asset.mime ?? ''))
    throw bad('VIDEO_GEN_FORMAT', `Kling chỉ nhận ảnh PNG hoặc JPEG (${what.toLowerCase()})`);
  if ((asset.sizeBytes ?? 0) > VIDEO_GEN_LIMITS.maxInputMb * 1024 * 1024)
    throw bad(
      'VIDEO_GEN_TOO_LARGE',
      `${what} lớn hơn ${VIDEO_GEN_LIMITS.maxInputMb} MB, hãy thu nhỏ trước`,
    );
}

class KlingError extends Error {}
class AlreadyEnded extends Error {
  constructor(readonly row: Row) {
    super('ended');
  }
}

/** Kling's error codes, in words a person can act on (its "Error codes" page). */
function explain(http: number, code: number | undefined, message: string | undefined): string {
  const known: Record<number, string> = {
    1000: 'API key không đúng',
    1001: 'thiếu API key',
    1002: 'API key không đúng',
    1004: 'API key đã hết hạn',
    1100: 'tài khoản Kling có vấn đề',
    1101: 'tài khoản Kling đang nợ, cần nạp tiền',
    1102: 'gói tài nguyên Kling đã hết hoặc hết hạn, cần mua thêm',
    1103: 'tài khoản Kling chưa được dùng model này',
    1301: 'nội dung bị Kling từ chối vì chính sách an toàn, hãy đổi ảnh hoặc lời mô tả',
    1302: 'gửi quá nhiều yêu cầu, hãy thử lại sau',
    1303: 'đang chạy quá số video cùng lúc mà gói Kling cho phép, hãy chờ video trước xong',
    1305: 'địa chỉ IP của máy này chưa có trong danh sách cho phép của API key',
  };
  const text = code !== undefined && known[code] ? known[code] : (message ?? '').slice(0, 300);
  return `${text || 'lỗi không rõ'} (HTTP ${http}${code === undefined ? '' : `, mã ${code}`})`;
}

function statusOf(s: string | undefined): VideoGenStatus | null {
  if (s === 'submitted' || s === 'processing' || s === 'failed') return s;
  // The older Kling API wrote "succeed".
  if (s === 'succeeded' || s === 'succeed') return 'succeeded';
  return null;
}

function cost(model: VideoGenModel, resolution: '720p' | '1080p', seconds: number): string | null {
  const usd = videoGenCostUsd(model, resolution, seconds);
  return usd === null ? null : String(usd);
}

function toResponse(r: Row): VideoGenResponse {
  return {
    id: r.id,
    assetId: r.assetId,
    endAssetId: r.endAssetId,
    model: r.model as VideoGenModel,
    resolution: r.resolution,
    durationSec: r.durationSec,
    prompt: r.prompt,
    status: r.status,
    message: r.message,
    itemId: r.itemId,
    costUsd: r.costUsd === null ? null : Number(r.costUsd),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}
