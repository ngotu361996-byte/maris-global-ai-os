import { HttpException, Inject, Injectable } from '@nestjs/common';
import { schema, uuidv7 } from '@maris/db';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';
import { RedisService } from '../redis/redis.module';
import {
  bigNumbersAsText,
  tiktokAdsCode,
  tiktokAdsErrorKind,
  tiktokAdsErrorMessage,
  type TiktokAdsErrorKind,
} from './rules';

const { apiCalls } = schema;

const TIMEOUT_MS = 30_000;
const MAX_BODY = 4 * 1024 * 1024;
const RATE_BLOCK_SEC = 60;

export interface TiktokAdsCtx {
  tenantId: string;
  userId: string | null;
}

export interface TiktokAdsRequest {
  method: 'GET' | 'POST';
  /** Starting with "/", after /open_api/v1.3; logged without the query string. */
  path: string;
  params?: Record<string, string | number>;
  json?: unknown;
  /** The advertiser's access token; never logged. */
  token?: string;
}

export class TiktokAdsError extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly kind: TiktokAdsErrorKind | 'network' | 'refused' = 'other',
  ) {
    super({ code, message }, status);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The gateway for TikTok's Marketing API (TikTok for Business, spec Part 17). It reads only:
 * sign-in, advertisers, campaigns and reports. It stops calls for a minute when TikTok says "too
 * many requests", retries reads that failed for a passing reason, and records every call in
 * integration.api_calls (provider tiktok, group ads). Tokens go in the Access-Token header.
 */
@Injectable()
export class TiktokAdsApiService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly redis: RedisService,
  ) {}

  async call<T = Record<string, unknown>>(ctx: TiktokAdsCtx, req: TiktokAdsRequest): Promise<T> {
    const blockKey = `tiktok_ads:block:${ctx.tenantId}`;
    const blocked = await this.redis.client.get(blockKey);
    if (blocked) {
      const message = `TikTok đang giới hạn lượt gọi; MARIS tạm dừng tới ${blocked}`;
      await this.log(ctx, req, { outcome: 'refused', errorCode: 'TIKTOK_ADS_RATE_LIMITED', message });
      throw new TiktokAdsError(429, 'TIKTOK_ADS_RATE_LIMITED', message, 'refused');
    }
    const attempts = req.method === 'GET' ? 3 : 1;
    for (let attempt = 1; ; attempt++) {
      const url = new URL(`${this.config.TIKTOK_BUSINESS_URL.replace(/\/$/, '')}/open_api/v1.3${req.path}`);
      for (const [k, v] of Object.entries(req.params ?? {})) url.searchParams.set(k, String(v));
      const headers: Record<string, string> = { accept: 'application/json' };
      if (req.token) headers['Access-Token'] = req.token;
      if (req.json !== undefined) headers['content-type'] = 'application/json';
      const started = Date.now();
      let status: number;
      let body: unknown = null;
      try {
        const res = await fetch(url, {
          method: req.method,
          headers,
          body: req.json === undefined ? undefined : JSON.stringify(req.json),
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        status = res.status;
        const text = (await res.text()).slice(0, MAX_BODY);
        try {
          body = text ? JSON.parse(bigNumbersAsText(text)) : null;
        } catch {
          body = null;
        }
      } catch (e) {
        const message =
          e instanceof Error && e.name === 'TimeoutError' ? 'TikTok không trả lời kịp' : 'Không kết nối được tới TikTok';
        await this.log(ctx, req, { outcome: 'failed', errorCode: 'TIKTOK_ADS_NETWORK', message, durationMs: Date.now() - started });
        if (attempt < attempts) {
          await sleep(500 * 2 ** (attempt - 1));
          continue;
        }
        throw new TiktokAdsError(502, 'TIKTOK_ADS_NETWORK', message, 'network');
      }
      const durationMs = Date.now() - started;
      const code = tiktokAdsCode(body);
      if (status >= 200 && status < 300 && code === 0) {
        await this.log(ctx, req, { outcome: 'ok', httpStatus: status, durationMs });
        return ((body as { data?: unknown }).data ?? {}) as T;
      }
      const kind = tiktokAdsErrorKind(status, body);
      const message = tiktokAdsErrorMessage(status, body);
      await this.log(ctx, req, {
        outcome: 'failed',
        httpStatus: status,
        errorCode: code !== null ? String(code) : `HTTP_${status}`,
        message,
        durationMs,
      });
      if (kind === 'rate') {
        const until = new Date(Date.now() + RATE_BLOCK_SEC * 1000).toISOString();
        await this.redis.client.set(blockKey, until, 'EX', RATE_BLOCK_SEC);
        throw new TiktokAdsError(429, 'TIKTOK_ADS_RATE_LIMITED', `TikTok đang giới hạn lượt gọi; MARIS tạm dừng tới ${until}`, kind);
      }
      if (kind === 'transient' && attempt < attempts) {
        await sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      if (kind === 'token')
        throw new TiktokAdsError(409, 'TIKTOK_ADS_TOKEN_INVALID', `Quyền truy cập TikTok Ads đã hết hiệu lực, cần kết nối lại (${message})`, kind);
      if (kind === 'permission')
        throw new TiktokAdsError(409, 'TIKTOK_ADS_PERMISSION', `Thiếu quyền trên TikTok Ads: ${message}`, kind);
      throw new TiktokAdsError(502, 'TIKTOK_ADS_API_ERROR', `TikTok báo lỗi: ${message}`, kind);
    }
  }

  private async log(
    ctx: TiktokAdsCtx,
    req: TiktokAdsRequest,
    r: { outcome: 'ok' | 'failed' | 'refused'; httpStatus?: number; errorCode?: string; message?: string; durationMs?: number },
  ): Promise<void> {
    await this.db.withContext(ctx, (tx) =>
      tx.insert(apiCalls).values({
        id: uuidv7(),
        tenantId: ctx.tenantId,
        provider: 'tiktok',
        apiGroup: 'ads',
        method: req.method,
        path: `/open_api/v1.3${req.path}`.slice(0, 300),
        outcome: r.outcome,
        httpStatus: r.httpStatus ?? null,
        errorCode: r.errorCode?.slice(0, 60) ?? null,
        errorMessage: r.message?.slice(0, 500) ?? null,
        durationMs: r.durationMs ?? null,
        calledBy: ctx.userId,
      }),
    );
  }
}
