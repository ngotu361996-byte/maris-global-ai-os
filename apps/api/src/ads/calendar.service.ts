import { Inject, Injectable } from '@nestjs/common';
import { and, eq, ne, sql, type SQL } from 'drizzle-orm';
import { schema } from '@maris/db';
import type { CalendarEntry, CalendarPlatform, CalendarQuery, CalendarResponse } from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService } from '../db/db.service';
import { youtubeUrl } from '../google/youtube-publish.service';
import { tiktokUrl } from '../tiktok/rules';

const { metaPosts, metaAssets, contentItems, youtubeUploads, googleChannels, tiktokPosts, tiktokAccounts } = schema;

/** At most this many entries per platform in one answer. */
const MAX_PER_PLATFORM = 1000;

/** The date of an instant in a time zone (YYYY-MM-DD). */
export function dayInZone(at: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

/** Day after a YYYY-MM-DD date. */
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * The shared publishing calendar (M16): posts of Facebook and Instagram (Meta Center), videos of
 * YouTube (Google Center) and videos of TikTok (TikTok Center), scheduled or already out, on the
 * days of the market's time zone. Each platform shows only to people who can read it; cancelled
 * posts are left out. The calendar reads; changes are made in each platform's center.
 */
@Injectable()
export class CalendarService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
  ) {}

  async list(ctx: Ctx, q: CalendarQuery, can: (p: 'meta' | 'google' | 'tiktok') => boolean): Promise<CalendarResponse> {
    const tz = this.config.META_TIMEZONE;
    // The first and the last instant of the days asked, in the market's time zone.
    const start = sql`(${q.from}::date)::timestamp AT TIME ZONE ${tz}`;
    const end = sql`(${nextDay(q.to)}::date)::timestamp AT TIME ZONE ${tz}`;
    const within = (at: SQL) => and(sql`${at} >= ${start}`, sql`${at} < ${end}`);
    const hidden: CalendarPlatform[] = [];
    const entries: CalendarEntry[] = [];
    await this.db.withContext(ctx, async (tx) => {
      if (can('meta')) {
        const at = sql<Date>`coalesce(${metaPosts.publishedAt}, ${metaPosts.scheduledAt})`;
        const rows = await tx
          .select({ p: metaPosts, target: metaAssets.name, title: contentItems.title, at })
          .from(metaPosts)
          .innerJoin(metaAssets, eq(metaAssets.id, metaPosts.assetId))
          .innerJoin(contentItems, eq(contentItems.id, metaPosts.itemId))
          .where(and(eq(metaPosts.tenantId, ctx.tenantId), ne(metaPosts.status, 'cancelled'), within(at)))
          .orderBy(at)
          .limit(MAX_PER_PLATFORM);
        for (const r of rows)
          entries.push({
            id: r.p.id,
            platform: r.p.format.startsWith('ig_') ? 'instagram' : 'facebook',
            target: r.target,
            title: r.title,
            format: r.p.format,
            status: r.p.status,
            at: new Date(r.at).toISOString(),
            day: dayInZone(new Date(r.at), tz),
            itemId: r.p.itemId,
            link: r.p.permalink,
            error: r.p.status === 'failed' ? r.p.errorMessage : null,
          });
      } else hidden.push('facebook', 'instagram');

      if (can('google')) {
        const at = sql<Date>`coalesce(${youtubeUploads.publishAt}, ${youtubeUploads.publishedAt}, ${youtubeUploads.nextAttemptAt})`;
        const rows = await tx
          .select({ u: youtubeUploads, target: googleChannels.title, at })
          .from(youtubeUploads)
          .innerJoin(googleChannels, eq(googleChannels.id, youtubeUploads.channelId))
          .where(and(eq(youtubeUploads.tenantId, ctx.tenantId), ne(youtubeUploads.status, 'cancelled'), within(at)))
          .orderBy(at)
          .limit(MAX_PER_PLATFORM);
        for (const r of rows)
          entries.push({
            id: r.u.id,
            platform: 'youtube',
            target: r.target,
            title: r.u.title,
            format: r.u.format,
            status: r.u.status,
            at: new Date(r.at).toISOString(),
            day: dayInZone(new Date(r.at), tz),
            itemId: r.u.itemId,
            link: r.u.videoId ? youtubeUrl(r.u.videoId, r.u.format) : null,
            error: r.u.status === 'failed' ? r.u.errorMessage : null,
          });
      } else hidden.push('youtube');

      if (can('tiktok')) {
        const at = sql<Date>`coalesce(${tiktokPosts.publishedAt}, ${tiktokPosts.scheduledAt})`;
        const rows = await tx
          .select({ p: tiktokPosts, target: tiktokAccounts.displayName, username: tiktokAccounts.username, title: contentItems.title, at })
          .from(tiktokPosts)
          .innerJoin(tiktokAccounts, eq(tiktokAccounts.id, tiktokPosts.accountId))
          .innerJoin(contentItems, eq(contentItems.id, tiktokPosts.itemId))
          .where(and(eq(tiktokPosts.tenantId, ctx.tenantId), ne(tiktokPosts.status, 'cancelled'), within(at)))
          .orderBy(at)
          .limit(MAX_PER_PLATFORM);
        for (const r of rows)
          entries.push({
            id: r.p.id,
            platform: 'tiktok',
            target: r.target,
            title: r.p.title || r.title,
            format: r.p.mode,
            status: r.p.status,
            at: new Date(r.at).toISOString(),
            day: dayInZone(new Date(r.at), tz),
            itemId: r.p.itemId,
            link: r.p.postId ? tiktokUrl(r.username, r.p.postId) : null,
            error: r.p.status === 'failed' ? r.p.errorMessage : null,
          });
      } else hidden.push('tiktok');
    });
    entries.sort((a, b) => a.at.localeCompare(b.at) || a.platform.localeCompare(b.platform));
    return { from: q.from, to: q.to, timezone: tz, entries, hidden };
  }
}
