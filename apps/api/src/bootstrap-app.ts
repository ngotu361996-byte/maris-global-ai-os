import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ApiErrorFilter } from './common/errors.filter';
import type { AppConfig } from './config';

export async function createApp(config: AppConfig): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: ['error', 'warn', 'log'],
    // Meta signs its webhook over the exact bytes it sent (spec Part 26, signature verification).
    rawBody: true,
  });
  // JSON bodies up to 1 MB (Express's default is 100 kB): a long item's text (CONTENT_LIMITS) or the
  // cues of a subtitle (SUBTITLE_LIMITS) are larger. Files are uploaded as raw bodies, not JSON.
  app.useBodyParser('json', { limit: '1mb' });
  app.use(helmet());
  app.enableCors({
    origin: config.WEB_ORIGIN,
    credentials: true,
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Tenant-Id', 'X-Partner-Company-Id', 'X-MARIS-Session', 'X-MARIS-CSRF', 'X-File-Name', 'X-Document-Kind'],
    // The web app reads the file name of a downloaded report (Sprint 34).
    exposedHeaders: ['Content-Disposition'],
  });
  // Behind a reverse proxy set TRUST_PROXY so req.ip (used for rate limits and audit) is the client's.
  const trust = trustProxy(process.env.TRUST_PROXY);
  if (trust !== undefined) app.getHttpAdapter().getInstance().set('trust proxy', trust);
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ApiErrorFilter());
  app.enableShutdownHooks();
  return app;
}

/**
 * Express reads a number as "how many proxies in front", but a string as a list of proxy addresses:
 * TRUST_PROXY=1 from the environment must become the number 1, or no proxy is trusted and every
 * client looks like the proxy (one shared rate limit, the proxy's address in the audit log).
 */
export function trustProxy(value: string | undefined): number | boolean | string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  if (/^\d+$/.test(v)) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  return v;
}
