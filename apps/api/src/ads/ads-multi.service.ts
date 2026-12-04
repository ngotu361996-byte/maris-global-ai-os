import { BadRequestException, HttpException, Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import { schema, uuidv7 } from '@maris/db';
import {
  ADS_MULTI_LIMITS,
  ADS_PLATFORM_LABEL,
  GOOGLE_SERVICES,
  type AddGoogleAdsAccount,
  type AddTiktokAdsAccount,
  type AdsAccountResponse,
  type AdsMultiCampaignRow,
  type AdsMultiReportQuery,
  type AdsMultiReportResponse,
  type AdsMultiStatusResponse,
  type AdsMultiSyncResponse,
  type AdsPlatformKey,
  type AdsSettingsInput,
  type GoogleAdsCustomerResponse,
  type TiktokAdsCallback,
  type TiktokAdvertiserResponse,
} from '@maris/contracts';
import type { Ctx } from '../ai/chat.service';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, type AppConfig } from '../config';
import { DbService, type Tx } from '../db/db.service';
import { GoogleApiService } from '../google/google-api.service';
import { dayIn, daysBetween, toMajor } from '../meta/ads-analysis';
import { RedisService } from '../redis/redis.module';
import { SecretVaultService } from '../secrets/secret-vault.service';
import { AdsSyncService, errMessage, TIKTOK_ADS_TOKEN_SCOPE, type AdsAccountRow } from './ads-sync.service';
import {
  addDay,
  alertsFor,
  clip,
  customerIdOf,
  totalsOf,
  ZERO_DAY,
  type AdsDay,
  type CampaignForAlerts,
} from './rules';
import { TiktokAdsApiService } from './tiktok-ads-api.service';

const {
  adsSettings,
  adsTiktokAuths,
  adsAccounts,
  adsCampaigns,
  adsCampaignDaily,
  googleConnections,
  secrets,
  metaAssets,
  metaAdObjects,
  metaAdInsights,
} = schema;

const ADS_SCOPE = GOOGLE_SERVICES.google_ads.scopes[0]!;
const STATE_TTL_SEC = 600;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
/** Accounts read from a list of accessible customers, at most. */
const MAX_CUSTOMERS = 50;

const fail = (status: number, code: string, message: string) => new HttpException({ code, message }, status);

interface GoogleCustomerRow {
  customer?: { id?: string; descriptiveName?: string; currencyCode?: string; manager?: boolean };
}
interface GoogleClientRow {
  customerClient?: { id?: string; descriptiveName?: string; currencyCode?: string; manager?: boolean; level?: string | number };
}

/**
 * Google Ads and TikTok Ads in the Ads Command Center (spec Parts 16, 17 and 19). Reading needs
 * ads.read; settings, connecting and removing accounts and reading now need ads.manage. MARIS
 * only reads from both platforms. The report puts Meta's figures (Sprint 25) beside them; spend in
 * different currencies is never added up.
 */
@Injectable()
export class AdsMultiService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly vault: SecretVaultService,
    private readonly tiktok: TiktokAdsApiService,
    private readonly syncer: AdsSyncService,
    private readonly google: GoogleApiService,
  ) {}

  get tiktokRedirectUri(): string {
    return `${this.config.WEB_ORIGIN.replace(/\/$/, '')}/ads/tiktok/callback`;
  }

  // ------------------------------------------------------------------------------------ status

  async status(ctx: Ctx, canManage = true): Promise<AdsMultiStatusResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const [s] = await tx.select().from(adsSettings).where(eq(adsSettings.tenantId, ctx.tenantId));
      const names = [s?.googleDevTokenSecret, s?.tiktokSecretName].filter((n): n is string => !!n);
      const found = names.length
        ? await tx
            .select({ name: secrets.name })
            .from(secrets)
            .where(and(eq(secrets.tenantId, ctx.tenantId), inArray(secrets.name, names), isNull(secrets.deletedAt)))
        : [];
      const have = new Set(found.map((f) => f.name));
      const conns = await tx
        .select()
        .from(googleConnections)
        .where(and(eq(googleConnections.tenantId, ctx.tenantId), eq(googleConnections.status, 'active')))
        .orderBy(asc(googleConnections.email));
      const auths = await tx
        .select()
        .from(adsTiktokAuths)
        .where(and(eq(adsTiktokAuths.tenantId, ctx.tenantId), ne(adsTiktokAuths.status, 'removed')))
        .orderBy(asc(adsTiktokAuths.connectedAt));
      return {
        settings: {
          googleDevTokenSecret: s?.googleDevTokenSecret ?? null,
          googleDevTokenFound: !!s?.googleDevTokenSecret && have.has(s.googleDevTokenSecret),
          tiktokAppId: s?.tiktokAppId ?? null,
          tiktokSecretName: s?.tiktokSecretName ?? null,
          tiktokSecretFound: !!s?.tiktokSecretName && have.has(s.tiktokSecretName),
        },
        googleAccounts: conns.map((c) => ({ id: c.id, email: c.email, googleAds: c.scopes.includes(ADS_SCOPE) })),
        tiktokAuths: auths.map((t) => ({
          id: t.id,
          status: t.status,
          advertiserIds: t.advertiserIds,
          connectedAt: t.connectedAt.toISOString(),
          error: t.error,
        })),
        accounts: await this.accountsOut(tx, ctx.tenantId),
        tiktokRedirectUri: this.tiktokRedirectUri,
        syncEveryMin: this.config.ADS_SYNC_MIN,
        canManage,
      };
    });
  }

  async updateSettings(ctx: Ctx, input: AdsSettingsInput): Promise<AdsMultiStatusResponse> {
    await this.db.withContext(ctx, async (tx) => {
      const set: Partial<typeof adsSettings.$inferInsert> = { updatedBy: ctx.userId, updatedAt: new Date() };
      if (input.googleDevTokenSecret !== undefined) set.googleDevTokenSecret = input.googleDevTokenSecret;
      if (input.tiktokAppId !== undefined) set.tiktokAppId = input.tiktokAppId;
      if (input.tiktokSecretName !== undefined) set.tiktokSecretName = input.tiktokSecretName;
      await tx
        .insert(adsSettings)
        .values({ tenantId: ctx.tenantId, updatedBy: ctx.userId, ...set })
        .onConflictDoUpdate({ target: adsSettings.tenantId, set });
      // Names only: the secrets themselves stay in the Secret Vault.
      await this.log(tx, ctx, 'ads.settings_updated', 'ads_settings', ctx.tenantId, { ...input });
    });
    return this.status(ctx);
  }

  // -------------------------------------------------------------------------------- Google Ads

  /** The ad accounts the Google account can reach, with the client accounts of managers. */
  async googleCustomers(ctx: Ctx, connectionId: string): Promise<GoogleAdsCustomerResponse[]> {
    const { devToken, added } = await this.db.withContext(ctx, async (tx) => {
      await this.googleConnection(tx, ctx.tenantId, connectionId);
      const devToken = await this.syncer.googleDevToken(tx, ctx.tenantId);
      const rows = await tx
        .select({ id: adsAccounts.externalId })
        .from(adsAccounts)
        .where(and(eq(adsAccounts.tenantId, ctx.tenantId), eq(adsAccounts.platform, 'google_ads'), isNull(adsAccounts.removedAt)));
      return { devToken, added: new Set(rows.map((r) => r.id)) };
    });
    const list = await this.google.call<{ resourceNames?: string[] }>(ctx, {
      service: 'google_ads',
      priority: 'normal',
      method: 'GET',
      host: 'google_ads',
      path: `/${this.config.GOOGLE_ADS_API_VERSION}/customers:listAccessibleCustomers`,
      headers: { 'developer-token': devToken },
      auth: { kind: 'connection', connectionId },
    });
    const ids = (list.body.resourceNames ?? []).map(customerIdOf).filter((x): x is string => !!x).slice(0, MAX_CUSTOMERS);
    const out = new Map<string, GoogleAdsCustomerResponse>();
    for (const id of ids) {
      let row: GoogleCustomerRow | undefined;
      try {
        [row] = await this.syncer.gaql<GoogleCustomerRow>(
          ctx,
          connectionId,
          devToken,
          id,
          null,
          'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer',
          'normal',
        );
      } catch {
        // A cancelled or not yet enabled account cannot be read; it is left out.
        continue;
      }
      const c = row?.customer;
      if (!c) continue;
      if (!out.has(id))
        out.set(id, {
          customerId: id,
          name: clip(c.descriptiveName || `Tài khoản ${id}`, 300),
          currency: c.currencyCode ?? null,
          manager: !!c.manager,
          loginCustomerId: null,
          added: added.has(id),
        });
      if (!c.manager) continue;
      const clients = await this.syncer
        .gaql<GoogleClientRow>(
          ctx,
          connectionId,
          devToken,
          id,
          id,
          'SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.manager, customer_client.level FROM customer_client WHERE customer_client.level <= 1',
          'normal',
        )
        .catch(() => [] as GoogleClientRow[]);
      for (const cl of clients) {
        const cid = String(cl.customerClient?.id ?? '');
        if (!/^[0-9]{10}$/.test(cid) || cid === id || out.has(cid)) continue;
        out.set(cid, {
          customerId: cid,
          name: clip(cl.customerClient?.descriptiveName || `Tài khoản ${cid}`, 300),
          currency: cl.customerClient?.currencyCode ?? null,
          manager: !!cl.customerClient?.manager,
          loginCustomerId: id,
          added: added.has(cid),
        });
      }
    }
    return [...out.values()].sort((a, b) => Number(a.manager) - Number(b.manager) || a.name.localeCompare(b.name));
  }

  async addGoogle(ctx: Ctx, input: AddGoogleAdsAccount): Promise<AdsAccountResponse> {
    const devToken = await this.db.withContext(ctx, async (tx) => {
      await this.googleConnection(tx, ctx.tenantId, input.connectionId);
      await this.roomFor(tx, ctx.tenantId, 'google_ads', input.customerId);
      return this.syncer.googleDevToken(tx, ctx.tenantId);
    });
    // Check the account can be read through this access before adding it.
    const [row] = await this.syncer.gaql<GoogleCustomerRow>(
      ctx,
      input.connectionId,
      devToken,
      input.customerId,
      input.loginCustomerId,
      'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer',
      'normal',
    );
    const c = row?.customer;
    if (!c) throw fail(404, 'ADS_GOOGLE_NOT_FOUND', 'Google không trả về tài khoản này');
    if (c.manager)
      throw fail(400, 'ADS_GOOGLE_MANAGER', 'Đây là tài khoản người quản lý (MCC); hãy thêm các tài khoản quảng cáo bên dưới nó');
    const id = await this.db.withContext(ctx, async (tx) => {
      await this.roomFor(tx, ctx.tenantId, 'google_ads', input.customerId);
      const id = uuidv7();
      const name = clip(c.descriptiveName || `Tài khoản ${input.customerId}`, 300);
      await tx.insert(adsAccounts).values({
        id,
        tenantId: ctx.tenantId,
        platform: 'google_ads',
        externalId: input.customerId,
        name,
        currency: c.currencyCode && /^[A-Z]{3}$/.test(c.currencyCode) ? c.currencyCode : null,
        googleConnectionId: input.connectionId,
        loginCustomerId: input.loginCustomerId,
        createdBy: ctx.userId,
      });
      await this.log(tx, ctx, 'ads.account_added', 'ads_account', id, {
        platform: 'google_ads',
        externalId: input.customerId,
        name,
        loginCustomerId: input.loginCustomerId,
      });
      return id;
    });
    return this.readAndOut(ctx, id);
  }

  // -------------------------------------------------------------------------------- TikTok Ads

  async tiktokStart(ctx: Ctx): Promise<{ url: string }> {
    const app = await this.db.withContext(ctx, (tx) => this.tiktokApp(tx, ctx.tenantId));
    const state = randomBytes(32).toString('base64url');
    await this.redis.client.set(
      `tiktok_ads:oauth:${sha(state)}`,
      JSON.stringify({ tenantId: ctx.tenantId, userId: ctx.userId }),
      'EX',
      STATE_TTL_SEC,
    );
    const url = new URL(`${this.config.TIKTOK_BUSINESS_URL.replace(/\/$/, '')}/portal/auth`);
    url.search = new URLSearchParams({ app_id: app.appId, state, redirect_uri: this.tiktokRedirectUri }).toString();
    return { url: url.toString() };
  }

  async tiktokCallback(ctx: Ctx, input: TiktokAdsCallback): Promise<AdsMultiStatusResponse> {
    const saved = await this.redis.client.getdel(`tiktok_ads:oauth:${sha(input.state)}`);
    const who = saved ? (JSON.parse(saved) as { tenantId: string; userId: string }) : null;
    if (!who || who.tenantId !== ctx.tenantId || who.userId !== ctx.userId)
      throw new BadRequestException({
        code: 'ADS_TIKTOK_STATE_INVALID',
        message: 'Phiên đăng nhập TikTok for Business không hợp lệ hoặc đã quá 10 phút. Bấm Kết nối lại.',
      });
    const app = await this.db.withContext(ctx, (tx) => this.tiktokApp(tx, ctx.tenantId));
    const data = await this.tiktok.call<{ access_token?: string; advertiser_ids?: (string | number)[] }>(ctx, {
      method: 'POST',
      path: '/oauth2/access_token/',
      json: { app_id: app.appId, secret: app.secret, auth_code: input.authCode },
    });
    if (!data.access_token) throw fail(502, 'TIKTOK_ADS_API_ERROR', 'TikTok không trả về mã truy cập');
    const advertiserIds = (data.advertiser_ids ?? []).map(String).filter((x) => /^[0-9]{1,30}$/.test(x)).slice(0, 200);
    await this.db.withContext(ctx, async (tx) => {
      const id = uuidv7();
      await tx.insert(adsTiktokAuths).values({
        id,
        tenantId: ctx.tenantId,
        tokenSealed: this.vault.sealFor(TIKTOK_ADS_TOKEN_SCOPE, ctx.tenantId, id, data.access_token!),
        advertiserIds,
        connectedBy: ctx.userId,
      });
      await this.log(tx, ctx, 'ads.tiktok_connected', 'ads_tiktok_auth', id, { advertisers: advertiserIds.length });
    });
    return this.status(ctx);
  }

  async tiktokAdvertisers(ctx: Ctx, authId: string): Promise<TiktokAdvertiserResponse[]> {
    const { app, token, added } = await this.db.withContext(ctx, async (tx) => {
      const app = await this.tiktokApp(tx, ctx.tenantId);
      const token = await this.syncer.tiktokToken(tx, ctx.tenantId, authId);
      const rows = await tx
        .select({ id: adsAccounts.externalId })
        .from(adsAccounts)
        .where(and(eq(adsAccounts.tenantId, ctx.tenantId), eq(adsAccounts.platform, 'tiktok_ads'), isNull(adsAccounts.removedAt)));
      return { app, token, added: new Set(rows.map((r) => r.id)) };
    });
    const data = await this.tiktok.call<{ list?: { advertiser_id?: string | number; advertiser_name?: string }[] }>(ctx, {
      method: 'GET',
      path: '/oauth2/advertiser/get/',
      params: { app_id: app.appId, secret: app.secret },
      token,
    });
    return (data.list ?? [])
      .filter((a) => /^[0-9]{1,30}$/.test(String(a.advertiser_id ?? '')))
      .map((a) => ({
        advertiserId: String(a.advertiser_id),
        name: clip(a.advertiser_name || `Nhà quảng cáo ${a.advertiser_id}`, 300),
        added: added.has(String(a.advertiser_id)),
      }));
  }

  async addTiktok(ctx: Ctx, input: AddTiktokAdsAccount): Promise<AdsAccountResponse> {
    const list = await this.tiktokAdvertisers(ctx, input.authId);
    const adv = list.find((a) => a.advertiserId === input.advertiserId);
    if (!adv) throw fail(404, 'ADS_TIKTOK_NOT_FOUND', 'Lần đăng nhập TikTok này không có nhà quảng cáo đó');
    const id = await this.db.withContext(ctx, async (tx) => {
      await this.roomFor(tx, ctx.tenantId, 'tiktok_ads', input.advertiserId);
      const id = uuidv7();
      await tx.insert(adsAccounts).values({
        id,
        tenantId: ctx.tenantId,
        platform: 'tiktok_ads',
        externalId: input.advertiserId,
        name: adv.name,
        tiktokAuthId: input.authId,
        createdBy: ctx.userId,
      });
      await this.log(tx, ctx, 'ads.account_added', 'ads_account', id, {
        platform: 'tiktok_ads',
        externalId: input.advertiserId,
        name: adv.name,
      });
      return id;
    });
    return this.readAndOut(ctx, id);
  }

  async removeTiktokAuth(ctx: Ctx, authId: string): Promise<void> {
    await this.db.withContext(ctx, async (tx) => {
      const [t] = await tx
        .select()
        .from(adsTiktokAuths)
        .where(and(eq(adsTiktokAuths.id, authId), eq(adsTiktokAuths.tenantId, ctx.tenantId), ne(adsTiktokAuths.status, 'removed')));
      if (!t) throw fail(404, 'ADS_TIKTOK_NOT_CONNECTED', 'Không tìm thấy kết nối TikTok Ads');
      await tx.update(adsTiktokAuths).set({ status: 'removed', tokenSealed: null }).where(eq(adsTiktokAuths.id, authId));
      const gone = await tx
        .update(adsAccounts)
        .set({ removedAt: new Date(), enabled: false })
        .where(and(eq(adsAccounts.tiktokAuthId, authId), isNull(adsAccounts.removedAt)))
        .returning({ id: adsAccounts.id });
      await this.log(tx, ctx, 'ads.tiktok_disconnected', 'ads_tiktok_auth', authId, { accountsRemoved: gone.length });
    });
  }

  // ---------------------------------------------------------------------------------- accounts

  async updateAccount(ctx: Ctx, id: string, enabled: boolean): Promise<AdsAccountResponse> {
    await this.db.withContext(ctx, async (tx) => {
      const a = await this.account(tx, ctx.tenantId, id);
      await tx.update(adsAccounts).set({ enabled }).where(eq(adsAccounts.id, id));
      await this.log(tx, ctx, 'ads.account_updated', 'ads_account', id, { platform: a.platform, from: a.enabled, to: enabled });
    });
    return this.db.withContext(ctx, async (tx) => (await this.accountsOut(tx, ctx.tenantId, id))[0]!);
  }

  async removeAccount(ctx: Ctx, id: string): Promise<void> {
    await this.db.withContext(ctx, async (tx) => {
      const a = await this.account(tx, ctx.tenantId, id);
      await tx.update(adsAccounts).set({ removedAt: new Date(), enabled: false }).where(eq(adsAccounts.id, id));
      await this.log(tx, ctx, 'ads.account_removed', 'ads_account', id, { platform: a.platform, externalId: a.externalId, name: a.name });
    });
  }

  /** Reads now: one account, or every enabled account. */
  async syncNow(ctx: Ctx, id?: string): Promise<AdsMultiSyncResponse> {
    const rows = await this.db.withContext(ctx, async (tx) =>
      id
        ? [await this.account(tx, ctx.tenantId, id)]
        : tx
            .select()
            .from(adsAccounts)
            .where(and(eq(adsAccounts.tenantId, ctx.tenantId), isNull(adsAccounts.removedAt), eq(adsAccounts.enabled, true))),
    );
    const out: AdsMultiSyncResponse = { accounts: 0, campaigns: 0, days: 0, errors: [] };
    for (const a of rows) {
      try {
        const r = await this.syncer.syncAccount(ctx, a);
        out.accounts += r.accounts;
        out.campaigns += r.campaigns;
        out.days += r.days;
        out.errors.push(...r.errors);
      } catch (e) {
        out.errors.push(`${a.name}: ${errMessage(e)}`);
      }
    }
    return out;
  }

  // ------------------------------------------------------------------------------------ report

  async report(ctx: Ctx, q: AdsMultiReportQuery): Promise<AdsMultiReportResponse> {
    return this.db.withContext(ctx, async (tx) => {
      const now = new Date();
      const tz = this.config.META_TIMEZONE;
      const want = (p: AdsPlatformKey) => !q.platform || q.platform === p;
      const campaigns: (AdsMultiCampaignRow & { _days: AdsDay[] })[] = [];
      const byPlatform = new Map<string, { platform: AdsPlatformKey; currency: string; accounts: Set<string>; campaigns: number; sum: AdsDay }>();
      const daily = new Map<string, { day: string; platform: AdsPlatformKey; currency: string; spend: number }>();
      const forAlerts: CampaignForAlerts[] = [];

      const addCampaign = (
        platform: AdsPlatformKey,
        acc: { id: string; name: string; currency: string; timeZone: string | null },
        c: { id: string; name: string; status: string; channel: string | null; dailyBudget: number | null },
        figures: Map<string, AdsDay>,
      ) => {
        const until = dayIn(acc.timeZone, now);
        const since = dayIn(acc.timeZone, now, q.days - 1);
        let sum = ZERO_DAY;
        // 14 days for the alerts, whatever the period shown; days without figures count as zero.
        const series = daysBetween(dayIn(acc.timeZone, now, 13), until).map((day) => figures.get(day) ?? ZERO_DAY);
        for (const [day, f] of figures) {
          if (day > until || day < since) continue;
          sum = addDay(sum, f);
          const k = `${day}|${platform}|${acc.currency}`;
          const d = daily.get(k) ?? { day, platform, currency: acc.currency, spend: 0 };
          d.spend = Math.round((d.spend + f.spend) * 100) / 100;
          daily.set(k, d);
        }
        const pk = `${platform}|${acc.currency}`;
        const p = byPlatform.get(pk) ?? { platform, currency: acc.currency, accounts: new Set<string>(), campaigns: 0, sum: ZERO_DAY };
        p.accounts.add(acc.id);
        p.campaigns++;
        p.sum = addDay(p.sum, sum);
        byPlatform.set(pk, p);
        campaigns.push({
          platform,
          id: c.id,
          accountId: acc.id,
          accountName: acc.name,
          currency: acc.currency,
          name: c.name,
          status: c.status,
          channel: c.channel,
          dailyBudget: c.dailyBudget,
          ...totalsOf(sum),
          _days: series,
        });
      };

      // Google Ads and TikTok Ads
      const accounts = await tx
        .select()
        .from(adsAccounts)
        .where(and(eq(adsAccounts.tenantId, ctx.tenantId), isNull(adsAccounts.removedAt), eq(adsAccounts.enabled, true)))
        .orderBy(asc(adsAccounts.name));
      const shown = accounts.filter((a) => want(a.platform));
      const oldest = dayIn(tz, now, Math.max(q.days, 14) + 1);
      for (const a of shown) {
        const camps = await tx.select().from(adsCampaigns).where(eq(adsCampaigns.accountId, a.id));
        const rows = await tx
          .select()
          .from(adsCampaignDaily)
          .where(and(eq(adsCampaignDaily.accountId, a.id), gte(adsCampaignDaily.day, oldest)));
        const by = new Map<string, Map<string, AdsDay>>();
        for (const r of rows) {
          const m = by.get(r.campaignId) ?? new Map<string, AdsDay>();
          m.set(r.day, {
            spend: Number(r.spend),
            impressions: r.impressions,
            clicks: r.clicks,
            conversions: Number(r.conversions),
            conversionValue: Number(r.conversionValue),
          });
          by.set(r.campaignId, m);
        }
        const acc = { id: a.id, name: a.name, currency: a.currency ?? '—', timeZone: a.timeZone };
        for (const c of camps) {
          if (!c.present && !by.has(c.id)) continue;
          const row = {
            id: c.id,
            name: c.name,
            status: c.present ? c.status : 'REMOVED',
            channel: c.channel,
            dailyBudget: c.dailyBudget === null ? null : Number(c.dailyBudget),
          };
          addCampaign(a.platform, acc, row, by.get(c.id) ?? new Map());
        }
      }

      // Meta (figures read by the Meta Ads Command Center)
      if (want('meta')) {
        const metaAccounts = await tx
          .select()
          .from(metaAssets)
          .where(
            and(
              eq(metaAssets.tenantId, ctx.tenantId),
              eq(metaAssets.kind, 'ad_account'),
              eq(metaAssets.enabled, true),
              isNull(metaAssets.removedAt),
            ),
          )
          .orderBy(asc(metaAssets.name));
        for (const a of metaAccounts) {
          const camps = await tx
            .select()
            .from(metaAdObjects)
            .where(and(eq(metaAdObjects.assetId, a.id), eq(metaAdObjects.level, 'campaign')));
          const ids = new Set(camps.map((c) => c.id));
          const rows = await tx
            .select()
            .from(metaAdInsights)
            .where(and(eq(metaAdInsights.assetId, a.id), gte(metaAdInsights.day, oldest), lte(metaAdInsights.day, dayIn(a.timezone, now))));
          const by = new Map<string, Map<string, AdsDay>>();
          for (const r of rows) {
            if (!ids.has(r.objectId)) continue;
            const m = by.get(r.objectId) ?? new Map<string, AdsDay>();
            m.set(r.day, {
              spend: Number(r.spend),
              impressions: r.impressions,
              clicks: r.clicks,
              conversions: r.purchases + r.leads + r.messages,
              conversionValue: Number(r.purchaseValue),
            });
            by.set(r.objectId, m);
          }
          const acc = { id: a.id, name: a.name, currency: a.currency ?? '—', timeZone: a.timezone };
          for (const c of camps) {
            if (!c.present && !by.has(c.id)) continue;
            if (['DELETED', 'ARCHIVED'].includes(c.effectiveStatus) && !by.has(c.id)) continue;
            addCampaign(
              'meta',
              acc,
              {
                id: c.id,
                name: c.name,
                status: c.effectiveStatus,
                channel: c.objective,
                dailyBudget: toMajor(c.dailyBudget, a.currency),
              },
              by.get(c.id) ?? new Map(),
            );
          }
        }
      }

      for (const c of campaigns)
        if (c.platform !== 'meta')
          forAlerts.push({
            platform: c.platform,
            accountName: c.accountName,
            name: c.name,
            status: c.status,
            currency: c.currency,
            dailyBudget: c.dailyBudget,
            days: c._days,
          });
      const alerts = alertsFor(
        shown.map((a) => ({ platform: a.platform, name: a.name, syncError: a.syncError, syncedAt: a.syncedAt, platformStatus: a.platformStatus })),
        forAlerts,
        now,
        this.config.ADS_SYNC_MIN,
      );

      const order: AdsPlatformKey[] = ['meta', 'google_ads', 'tiktok_ads'];
      return {
        days: q.days,
        from: dayIn(tz, now, q.days - 1),
        to: dayIn(tz, now),
        byPlatform: [...byPlatform.values()]
          .sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform) || a.currency.localeCompare(b.currency))
          .map((p) => ({ platform: p.platform, currency: p.currency, accounts: p.accounts.size, campaigns: p.campaigns, ...totalsOf(p.sum) })),
        daily: [...daily.values()].sort((a, b) => a.day.localeCompare(b.day) || order.indexOf(a.platform) - order.indexOf(b.platform)),
        campaigns: campaigns
          .map(({ _days, ...c }) => c)
          .sort((a, b) => b.spend - a.spend || a.name.localeCompare(b.name)),
        alerts,
      };
    });
  }

  // ----------------------------------------------------------------------------------- helpers

  private async readAndOut(ctx: Ctx, id: string): Promise<AdsAccountResponse> {
    const a = await this.db.withContext(ctx, (tx) => this.account(tx, ctx.tenantId, id));
    // The first read; a failure stays on the account and shows on the page.
    await this.syncer.syncAccount(ctx, a).catch(() => undefined);
    return this.db.withContext(ctx, async (tx) => (await this.accountsOut(tx, ctx.tenantId, id))[0]!);
  }

  private async googleConnection(tx: Tx, tenantId: string, id: string): Promise<void> {
    const [c] = await tx
      .select()
      .from(googleConnections)
      .where(and(eq(googleConnections.id, id), eq(googleConnections.tenantId, tenantId)));
    if (!c || c.status === 'removed') throw fail(404, 'GOOGLE_NOT_CONNECTED', 'Không tìm thấy tài khoản Google');
    if (c.status !== 'active')
      throw fail(409, 'GOOGLE_NOT_CONNECTED', 'Kết nối Google đã hết hiệu lực, cần kết nối lại ở Trung tâm Google');
    if (!c.scopes.includes(ADS_SCOPE))
      throw fail(
        409,
        'GOOGLE_SCOPE_MISSING',
        `Tài khoản ${c.email} chưa cấp quyền Google Ads. Vào Trung tâm Google, kết nối lại và đánh dấu Google Ads.`,
      );
  }

  private async tiktokApp(tx: Tx, tenantId: string): Promise<{ appId: string; secret: string }> {
    const [s] = await tx.select().from(adsSettings).where(eq(adsSettings.tenantId, tenantId));
    if (!s?.tiktokAppId || !s.tiktokSecretName)
      throw fail(409, 'ADS_TIKTOK_APP_MISSING', 'Chưa đặt App ID và secret của ứng dụng TikTok for Business trong phần Cài đặt');
    return { appId: s.tiktokAppId, secret: await this.vault.resolveByName(tx, tenantId, s.tiktokSecretName) };
  }

  private async roomFor(tx: Tx, tenantId: string, platform: 'google_ads' | 'tiktok_ads', externalId: string) {
    const live = await tx
      .select({ platform: adsAccounts.platform, externalId: adsAccounts.externalId })
      .from(adsAccounts)
      .where(and(eq(adsAccounts.tenantId, tenantId), isNull(adsAccounts.removedAt)));
    if (live.some((a) => a.platform === platform && a.externalId === externalId))
      throw fail(409, 'ADS_ACCOUNT_EXISTS', 'Tài khoản quảng cáo này đã có trong danh sách');
    if (live.filter((a) => a.platform === platform).length >= ADS_MULTI_LIMITS.accountsPerPlatform)
      throw fail(
        409,
        'ADS_ACCOUNT_LIMIT',
        `Tối đa ${ADS_MULTI_LIMITS.accountsPerPlatform} tài khoản ${ADS_PLATFORM_LABEL[platform]}`,
      );
  }

  private async account(tx: Tx, tenantId: string, id: string): Promise<AdsAccountRow> {
    const [a] = await tx
      .select()
      .from(adsAccounts)
      .where(and(eq(adsAccounts.id, id), eq(adsAccounts.tenantId, tenantId), isNull(adsAccounts.removedAt)));
    if (!a) throw fail(404, 'ADS_ACCOUNT_NOT_FOUND', 'Không tìm thấy tài khoản quảng cáo');
    return a;
  }

  private async accountsOut(tx: Tx, tenantId: string, only?: string): Promise<AdsAccountResponse[]> {
    const rows = await tx
      .select({
        a: adsAccounts,
        email: googleConnections.email,
        campaigns: sql<number>`(SELECT count(*)::int FROM ads.campaigns c WHERE c.account_id = ${adsAccounts.id} AND c.present)`,
      })
      .from(adsAccounts)
      .leftJoin(googleConnections, eq(googleConnections.id, adsAccounts.googleConnectionId))
      .where(and(eq(adsAccounts.tenantId, tenantId), isNull(adsAccounts.removedAt), only ? eq(adsAccounts.id, only) : undefined))
      .orderBy(asc(adsAccounts.platform), asc(adsAccounts.name));
    return rows.map(({ a, email, campaigns }) => ({
      id: a.id,
      platform: a.platform,
      externalId: a.externalId,
      name: a.name,
      currency: a.currency,
      timeZone: a.timeZone,
      platformStatus: a.platformStatus,
      loginCustomerId: a.loginCustomerId,
      connectionEmail: email ?? null,
      enabled: a.enabled,
      syncedAt: a.syncedAt?.toISOString() ?? null,
      syncError: a.syncError,
      campaigns,
    }));
  }

  private log(tx: Tx, ctx: Ctx, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>) {
    return this.audit.append(tx, {
      tenantId: ctx.tenantId,
      actorUserId: ctx.userId,
      action,
      targetType,
      targetId,
      metadata,
      ip: ctx.ip,
    });
  }
}
