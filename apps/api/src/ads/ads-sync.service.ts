import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { and, eq, isNull, notInArray, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import { ADS_MULTI_LIMITS, type AdsMultiSyncResponse } from '@maris/contracts';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { GoogleApiService } from '../google/google-api.service';
import { dayIn } from '../meta/ads-analysis';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { clip, dayOf, fromMicros, num, statusOf, type AdsDay } from './rules';
import { TiktokAdsApiService, TiktokAdsError, type TiktokAdsCtx } from './tiktok-ads-api.service';

const { adsSettings, adsTiktokAuths, adsAccounts, adsCampaigns, adsCampaignDaily } = schema;

export type AdsAccountRow = typeof adsAccounts.$inferSelect;

export const TIKTOK_ADS_TOKEN_SCOPE = 'tiktok-ads';
const TICK_MS = 5 * 60_000;
const MAX_PAGES = 20;

interface GaqlPage<R> {
  results?: R[];
  nextPageToken?: string;
}

interface GoogleCustomerRow {
  customer?: { id?: string; descriptiveName?: string; currencyCode?: string; timeZone?: string; manager?: boolean; status?: string };
}

interface GoogleCampaignRow {
  campaign?: { id?: string; name?: string; status?: string; advertisingChannelType?: string };
  campaignBudget?: { amountMicros?: string };
}

interface GoogleDailyRow {
  campaign?: { id?: string };
  segments?: { date?: string };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string; conversions?: number; conversionsValue?: number };
}

interface TiktokCampaign {
  campaign_id?: string | number;
  campaign_name?: string;
  operation_status?: string;
  secondary_status?: string;
  objective_type?: string;
  budget?: number | string;
  budget_mode?: string;
}

interface TiktokReportRow {
  dimensions?: { campaign_id?: string | number; stat_time_day?: string };
  metrics?: Record<string, string | number | undefined>;
}

interface CampaignIn {
  externalId: string;
  name: string;
  status: string;
  channel: string | null;
  dailyBudget: number | null;
}

export const errMessage = (e: unknown) =>
  e instanceof HttpException
    ? String((e.getResponse() as { message?: string }).message ?? e.message)
    : e instanceof Error
      ? e.message
      : String(e);

/**
 * Reads Google Ads and TikTok Ads accounts into the ads schema (spec Parts 16, 17 and 19): the
 * account's name, currency, time zone and status, its campaigns, and the daily figures of the last
 * ADS_MULTI_LIMITS.days days. MARIS only reads; nothing is changed on either platform.
 */
@Injectable()
export class AdsSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(AdsSyncService.name);
  private timer: NodeJS.Timeout | null = null;
  private polling = false;
  private readonly running = new Set<string>();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly google: GoogleApiService,
    private readonly tiktok: TiktokAdsApiService,
    private readonly vault: SecretVaultService,
  ) {}

  onModuleInit(): void {
    if (!this.config.ADS_SYNC_MIN) return;
    this.timer = setInterval(() => void this.pollOnce().catch((e) => this.log.error(e)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Every enabled account whose last read is older than ADS_SYNC_MIN minutes. */
  async pollOnce(): Promise<number> {
    if (this.polling || !this.config.ADS_SYNC_MIN) return 0;
    this.polling = true;
    try {
      const rows = await this.db.withSystem('ads_sync', (tx) =>
        tx
          .select()
          .from(adsAccounts)
          .where(
            and(
              isNull(adsAccounts.removedAt),
              eq(adsAccounts.enabled, true),
              sql`(${adsAccounts.syncedAt} IS NULL OR ${adsAccounts.syncedAt} < now() - make_interval(mins => ${this.config.ADS_SYNC_MIN}))`,
            ),
          ),
      );
      let n = 0;
      for (const a of rows) {
        try {
          await this.syncAccount({ tenantId: a.tenantId, userId: null }, a);
          n++;
        } catch (e) {
          this.log.warn(`ads account ${a.id}: ${errMessage(e)}`);
        }
      }
      return n;
    } finally {
      this.polling = false;
    }
  }

  /** Reads one account. A failure is kept on the account and returned in errors. */
  async syncAccount(ctx: TiktokAdsCtx, a: AdsAccountRow): Promise<AdsMultiSyncResponse> {
    if (this.running.has(a.id))
      throw new HttpException({ code: 'ADS_SYNC_RUNNING', message: `MARIS đang đọc tài khoản ${a.name}` }, 409);
    this.running.add(a.id);
    const out: AdsMultiSyncResponse = { accounts: 1, campaigns: 0, days: 0, errors: [] };
    try {
      try {
        if (a.platform === 'google_ads') await this.syncGoogle(ctx, a, out);
        else await this.syncTiktok(ctx, a, out);
      } catch (e) {
        out.errors.push(`${a.name}: ${errMessage(e)}`);
      }
      await this.db.withContext(ctx, (tx) =>
        tx
          .update(adsAccounts)
          .set({
            syncedAt: new Date(),
            syncError: out.errors.length ? clip(out.errors.map((x) => x.replace(`${a.name}: `, '')).join('; '), 500) : null,
          })
          .where(eq(adsAccounts.id, a.id)),
      );
      return out;
    } finally {
      this.running.delete(a.id);
    }
  }

  // ---------------------------------------------------------------------------------- Google Ads

  /** The developer token named in the settings, from the Secret Vault. */
  async googleDevToken(tx: Tx, tenantId: string): Promise<string> {
    const [s] = await tx.select().from(adsSettings).where(eq(adsSettings.tenantId, tenantId));
    if (!s?.googleDevTokenSecret)
      throw new HttpException(
        { code: 'ADS_GOOGLE_DEV_TOKEN_MISSING', message: 'Chưa đặt developer token Google Ads trong phần Cài đặt' },
        409,
      );
    return this.vault.resolveByName(tx, tenantId, s.googleDevTokenSecret);
  }

  /** One GAQL search, all pages. */
  async gaql<R>(
    ctx: TiktokAdsCtx,
    connectionId: string,
    devToken: string,
    customerId: string,
    loginCustomerId: string | null,
    query: string,
    priority: 'normal' | 'background' = 'background',
  ): Promise<R[]> {
    const out: R[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await this.google.call<GaqlPage<R>>(ctx, {
        service: 'google_ads',
        priority,
        method: 'POST',
        host: 'google_ads',
        path: `/${this.config.GOOGLE_ADS_API_VERSION}/customers/${customerId}/googleAds:search`,
        json: pageToken ? { query, pageToken } : { query },
        headers: {
          'developer-token': devToken,
          ...(loginCustomerId ? { 'login-customer-id': loginCustomerId } : {}),
        },
        auth: { kind: 'connection', connectionId },
      });
      out.push(...(res.body.results ?? []));
      pageToken = res.body.nextPageToken || undefined;
      if (!pageToken) break;
    }
    return out;
  }

  private async syncGoogle(ctx: TiktokAdsCtx, a: AdsAccountRow, out: AdsMultiSyncResponse) {
    const devToken = await this.db.withContext(ctx, (tx) => this.googleDevToken(tx, ctx.tenantId));
    const q = <R>(query: string) => this.gaql<R>(ctx, a.googleConnectionId!, devToken, a.externalId, a.loginCustomerId, query);
    const [cust] = await q<GoogleCustomerRow>(
      'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager, customer.status FROM customer',
    );
    const tz = cust?.customer?.timeZone ?? a.timeZone;
    const camps = await q<GoogleCampaignRow>(
      "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED'",
    );
    const until = dayIn(tz, new Date());
    const since = dayIn(tz, new Date(), ADS_MULTI_LIMITS.days - 1);
    const daily = await q<GoogleDailyRow>(
      `SELECT campaign.id, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${since}' AND '${until}'`,
    );
    const campaigns: CampaignIn[] = camps
      .filter((r) => /^[0-9]{1,30}$/.test(String(r.campaign?.id ?? '')))
      .map((r) => ({
        externalId: String(r.campaign!.id),
        name: clip(r.campaign?.name || `Chiến dịch ${r.campaign!.id}`, 400),
        status: statusOf(r.campaign?.status),
        channel: r.campaign?.advertisingChannelType ? clip(r.campaign.advertisingChannelType, 60) : null,
        dailyBudget: r.campaignBudget?.amountMicros !== undefined ? fromMicros(r.campaignBudget.amountMicros) : null,
      }));
    const days = daily
      .map((r) => ({
        externalId: String(r.campaign?.id ?? ''),
        day: dayOf(r.segments?.date),
        f: {
          spend: fromMicros(r.metrics?.costMicros),
          impressions: Math.round(num(r.metrics?.impressions)),
          clicks: Math.round(num(r.metrics?.clicks)),
          conversions: num(r.metrics?.conversions),
          conversionValue: num(r.metrics?.conversionsValue),
        },
      }))
      .filter((d): d is typeof d & { day: string } => d.day !== null && /^[0-9]{1,30}$/.test(d.externalId));
    const c = cust?.customer;
    await this.store(ctx, a, {
      name: c?.descriptiveName ? clip(c.descriptiveName, 300) : a.name,
      currency: c?.currencyCode && /^[A-Z]{3}$/.test(c.currencyCode) ? c.currencyCode : a.currency,
      timeZone: tz ? clip(tz, 60) : null,
      platformStatus: c?.status ? clip(c.status, 60) : a.platformStatus,
    }, campaigns, days, out);
  }

  // ---------------------------------------------------------------------------------- TikTok Ads

  async tiktokToken(tx: Tx, tenantId: string, authId: string): Promise<string> {
    const [t] = await tx
      .select()
      .from(adsTiktokAuths)
      .where(and(eq(adsTiktokAuths.id, authId), eq(adsTiktokAuths.tenantId, tenantId)));
    if (!t || t.status === 'removed' || !t.tokenSealed)
      throw new HttpException({ code: 'ADS_TIKTOK_NOT_CONNECTED', message: 'Không tìm thấy kết nối TikTok Ads' }, 404);
    if (t.status !== 'active')
      throw new HttpException(
        { code: 'ADS_TIKTOK_NOT_CONNECTED', message: 'Kết nối TikTok Ads đã hết hiệu lực, cần kết nối lại' },
        409,
      );
    return this.vault.openFor(TIKTOK_ADS_TOKEN_SCOPE, tenantId, t.id, t.tokenSealed);
  }

  private async syncTiktok(ctx: TiktokAdsCtx, a: AdsAccountRow, out: AdsMultiSyncResponse) {
    const token = await this.db.withContext(ctx, (tx) => this.tiktokToken(tx, ctx.tenantId, a.tiktokAuthId!));
    try {
      const info = await this.tiktok.call<{ list?: { advertiser_id?: string; name?: string; currency?: string; timezone?: string; display_timezone?: string; status?: string }[] }>(ctx, {
        method: 'GET',
        path: '/advertiser/info/',
        params: { advertiser_ids: JSON.stringify([a.externalId]), fields: JSON.stringify(['name', 'currency', 'timezone', 'display_timezone', 'status']) },
        token,
      });
      const adv = info.list?.find((x) => String(x.advertiser_id) === a.externalId) ?? info.list?.[0];
      const tz = adv?.display_timezone || adv?.timezone || a.timeZone;
      const camps: TiktokCampaign[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await this.tiktok.call<{ list?: TiktokCampaign[]; page_info?: { total_page?: number } }>(ctx, {
          method: 'GET',
          path: '/campaign/get/',
          params: { advertiser_id: a.externalId, page, page_size: 1000 },
          token,
        });
        camps.push(...(r.list ?? []));
        if (page >= (r.page_info?.total_page ?? 1)) break;
      }
      const until = dayIn(tz, new Date());
      const since = dayIn(tz, new Date(), ADS_MULTI_LIMITS.days - 1);
      const rows: TiktokReportRow[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const r = await this.tiktok.call<{ list?: TiktokReportRow[]; page_info?: { total_page?: number } }>(ctx, {
          method: 'GET',
          path: '/report/integrated/get/',
          params: {
            advertiser_id: a.externalId,
            report_type: 'BASIC',
            data_level: 'AUCTION_CAMPAIGN',
            dimensions: JSON.stringify(['campaign_id', 'stat_time_day']),
            metrics: JSON.stringify(['spend', 'impressions', 'clicks', 'conversion']),
            start_date: since,
            end_date: until,
            page,
            page_size: 1000,
          },
          token,
        });
        rows.push(...(r.list ?? []));
        if (page >= (r.page_info?.total_page ?? 1)) break;
      }
      const campaigns: CampaignIn[] = camps
        .filter((c) => /^[0-9]{1,30}$/.test(String(c.campaign_id ?? '')))
        .filter((c) => !String(c.secondary_status ?? '').includes('DELETE'))
        .map((c) => ({
          externalId: String(c.campaign_id),
          name: clip(c.campaign_name || `Chiến dịch ${c.campaign_id}`, 400),
          status: statusOf(c.operation_status),
          channel: c.objective_type ? clip(c.objective_type, 60) : null,
          dailyBudget: c.budget_mode === 'BUDGET_MODE_DAY' && num(c.budget) > 0 ? Math.round(num(c.budget) * 100) / 100 : null,
        }));
      const days = rows
        .map((r) => ({
          externalId: String(r.dimensions?.campaign_id ?? ''),
          day: dayOf(r.dimensions?.stat_time_day),
          f: {
            spend: Math.round(num(r.metrics?.spend) * 100) / 100,
            impressions: Math.round(num(r.metrics?.impressions)),
            clicks: Math.round(num(r.metrics?.clicks)),
            conversions: num(r.metrics?.conversion),
            conversionValue: 0,
          },
        }))
        .filter((d): d is typeof d & { day: string } => d.day !== null && /^[0-9]{1,30}$/.test(d.externalId));
      await this.store(ctx, a, {
        name: adv?.name ? clip(adv.name, 300) : a.name,
        currency: adv?.currency && /^[A-Z]{3}$/.test(adv.currency) ? adv.currency : a.currency,
        timeZone: tz ? clip(tz, 60) : null,
        platformStatus: adv?.status ? clip(adv.status, 60) : a.platformStatus,
      }, campaigns, days, out);
    } catch (e) {
      if (e instanceof TiktokAdsError && e.kind === 'token')
        await this.db.withContext(ctx, (tx) =>
          tx
            .update(adsTiktokAuths)
            .set({ status: 'invalid', error: clip(errMessage(e), 500) })
            .where(eq(adsTiktokAuths.id, a.tiktokAuthId!)),
        );
      throw e;
    }
  }

  // ------------------------------------------------------------------------------------ storing

  private async store(
    ctx: TiktokAdsCtx,
    a: AdsAccountRow,
    info: Pick<AdsAccountRow, 'name' | 'currency' | 'timeZone' | 'platformStatus'>,
    campaigns: CampaignIn[],
    days: { externalId: string; day: string; f: AdsDay }[],
    out: AdsMultiSyncResponse,
  ) {
    await this.db.withContext(ctx, async (tx) => {
      await tx.update(adsAccounts).set(info).where(eq(adsAccounts.id, a.id));
      const ids = new Map<string, string>();
      for (const c of campaigns) {
        const set = {
          name: c.name,
          status: c.status,
          channel: c.channel,
          dailyBudget: c.dailyBudget === null ? null : Math.min(c.dailyBudget, 1e15).toFixed(2),
        };
        const [row] = await tx
          .insert(adsCampaigns)
          .values({ id: uuidv7(), tenantId: ctx.tenantId, accountId: a.id, externalId: c.externalId, ...set })
          .onConflictDoUpdate({
            target: [adsCampaigns.accountId, adsCampaigns.externalId],
            set: { ...set, present: true, syncedAt: new Date() },
          })
          .returning({ id: adsCampaigns.id });
        ids.set(c.externalId, row!.id);
      }
      await tx
        .update(adsCampaigns)
        .set({ present: false })
        .where(
          and(
            eq(adsCampaigns.accountId, a.id),
            campaigns.length ? notInArray(adsCampaigns.externalId, campaigns.map((c) => c.externalId)) : undefined,
          ),
        );
      // Figures of a campaign no longer listed (removed) still count for the days it spent.
      const known = await tx
        .select({ id: adsCampaigns.id, externalId: adsCampaigns.externalId })
        .from(adsCampaigns)
        .where(eq(adsCampaigns.accountId, a.id));
      for (const k of known) if (!ids.has(k.externalId)) ids.set(k.externalId, k.id);
      for (const d of days) {
        const campaignId = ids.get(d.externalId);
        if (!campaignId) continue;
        const values = {
          spend: Math.min(d.f.spend, 1e15).toFixed(2),
          impressions: d.f.impressions,
          clicks: d.f.clicks,
          conversions: Math.min(d.f.conversions, 1e11).toFixed(2),
          conversionValue: Math.min(d.f.conversionValue, 1e15).toFixed(2),
        };
        await tx
          .insert(adsCampaignDaily)
          .values({ campaignId, tenantId: ctx.tenantId, accountId: a.id, day: d.day, ...values })
          .onConflictDoUpdate({ target: [adsCampaignDaily.campaignId, adsCampaignDaily.day], set: values });
      }
    });
    out.campaigns += campaigns.length;
    out.days += days.length;
  }
}
