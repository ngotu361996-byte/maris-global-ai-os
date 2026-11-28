import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import postgres from 'postgres';
import { admin, APP_URL, REDIS_URL, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner30@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ quảng cáo',
  tenantName: 'Maris Ads',
};
const CLIENT_ID = '123456789012-abcdefghijklmnop0123456789.apps.googleusercontent.com';
const CLIENT_SECRET = 'GOCSPX-client-secret-30';
const REFRESH = 'refresh-token-30';
const ACCESS = 'ya29.access-30';
const ADWORDS = 'https://www.googleapis.com/auth/adwords';
const DEV_TOKEN = 'dev-token-30-abcdef';
const MANAGER = '1112223333';
const CLIENT = '7778889999';
const DIRECT = '4445556666';
const BROKEN = '9990001111';
const TT_APP = '7300000000001';
const TT_SECRET = 'tiktok-biz-secret-30';
const TT_TOKEN = 'tt-ads-access-30';
const ADVERTISER = '7012345678901234567';
const TT_CAMPAIGN = '1781234567890123456';

const day = (back: number) => {
  const n = new Date();
  return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() - back)).toISOString().slice(0, 10);
};

/** A day back in Vietnam, where the TikTok advertiser's day is counted. */
const vnDay = (back: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - back * 86_400_000));

interface Hit {
  method: string;
  path: string;
  params: Record<string, string>;
  body: Record<string, unknown> | null;
  headers: IncomingMessage['headers'];
}

abstract class Fake {
  server!: Server;
  url = '';
  hits: Hit[] = [];
  fail: Record<string, { status: number; body: unknown }> = {};

  async start() {
    this.server = createServer((req, res) => void this.receive(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop() {
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  of(method: string, re: RegExp) {
    return this.hits.filter((h) => h.method === method && re.test(h.path));
  }

  private async receive(req: IncomingMessage, res: ServerResponse) {
    const u = new URL(req.url!, this.url);
    const params: Record<string, string> = Object.fromEntries(u.searchParams);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    let body: Record<string, unknown> | null = null;
    if ((req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded'))
      Object.assign(params, Object.fromEntries(new URLSearchParams(raw)));
    else if (raw) body = JSON.parse(raw) as Record<string, unknown>;
    const hit = { method: req.method!, path: u.pathname, params, body, headers: req.headers };
    this.hits.push(hit);
    const send = (status: number, b: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(typeof b === 'string' ? b : JSON.stringify(b));
    };
    const f = this.fail[`${req.method} ${u.pathname}`];
    if (f) return send(f.status, f.body);
    this.handle(hit, send);
  }

  protected abstract handle(h: Hit, send: (status: number, b: unknown) => void): void;
}

const adsFailure = (code: number, status: string, group: string, value: string, message: string) => ({
  error: {
    code,
    message: 'Request contains an invalid argument.',
    status,
    details: [
      {
        '@type': 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure',
        errors: [{ errorCode: { [group]: value }, message }],
      },
    ],
  },
});

/** oauth2.googleapis.com, www.googleapis.com and googleads.googleapis.com. */
class FakeGoogle extends Fake {
  scope = `openid email profile ${ADWORDS}`;

  protected handle(h: Hit, send: (status: number, b: unknown) => void) {
    const { path, params } = h;
    if (path === '/token') {
      if (params['client_secret'] !== CLIENT_SECRET) return send(401, { error: 'invalid_client' });
      if (params['grant_type'] === 'authorization_code')
        return send(200, { access_token: ACCESS, expires_in: 3599, refresh_token: REFRESH, scope: this.scope, token_type: 'Bearer' });
      if (params['grant_type'] === 'refresh_token' && params['refresh_token'] === REFRESH)
        return send(200, { access_token: ACCESS, expires_in: 3599, scope: this.scope });
      return send(400, { error: 'invalid_grant' });
    }
    if (h.headers.authorization !== `Bearer ${ACCESS}`)
      return send(401, { error: { code: 401, message: 'Invalid Credentials', status: 'UNAUTHENTICATED' } });
    if (path === '/oauth2/v3/userinfo') return send(200, { sub: '330044005500', email: 'ads@example.com', name: 'Ads Tú' });

    // ---- Google Ads API
    if (h.headers['developer-token'] !== DEV_TOKEN)
      return send(401, adsFailure(401, 'UNAUTHENTICATED', 'authenticationError', 'DEVELOPER_TOKEN_INVALID', 'The developer token is not valid.'));
    if (h.method === 'GET' && path === '/v26/customers:listAccessibleCustomers')
      return send(200, { resourceNames: [MANAGER, DIRECT, BROKEN].map((c) => `customers/${c}`) });
    const m = /^\/v26\/customers\/(\d{10})\/googleAds:search$/.exec(path);
    if (h.method !== 'POST' || !m) return send(404, { error: { code: 404, message: 'Not Found' } });
    const cid = m[1]!;
    const login = h.headers['login-customer-id'];
    const query = String(h.body?.query ?? '');
    if (cid === BROKEN)
      return send(403, adsFailure(403, 'PERMISSION_DENIED', 'authorizationError', 'CUSTOMER_NOT_ENABLED', "The customer account can't be accessed because it is not yet enabled or has been deactivated."));
    if (cid === CLIENT && login !== MANAGER)
      return send(403, adsFailure(403, 'PERMISSION_DENIED', 'authorizationError', 'USER_PERMISSION_DENIED', "User doesn't have permission to access customer."));
    if (/FROM customer_client/.test(query))
      return send(200, {
        results: [
          { customerClient: { id: MANAGER, descriptiveName: 'MCC Maris', currencyCode: 'VND', manager: true, level: '0' } },
          { customerClient: { id: CLIENT, descriptiveName: 'Maris Hub Store', currencyCode: 'USD', manager: false, level: '1' } },
        ],
      });
    if (/FROM customer$/.test(query)) {
      const info: Record<string, object> = {
        [MANAGER]: { id: MANAGER, descriptiveName: 'MCC Maris', currencyCode: 'VND', timeZone: 'Asia/Ho_Chi_Minh', manager: true, status: 'ENABLED' },
        [DIRECT]: { id: DIRECT, descriptiveName: 'Maris Fishing VN', currencyCode: 'VND', timeZone: 'Asia/Ho_Chi_Minh', manager: false, status: 'ENABLED' },
        [CLIENT]: { id: CLIENT, descriptiveName: 'Maris Hub Store', currencyCode: 'USD', timeZone: 'America/Los_Angeles', manager: false, status: 'ENABLED' },
      };
      return send(200, { results: [{ customer: info[cid] }] });
    }
    if (/FROM campaign WHERE campaign.status/.test(query)) {
      if (cid === CLIENT)
        return send(200, { results: [{ campaign: { id: '501', name: 'Hub Search', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, campaignBudget: { amountMicros: '20000000' } }] });
      // Two pages: MARIS follows nextPageToken.
      if (!h.body?.pageToken)
        return send(200, {
          results: [{ campaign: { id: '301', name: 'Cần câu - Search', status: 'ENABLED', advertisingChannelType: 'SEARCH' }, campaignBudget: { amountMicros: '500000000000' } }],
          nextPageToken: 'page-2',
        });
      return send(200, {
        results: [{ campaign: { id: '302', name: 'Máy câu - PMax', status: 'PAUSED', advertisingChannelType: 'PERFORMANCE_MAX' }, campaignBudget: { amountMicros: '300000000000' } }],
      });
    }
    if (/segments.date BETWEEN/.test(query)) {
      if (cid === CLIENT)
        return send(200, {
          results: [{ campaign: { id: '501' }, segments: { date: day(1) }, metrics: { costMicros: '15500000', impressions: '1000', clicks: '40', conversions: 2, conversionsValue: 120 } }],
        });
      return send(200, {
        results: [
          { campaign: { id: '301' }, segments: { date: day(1) }, metrics: { costMicros: '400000000000', impressions: '20000', clicks: '400', conversions: 10, conversionsValue: 8000000 } },
          { campaign: { id: '301' }, segments: { date: day(2) }, metrics: { costMicros: '350000000000', impressions: '15000', clicks: '300', conversions: 5, conversionsValue: 3000000 } },
          { campaign: { id: '302' }, segments: { date: day(2) }, metrics: { costMicros: '100000000000', impressions: '5000', clicks: '60', conversions: 0, conversionsValue: 0 } },
        ],
      });
    }
    return send(400, { error: { code: 400, message: `unknown query ${query}` } });
  }
}

/** business-api.tiktok.com (TikTok Marketing API v1.3). Ids are bare 19-digit numbers. */
class FakeTiktok extends Fake {
  protected handle(h: Hit, send: (status: number, b: unknown) => void) {
    const ok = (data: string) => send(200, `{"code":0,"message":"OK","request_id":"r1","data":${data}}`);
    const { path, params } = h;
    if (path === '/open_api/v1.3/oauth2/access_token/') {
      if (h.body?.app_id !== TT_APP || h.body?.secret !== TT_SECRET || h.body?.auth_code !== 'good-auth')
        return send(200, { code: 40001, message: 'auth_code is invalid', data: {} });
      return ok(`{"access_token":"${TT_TOKEN}","advertiser_ids":[${ADVERTISER}],"scope":[1,2,3]}`);
    }
    if (h.headers['access-token'] !== TT_TOKEN) return send(200, { code: 40105, message: 'Access token is invalid or expired', data: {} });
    if (path === '/open_api/v1.3/oauth2/advertiser/get/') {
      if (params['app_id'] !== TT_APP || params['secret'] !== TT_SECRET) return send(200, { code: 40001, message: 'app invalid', data: {} });
      return ok(`{"list":[{"advertiser_id":${ADVERTISER},"advertiser_name":"Maris TikTok Shop"}]}`);
    }
    if (path === '/open_api/v1.3/advertiser/info/')
      return ok(`{"list":[{"advertiser_id":${ADVERTISER},"name":"Maris TikTok Shop","currency":"USD","timezone":"Etc/GMT+8","display_timezone":"Asia/Ho_Chi_Minh","status":"STATUS_ENABLE"}]}`);
    if (path === '/open_api/v1.3/campaign/get/')
      return ok(
        `{"list":[{"campaign_id":${TT_CAMPAIGN},"campaign_name":"TikTok Traffic","operation_status":"ENABLE","objective_type":"TRAFFIC","budget":50,"budget_mode":"BUDGET_MODE_DAY"},` +
          `{"campaign_id":1781234567890000001,"campaign_name":"Đã xóa","operation_status":"DISABLE","secondary_status":"CAMPAIGN_STATUS_DELETE","budget_mode":"BUDGET_MODE_INFINITE"}],"page_info":{"page":1,"total_page":1}}`,
      );
    if (path === '/open_api/v1.3/report/integrated/get/')
      return ok(
        `{"list":[` +
          [1, 2, 3, 4]
            .map((b) => `{"dimensions":{"campaign_id":${TT_CAMPAIGN},"stat_time_day":"${vnDay(b)} 00:00:00"},"metrics":{"spend":"20.50","impressions":"3000","clicks":"30","conversion":"0"}}`)
            .join(',') +
          `],"page_info":{"page":1,"total_page":1}}`,
      );
    return send(404, { code: 40400, message: 'not found' });
  }
}

describe('Sprint 30 (e2e): Google Ads, TikTok Ads and the publishing calendar', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const google = new FakeGoogle();
  const tiktok = new FakeTiktok();
  const redis = new Redis(REDIS_URL);
  const db = admin();
  let token: string;
  let tenantId: string;
  let userId: string;
  let memberToken: string;
  let connectionId = '';
  let authId = '';
  let directId = '';
  let tiktokAccountId = '';
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const A = '/api/v1/ads-multi';
  const G = '/api/v1/google';

  beforeAll(async () => {
    await resetDatabase();
    await google.start();
    await tiktok.start();
    app = await startApp({
      GOOGLE_ACCOUNTS_URL: google.url,
      GOOGLE_OAUTH_URL: google.url,
      GOOGLE_API_URL: google.url,
      GOOGLE_ADS_URL: google.url,
      GOOGLE_RETRY_BASE_MS: '1',
      TIKTOK_BUSINESS_URL: tiktok.url,
      YOUTUBE_UPLOADER_ENABLED: 'false',
      TIKTOK_PUBLISHER_ENABLED: 'false',
      COMMERCE_SYNC_MIN: '0',
      WEB_SYNC_HOURS: '0',
      ADS_SYNC_MIN: '0',
    });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    const me = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body;
    tenantId = me.memberships[0].tenantId;
    userId = me.id;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const inv = await http
      .post('/api/v1/tenants/current/invitations')
      .set(as())
      .send({ email: 's30.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http
        .post('/api/v1/invitations/accept')
        .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' })
        .expect(200)
    ).body.token;
  });

  afterAll(async () => {
    await app.close();
    await google.stop();
    await tiktok.stop();
    await redis.quit();
    await db.end();
  });

  it('keeps the multi-platform center to ads.read and settings to ads.manage', async () => {
    await http.get(A).set(as(memberToken)).expect(403);
    await http.get(`${A}/report`).set(as(memberToken)).expect(403);
    await http.patch(`${A}/settings`).set(as(memberToken)).send({ tiktokAppId: TT_APP }).expect(403);
    const s = (await http.get(A).set(as()).expect(200)).body;
    expect(s).toMatchObject({
      settings: { googleDevTokenSecret: null, googleDevTokenFound: false, tiktokAppId: null, tiktokSecretFound: false },
      googleAccounts: [],
      tiktokAuths: [],
      accounts: [],
      syncEveryMin: 0,
      canManage: true,
    });
    expect(s.tiktokRedirectUri).toMatch(/\/ads\/tiktok\/callback$/);
    await http.patch(`${A}/settings`).set(as()).send({}).expect(400);
    await http.patch(`${A}/settings`).set(as()).send({ tiktokAppId: 'abc' }).expect(400);
    await http.patch(`${A}/settings`).set(as()).send({ googleDevTokenSecret: 'có dấu' }).expect(400);
    const after = (await http.patch(`${A}/settings`).set(as()).send({ googleDevTokenSecret: 'google.ads_dev_token' }).expect(200)).body;
    // The name is kept; the secret itself is not in the vault yet.
    expect(after.settings).toMatchObject({ googleDevTokenSecret: 'google.ads_dev_token', googleDevTokenFound: false });
    const [log] = await db`SELECT metadata FROM security.audit_logs WHERE tenant_id = ${tenantId} AND action = 'ads.settings_updated'`;
    expect(log!.metadata).toEqual({ googleDevTokenSecret: 'google.ads_dev_token' });
  });

  it('lists Google Ads accounts, with the client accounts of a manager, through the developer token', async () => {
    await http.post('/api/v1/secrets').set(as()).send({ name: 'google.client_secret', value: CLIENT_SECRET }).expect(201);
    await http.put(`${G}/app`).set(as()).send({ clientId: CLIENT_ID, clientSecretName: 'google.client_secret' }).expect(200);
    const { url } = (await http.post(`${G}/oauth/start`).set(as()).send({ services: ['google_ads'] }).expect(200)).body;
    const u = new URL(url);
    expect(u.searchParams.get('scope')).toBe(`openid email profile ${ADWORDS}`);
    const conn = (
      await http.post(`${G}/oauth/callback`).set(as()).send({ code: 'good-code', state: u.searchParams.get('state') }).expect(200)
    ).body.connections[0];
    connectionId = conn.id;
    expect(conn.features).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'google_ads_read', ready: true })]));
    expect((await http.get(A).set(as()).expect(200)).body.googleAccounts).toEqual([{ id: connectionId, email: 'ads@example.com', googleAds: true }]);

    // The secret named in the settings is not in the vault yet.
    const missing = await http.get(`${A}/google/customers`).query({ connectionId }).set(as()).expect(404);
    expect(missing.body.error.code).toBe('SECRET_NOT_FOUND');
    await http.post('/api/v1/secrets').set(as()).send({ name: 'google.ads_dev_token', value: 'wrong-token' }).expect(201);
    const bad = await http.get(`${A}/google/customers`).query({ connectionId }).set(as()).expect(409);
    expect(bad.body.error.code).toBe('GOOGLE_PERMISSION');
    expect(bad.body.error.message).toContain('DEVELOPER_TOKEN_INVALID');
    // A developer token problem is not a broken Google sign-in.
    const [c] = await db`SELECT status FROM google.connections WHERE id = ${connectionId}`;
    expect(c!.status).toBe('active');
    const [sec] = await db`SELECT id FROM security.secrets WHERE tenant_id = ${tenantId} AND name = 'google.ads_dev_token'`;
    await http.delete(`/api/v1/secrets/${sec!.id}`).set(as()).expect(204);
    await http.post('/api/v1/secrets').set(as()).send({ name: 'google.ads_dev_token', value: DEV_TOKEN }).expect(201);
    expect((await http.get(A).set(as()).expect(200)).body.settings.googleDevTokenFound).toBe(true);

    const list = (await http.get(`${A}/google/customers`).query({ connectionId }).set(as()).expect(200)).body;
    expect(list).toEqual([
      { customerId: DIRECT, name: 'Maris Fishing VN', currency: 'VND', manager: false, loginCustomerId: null, added: false },
      { customerId: CLIENT, name: 'Maris Hub Store', currency: 'USD', manager: false, loginCustomerId: MANAGER, added: false },
      { customerId: MANAGER, name: 'MCC Maris', currency: 'VND', manager: true, loginCustomerId: null, added: false },
    ]);
    const listCall = google.of('GET', /listAccessibleCustomers/).at(-1)!;
    expect(listCall.headers['developer-token']).toBe(DEV_TOKEN);
    expect(listCall.headers['login-customer-id']).toBeUndefined();
    await http.get(`${A}/google/customers`).query({ connectionId: 'x' }).set(as()).expect(400);
  });

  it('adds Google Ads accounts and reads campaigns and 30 days of figures', async () => {
    const mcc = await http.post(`${A}/google/accounts`).set(as()).send({ connectionId, customerId: '111-222-3333' }).expect(400);
    expect(mcc.body.error.code).toBe('ADS_GOOGLE_MANAGER');
    await http.post(`${A}/google/accounts`).set(as()).send({ connectionId, customerId: '123' }).expect(400);
    // The client account is reachable only through its manager.
    const denied = await http.post(`${A}/google/accounts`).set(as()).send({ connectionId, customerId: CLIENT }).expect(409);
    expect(denied.body.error.code).toBe('GOOGLE_PERMISSION');

    const a = (await http.post(`${A}/google/accounts`).set(as()).send({ connectionId, customerId: '444-555-6666' }).expect(201)).body;
    directId = a.id;
    expect(a).toMatchObject({
      platform: 'google_ads',
      externalId: DIRECT,
      name: 'Maris Fishing VN',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      platformStatus: 'ENABLED',
      connectionEmail: 'ads@example.com',
      enabled: true,
      syncError: null,
      campaigns: 2,
    });
    expect(a.syncedAt).not.toBeNull();
    const daily = google.hits.find((h) => /segments.date BETWEEN/.test(String(h.body?.query)) && h.path.includes(DIRECT))!;
    const [, since, until] = /BETWEEN '(.+)' AND '(.+)'/.exec(String(daily.body!.query))!;
    expect((Date.parse(until!) - Date.parse(since!)) / 86_400_000).toBe(29);
    expect(google.of('POST', new RegExp(`${DIRECT}/googleAds:search`)).some((h) => h.body?.pageToken === 'page-2')).toBe(true);
    const camps = await db`SELECT external_id, name, status, channel, daily_budget FROM ads.campaigns WHERE account_id = ${directId} ORDER BY external_id`;
    expect(camps.map((c) => ({ ...c }))).toEqual([
      { external_id: '301', name: 'Cần câu - Search', status: 'ENABLED', channel: 'SEARCH', daily_budget: '500000.00' },
      { external_id: '302', name: 'Máy câu - PMax', status: 'PAUSED', channel: 'PERFORMANCE_MAX', daily_budget: '300000.00' },
    ]);
    const [{ n, spend }] = await db`SELECT count(*)::int AS n, sum(spend)::text AS spend FROM ads.campaign_daily WHERE account_id = ${directId}`;
    expect({ n, spend }).toEqual({ n: 3, spend: '850000.00' });

    const child = (
      await http.post(`${A}/google/accounts`).set(as()).send({ connectionId, customerId: CLIENT, loginCustomerId: MANAGER }).expect(201)
    ).body;
    expect(child).toMatchObject({ name: 'Maris Hub Store', currency: 'USD', loginCustomerId: MANAGER, campaigns: 1, syncError: null });
    const again = await http.post(`${A}/google/accounts`).set(as()).send({ connectionId, customerId: DIRECT }).expect(409);
    expect(again.body.error.code).toBe('ADS_ACCOUNT_EXISTS');
    const [log] = await db`SELECT metadata FROM security.audit_logs WHERE tenant_id = ${tenantId} AND action = 'ads.account_added' AND target_id = ${child.id}`;
    expect(log!.metadata).toMatchObject({ platform: 'google_ads', externalId: CLIENT, loginCustomerId: MANAGER });
    const listed = (await http.get(`${A}/google/customers`).query({ connectionId }).set(as()).expect(200)).body as { customerId: string; added: boolean }[];
    expect(listed.filter((c) => c.added).map((c) => c.customerId).sort()).toEqual([DIRECT, CLIENT].sort());
  });

  it('connects TikTok for Business with a state of its own and keeps the token sealed', async () => {
    const noApp = await http.post(`${A}/tiktok/oauth/start`).set(as()).expect(409);
    expect(noApp.body.error.code).toBe('ADS_TIKTOK_APP_MISSING');
    await http.post('/api/v1/secrets').set(as()).send({ name: 'tiktok.ads_secret', value: TT_SECRET }).expect(201);
    const s = (
      await http.patch(`${A}/settings`).set(as()).send({ tiktokAppId: TT_APP, tiktokSecretName: 'tiktok.ads_secret' }).expect(200)
    ).body;
    expect(s.settings).toMatchObject({ tiktokAppId: TT_APP, tiktokSecretFound: true, googleDevTokenFound: true });
    const { url } = (await http.post(`${A}/tiktok/oauth/start`).set(as()).expect(200)).body;
    const u = new URL(url);
    expect(`${u.origin}${u.pathname}`).toBe(`${tiktok.url}/portal/auth`);
    expect(u.searchParams.get('app_id')).toBe(TT_APP);
    expect(u.searchParams.get('redirect_uri')).toMatch(/\/ads\/tiktok\/callback$/);
    const state = u.searchParams.get('state')!;
    await http.post(`${A}/tiktok/oauth/callback`).set(as()).send({ authCode: 'good-auth', state: 'x'.repeat(43) }).expect(400);
    // A state is read once.
    const done = (await http.post(`${A}/tiktok/oauth/callback`).set(as()).send({ authCode: 'good-auth', state }).expect(200)).body;
    expect(done.tiktokAuths).toEqual([expect.objectContaining({ status: 'active', advertiserIds: [ADVERTISER], error: null })]);
    authId = done.tiktokAuths[0].id;
    await http.post(`${A}/tiktok/oauth/callback`).set(as()).send({ authCode: 'good-auth', state }).expect(400);
    const [row] = await db`SELECT token_sealed FROM ads.tiktok_auths WHERE id = ${authId}`;
    expect(row!.token_sealed).not.toContain(TT_TOKEN);

    const advs = (await http.get(`${A}/tiktok/auths/${authId}/advertisers`).set(as()).expect(200)).body;
    expect(advs).toEqual([{ advertiserId: ADVERTISER, name: 'Maris TikTok Shop', added: false }]);
    await http.post(`${A}/tiktok/accounts`).set(as()).send({ authId, advertiserId: '123' }).expect(404);
    const a = (await http.post(`${A}/tiktok/accounts`).set(as()).send({ authId, advertiserId: ADVERTISER }).expect(201)).body;
    tiktokAccountId = a.id;
    expect(a).toMatchObject({
      platform: 'tiktok_ads',
      externalId: ADVERTISER,
      currency: 'USD',
      timeZone: 'Asia/Ho_Chi_Minh',
      platformStatus: 'STATUS_ENABLE',
      campaigns: 1,
      syncError: null,
    });
    const [camp] = await db`SELECT external_id, status, channel, daily_budget FROM ads.campaigns WHERE account_id = ${tiktokAccountId}`;
    expect({ ...camp }).toEqual({ external_id: TT_CAMPAIGN, status: 'ENABLE', channel: 'TRAFFIC', daily_budget: '50.00' });
    const report = tiktok.of('GET', /report\/integrated/)[0]!;
    expect(report.params).toMatchObject({ advertiser_id: ADVERTISER, data_level: 'AUCTION_CAMPAIGN', dimensions: '["campaign_id","stat_time_day"]' });
    expect(report.headers['access-token']).toBe(TT_TOKEN);
    // Calls are logged without the query string, so the app secret never lands in the log.
    const calls = await db`SELECT path FROM integration.api_calls WHERE tenant_id = ${tenantId} AND provider = 'tiktok' AND api_group = 'ads'`;
    expect(calls.length).toBeGreaterThan(3);
    expect(calls.every((c) => !String(c.path).includes(TT_SECRET) && !String(c.path).includes('?'))).toBe(true);
  });

  it('reports every platform side by side, per currency, with alerts', async () => {
    // Meta figures from the Meta Ads Command Center.
    const metaConn = randomUUID();
    const metaAcc = randomUUID();
    const metaCamp = randomUUID();
    await db`INSERT INTO meta.connections (id, tenant_id, fb_user_id, fb_name, connected_by) VALUES (${metaConn}, ${tenantId}, '1001', 'Meta Tú', ${userId})`;
    await db`INSERT INTO meta.assets (id, tenant_id, connection_id, kind, external_id, name, currency, timezone, enabled)
             VALUES (${metaAcc}, ${tenantId}, ${metaConn}, 'ad_account', 'act_1', 'Maris Meta', 'VND', 'Asia/Ho_Chi_Minh', true)`;
    await db`INSERT INTO meta.ad_objects (id, tenant_id, asset_id, level, external_id, name, status, effective_status, objective, daily_budget)
             VALUES (${metaCamp}, ${tenantId}, ${metaAcc}, 'campaign', '9001', 'Meta Tin nhắn', 'ACTIVE', 'ACTIVE', 'OUTCOME_ENGAGEMENT', 200000)`;
    await db`INSERT INTO meta.ad_insights (tenant_id, asset_id, object_id, day, spend, impressions, clicks, messages, purchases, purchase_value)
             VALUES (${tenantId}, ${metaAcc}, ${metaCamp}, ${day(1)}, 100000, 8000, 80, 6, 1, 500000)`;

    const r = (await http.get(`${A}/report`).query({ days: 7 }).set(as()).expect(200)).body;
    expect(r.days).toBe(7);
    expect(r.byPlatform).toEqual([
      expect.objectContaining({ platform: 'meta', currency: 'VND', accounts: 1, campaigns: 1, spend: 100000, conversions: 7, conversionValue: 500000, roas: 5 }),
      expect.objectContaining({ platform: 'google_ads', currency: 'USD', accounts: 1, campaigns: 1, spend: 15.5, clicks: 40, conversions: 2 }),
      expect.objectContaining({ platform: 'google_ads', currency: 'VND', accounts: 1, campaigns: 2, spend: 850000, impressions: 40000, clicks: 760, conversions: 15, conversionValue: 11000000 }),
      expect.objectContaining({ platform: 'tiktok_ads', currency: 'USD', accounts: 1, campaigns: 1, spend: 82, clicks: 120, conversions: 0 }),
    ]);
    const gv = r.byPlatform[2];
    expect(gv).toMatchObject({ ctr: 1.9, cpc: 1118.42, cpm: 21250, cpa: 56666.67, roas: 12.94 });
    expect(r.campaigns[0]).toMatchObject({ platform: 'google_ads', name: 'Cần câu - Search', spend: 750000, status: 'ENABLED', dailyBudget: 500000 });
    expect(r.campaigns.map((c: { name: string }) => c.name)).toEqual(['Cần câu - Search', 'Máy câu - PMax', 'Meta Tin nhắn', 'TikTok Traffic', 'Hub Search']);
    expect(r.daily).toEqual(expect.arrayContaining([{ day: vnDay(1), platform: 'tiktok_ads', currency: 'USD', spend: 20.5 }]));
    // TikTok: 4 days of spend with 120 clicks and no conversion.
    expect(r.alerts).toEqual([
      expect.objectContaining({ level: 'warning', platform: 'tiktok_ads', campaign: 'TikTok Traffic', message: expect.stringContaining('không có chuyển đổi') }),
    ]);

    const only = (await http.get(`${A}/report`).query({ days: 30, platform: 'tiktok_ads' }).set(as()).expect(200)).body;
    expect(only.byPlatform.map((p: { platform: string }) => p.platform)).toEqual(['tiktok_ads']);
    await http.get(`${A}/report`).query({ days: 10 }).set(as()).expect(400);
    await http.get(`${A}/report`).query({ platform: 'x' }).set(as()).expect(400);
  });

  it('keeps a failed read on the account and marks a TikTok sign-in that TikTok no longer accepts', async () => {
    tiktok.fail['GET /open_api/v1.3/advertiser/info/'] = { status: 200, body: { code: 40105, message: 'Access token is invalid or expired', data: {} } };
    const out = (await http.post(`${A}/accounts/${tiktokAccountId}/sync`).set(as()).expect(200)).body;
    expect(out.errors).toEqual([expect.stringContaining('Access token is invalid or expired')]);
    const s = (await http.get(A).set(as()).expect(200)).body;
    expect(s.tiktokAuths[0]).toMatchObject({ status: 'invalid', error: expect.stringContaining('40105') });
    expect(s.accounts.find((a: { id: string }) => a.id === tiktokAccountId).syncError).toContain('hết hiệu lực');
    const r = (await http.get(`${A}/report`).set(as()).expect(200)).body;
    expect(r.alerts).toEqual(expect.arrayContaining([expect.objectContaining({ level: 'error', platform: 'tiktok_ads', campaign: null })]));
    delete tiktok.fail['GET /open_api/v1.3/advertiser/info/'];
    // Reading again needs a new sign-in.
    const again = (await http.post(`${A}/accounts/${tiktokAccountId}/sync`).set(as()).expect(200)).body;
    expect(again.errors[0]).toContain('cần kết nối lại');
    await http.get(`${A}/tiktok/auths/${authId}/advertisers`).set(as()).expect(409);

    // Google rate limit: MARIS stops and says until when.
    google.fail[`POST /v26/customers/${DIRECT}/googleAds:search`] = {
      status: 429,
      body: adsFailure(429, 'RESOURCE_EXHAUSTED', 'quotaError', 'RESOURCE_EXHAUSTED', 'Too many requests.'),
    };
    const g = (await http.post(`${A}/accounts/${directId}/sync`).set(as()).expect(200)).body;
    expect(g.errors[0]).toContain('giới hạn lượt gọi');
    delete google.fail[`POST /v26/customers/${DIRECT}/googleAds:search`];
    await redis.del(`google:block:${tenantId}:youtube`);
  });

  it('turns accounts off, removes them and removes a TikTok sign-in with its accounts', async () => {
    await http.patch(`${A}/accounts/${directId}`).set(as(memberToken)).send({ enabled: false }).expect(403);
    const off = (await http.patch(`${A}/accounts/${directId}`).set(as()).send({ enabled: false }).expect(200)).body;
    expect(off.enabled).toBe(false);
    let r = (await http.get(`${A}/report`).set(as()).expect(200)).body;
    expect(r.byPlatform.find((p: { platform: string; currency: string }) => p.platform === 'google_ads' && p.currency === 'VND')).toBeUndefined();
    await http.delete(`${A}/accounts/${directId}`).set(as()).expect(204);
    await http.delete(`${A}/accounts/${directId}`).set(as()).expect(404);
    await http.delete(`${A}/tiktok/auths/${authId}`).set(as()).expect(204);
    const s = (await http.get(A).set(as()).expect(200)).body;
    expect(s.tiktokAuths).toEqual([]);
    expect(s.accounts.map((a: { platform: string }) => a.platform)).toEqual(['google_ads']);
    r = (await http.get(`${A}/report`).set(as()).expect(200)).body;
    expect(r.byPlatform.map((p: { platform: string }) => p.platform)).toEqual(['meta', 'google_ads']);
    const [row] = await db`SELECT token_sealed, status FROM ads.tiktok_auths WHERE id = ${authId}`;
    expect({ ...row }).toEqual({ token_sealed: null, status: 'removed' });
    const actions = (await db`SELECT action FROM security.audit_logs WHERE tenant_id = ${tenantId} AND action LIKE 'ads.%' ORDER BY created_at`).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['ads.account_updated', 'ads.account_removed', 'ads.tiktok_connected', 'ads.tiktok_disconnected']),
    );
  });

  it('keeps one tenant out of another tenant’s ad accounts (RLS)', async () => {
    const appSql = postgres(APP_URL, { max: 1, onnotice: () => {} });
    const as = (tenant: string, system?: string) =>
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenant}, true)`;
        if (system) await tx`SELECT set_config('app.system', ${system}, true)`;
        const [a] = await tx`SELECT count(*)::int AS n FROM ads.accounts`;
        const [c] = await tx`SELECT count(*)::int AS n FROM ads.campaigns`;
        const [d] = await tx`SELECT count(*)::int AS n FROM ads.campaign_daily`;
        const [t] = await tx`SELECT count(*)::int AS n FROM ads.tiktok_auths`;
        return [a!.n, c!.n, d!.n, t!.n];
      });
    const stranger = randomUUID();
    expect((await as(tenantId))[0]).toBeGreaterThan(0);
    expect(await as(stranger)).toEqual([0, 0, 0, 0]);
    // The reader lists accounts of every tenant, and nothing else.
    const sys = await as(stranger, 'ads_sync');
    expect(sys[0]).toBeGreaterThan(0);
    expect(sys.slice(1)).toEqual([0, 0, 0]);
    await expect(
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${stranger}, true)`;
        await tx`SELECT set_config('app.system', 'ads_sync', true)`;
        // ...but cannot change them outside their tenant.
        await tx`UPDATE ads.accounts SET enabled = false`;
      }),
    ).rejects.toThrow(/row-level security/);
    await appSql.end();
  });

  it('shows the publishing calendar of every platform the person can read, on the market’s days', async () => {
    const C = '/api/v1/calendar';
    const item = randomUUID();
    await db`INSERT INTO content.items (id, tenant_id, title, kind, language, created_by) VALUES (${item}, ${tenantId}, 'Video cần câu', 'video', 'vi', ${userId})`;
    const conn = (await db`SELECT id FROM meta.connections WHERE tenant_id = ${tenantId}`)[0]!.id as string;
    const page = randomUUID();
    await db`INSERT INTO meta.assets (id, tenant_id, connection_id, kind, external_id, name, enabled) VALUES (${page}, ${tenantId}, ${conn}, 'page', '2002', 'Maris Fanpage', true)`;
    // 18:30 UTC on the 10th is the 11th in Vietnam.
    await db`INSERT INTO meta.posts (id, tenant_id, item_id, version, asset_id, format, scheduled_at, local_day, next_attempt_at, created_by, status)
             VALUES (${randomUUID()}, ${tenantId}, ${item}, 1, ${page}, 'reel', '2026-12-10T18:30:00Z', '2026-12-11', '2026-12-10T18:30:00Z', ${userId}, 'scheduled'),
                    (${randomUUID()}, ${tenantId}, ${item}, 1, ${page}, 'ig_reel', '2026-12-12T03:00:00Z', '2026-12-12', '2026-12-12T03:00:00Z', ${userId}, 'cancelled')`;
    const ch = randomUUID();
    await db`INSERT INTO google.channels (id, tenant_id, connection_id, channel_id, title) VALUES (${ch}, ${tenantId}, ${connectionId}, 'UCabcdefghijklmnopqrstuv', 'Maris YouTube')`;
    await db`INSERT INTO google.youtube_uploads (id, tenant_id, item_id, version, channel_id, format, title, category_id, privacy, made_for_kids, next_attempt_at, created_by, status, video_id, published_at)
             VALUES (${randomUUID()}, ${tenantId}, ${item}, 1, ${ch}, 'short', 'Short cần câu', '22', 'public', false, '2026-12-05T01:00:00Z', ${userId}, 'published', 'abcdefghijk', '2026-12-05T02:00:00Z')`;
    const tt = randomUUID();
    await db`INSERT INTO tiktok.accounts (id, tenant_id, open_id, display_name, username, connected_by) VALUES (${tt}, ${tenantId}, 'open-1', 'Maris TikTok', 'marisvn', ${userId})`;
    await db`INSERT INTO tiktok.posts (id, tenant_id, item_id, version, account_id, mode, privacy, scheduled_at, next_attempt_at, created_by, status, error_message)
             VALUES (${randomUUID()}, ${tenantId}, ${item}, 1, ${tt}, 'direct', 'SELF_ONLY', '2026-12-20T05:00:00Z', '2026-12-20T05:00:00Z', ${userId}, 'failed', 'TikTok từ chối')`;

    const r = (await http.get(C).query({ from: '2026-12-01', to: '2026-12-31' }).set(as()).expect(200)).body;
    expect(r).toMatchObject({ from: '2026-12-01', to: '2026-12-31', timezone: 'Asia/Ho_Chi_Minh', hidden: [] });
    expect(r.entries.map((e: { platform: string; day: string; status: string; target: string }) => [e.platform, e.day, e.status, e.target])).toEqual([
      ['youtube', '2026-12-05', 'published', 'Maris YouTube'],
      ['facebook', '2026-12-11', 'scheduled', 'Maris Fanpage'],
      ['tiktok', '2026-12-20', 'failed', 'Maris TikTok'],
    ]);
    expect(r.entries[0]).toMatchObject({ title: 'Short cần câu', format: 'short', link: 'https://www.youtube.com/shorts/abcdefghijk', itemId: item });
    expect(r.entries[1]).toMatchObject({ title: 'Video cần câu', format: 'reel', at: '2026-12-10T18:30:00.000Z' });
    expect(r.entries[2]).toMatchObject({ error: 'TikTok từ chối', format: 'direct' });
    // The 10th in Vietnam ends at 17:00 UTC: the reel is on the 11th.
    const tenth = (await http.get(C).query({ from: '2026-12-10', to: '2026-12-10' }).set(as()).expect(200)).body;
    expect(tenth.entries).toEqual([]);

    // A member reads content but none of the platform centers.
    const m = (await http.get(C).query({ from: '2026-12-01', to: '2026-12-31' }).set(as(memberToken)).expect(200)).body;
    expect(m.entries).toEqual([]);
    expect(m.hidden).toEqual(['facebook', 'instagram', 'youtube', 'tiktok']);
    await http.get(C).query({ from: '2026-12-31', to: '2026-12-01' }).set(as()).expect(400);
    await http.get(C).query({ from: '2026-01-01', to: '2026-12-31' }).set(as()).expect(400);
    await http.get(C).query({ from: 'x', to: '2026-12-31' }).set(as()).expect(400);
  });
});
