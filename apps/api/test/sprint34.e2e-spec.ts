import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { admin, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner34@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};

const vnDay = (back: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - back * 86_400_000));
const noon = (back: number) => new Date(`${vnDay(back)}T12:00:00+07:00`);

describe('Sprint 34 (e2e): reports, ad platforms against real sales, CSV files', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token: string;
  let tenantId: string;
  let userId: string;
  let memberToken: string;
  const shop = randomUUID();
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  // 40 days: two or three calendar months; the 40 days before it are the previous period.
  const range = `from=${vnDay(39)}&to=${vnDay(0)}`;
  type Row = Record<string, any>;
  const vnd = (r: { currencies: { currency: string }[] }) => r.currencies.find((x) => x.currency === 'VND') as Row;

  const order = async (number: string, back: number, state: string, fin: string, items: { sku: string; quantity: number; price: number }[]) => {
    const subtotal = items.reduce((a, i) => a + i.quantity * i.price, 0);
    await db`INSERT INTO commerce.orders (id, tenant_id, store_id, external_id, number, state, raw_status, total, currency, items, placed_at, updated_ext,
                subtotal, discount, shipping, tax, refunded, financial_status, cancelled_at, source, country, region)
      VALUES (${randomUUID()}, ${tenantId}, ${shop}, ${number}, ${number}, ${state}, ${state}, ${subtotal}, 'VND', ${db.json(items.map((i) => ({ ...i, title: `Hàng ${i.sku}` })))},
              ${noon(back)}, ${noon(back)}, ${subtotal}, 0, 0, 0, 0, ${fin}, ${state === 'cancelled' ? noon(back) : null}, 'web', 'VN', 'Hà Nội')`;
  };

  beforeAll(async () => {
    await resetDatabase();
    app = await startApp({
      COMMERCE_SYNC_MIN: '0',
      ADS_SYNC_MIN: '0',
      META_TIMEZONE: 'Asia/Ho_Chi_Minh',
      TIKTOK_PUBLISHER_ENABLED: 'false',
      YOUTUBE_UPLOADER_ENABLED: 'false',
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
      .send({ email: 's34.member@example.com', roleId: roles.find((r) => r.key === 'member')!.id })
      .expect(201);
    memberToken = (
      await http.post('/api/v1/invitations/accept').send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: 'member' }).expect(200)
    ).body.token;

    await db`INSERT INTO commerce.stores (id, tenant_id, platform, external_id, name, client_id, secret_name, currency, connected_by, connected_at)
      VALUES (${shop}, ${tenantId}, 'shopify', 'maris-fishing.myshopify.com', 'Maris Shopify', 'a1b2c3d4e5f6client34', 'shopify.client_secret', 'VND', ${userId}, now() - interval '120 days')`;
    await order('#1', 2, 'completed', 'paid', [{ sku: 'CAN', quantity: 1, price: 500_000 }]);
    await order('#2', 1, 'completed', 'paid', [{ sku: 'AO-01', quantity: 2, price: 300_000 }]);
    await order('#3', 1, 'cancelled', 'voided', [{ sku: 'CAN', quantity: 1, price: 500_000 }]);
    await order('#4', 35, 'completed', 'paid', [{ sku: '=1+2', quantity: 1, price: 400_000 }]);
    await order('#5', 50, 'completed', 'paid', [{ sku: 'CAN', quantity: 1, price: 700_000 }]);

    // Meta: the campaign row counts; the ad set row repeats it and must not.
    const conn = randomUUID();
    const asset = randomUUID();
    const camp = randomUUID();
    const adset = randomUUID();
    await db`INSERT INTO meta.connections (id, tenant_id, fb_user_id, fb_name, connected_by) VALUES (${conn}, ${tenantId}, '1001', 'Tú', ${userId})`;
    await db`INSERT INTO meta.assets (id, tenant_id, connection_id, kind, external_id, name, currency, timezone, enabled)
      VALUES (${asset}, ${tenantId}, ${conn}, 'ad_account', 'act_1', 'Maris Meta Ads', 'VND', 'Asia/Ho_Chi_Minh', true)`;
    await db`INSERT INTO meta.ad_objects (id, tenant_id, asset_id, level, external_id, name, status, effective_status) VALUES
      (${camp}, ${tenantId}, ${asset}, 'campaign', '9001', 'Cần câu', 'ACTIVE', 'ACTIVE'),
      (${adset}, ${tenantId}, ${asset}, 'adset', '9002', 'Cần câu - nhóm', 'ACTIVE', 'ACTIVE')`;
    await db`INSERT INTO meta.ad_insights (tenant_id, asset_id, object_id, day, spend, purchases, purchase_value) VALUES
      (${tenantId}, ${asset}, ${camp}, ${vnDay(2)}, 200000, 3, 1800000),
      (${tenantId}, ${asset}, ${adset}, ${vnDay(2)}, 999000, 9, 9000000)`;
    // TikTok Ads: conversions, but no value it can be trusted for.
    const auth = randomUUID();
    const acc = randomUUID();
    const tc = randomUUID();
    await db`INSERT INTO ads.tiktok_auths (id, tenant_id, connected_by) VALUES (${auth}, ${tenantId}, ${userId})`;
    await db`INSERT INTO ads.accounts (id, tenant_id, platform, external_id, name, currency, tiktok_auth_id, created_by)
      VALUES (${acc}, ${tenantId}, 'tiktok_ads', '7012345678901234567', 'Maris TikTok Ads', 'VND', ${auth}, ${userId})`;
    await db`INSERT INTO ads.campaigns (id, tenant_id, account_id, external_id, name, status) VALUES (${tc}, ${tenantId}, ${acc}, '1781234567890123456', 'Video mồi', 'ENABLE')`;
    await db`INSERT INTO ads.campaign_daily (campaign_id, tenant_id, account_id, day, spend, conversions, conversion_value)
      VALUES (${tc}, ${tenantId}, ${acc}, ${vnDay(1)}, 100000, 2, 50000)`;
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('keeps reports and files to finance.read', async () => {
    await http.get(`/api/v1/finance/statement?${range}`).set(as(memberToken)).expect(403);
    await http.get(`/api/v1/finance/reconciliation?${range}`).set(as(memberToken)).expect(403);
    await http.get(`/api/v1/finance/export?kind=orders&${range}`).set(as(memberToken)).expect(403);
    await http.get(`/api/v1/finance/export?kind=everything&${range}`).set(as()).expect(400);
    await http.get(`/api/v1/finance/export?kind=orders&from=2024-01-01&to=2026-01-01`).set(as()).expect(400);
  });

  it('puts the income statement by month next to the period before', async () => {
    const s = (await http.get(`/api/v1/finance/statement?${range}`).set(as()).expect(200)).body;
    const c = vnd(s);
    expect(c.total).toMatchObject({ label: 'Cả kỳ', from: vnDay(39), to: vnDay(0), orders: 3, netRevenue: 1_500_000, adSpend: 300_000 });
    expect(c.previous).toMatchObject({ label: 'Kỳ trước', to: vnDay(40), orders: 1, netRevenue: 700_000, adSpend: 0 });
    expect(c.months.length).toBeGreaterThanOrEqual(2);
    expect(c.months[0].from).toBe(vnDay(39));
    expect(c.months.at(-1).to).toBe(vnDay(0));
    const sum = (k: string) => c.months.reduce((a: number, m: Row) => a + m[k], 0);
    expect(sum('orders')).toBe(3);
    expect(sum('netRevenue')).toBe(1_500_000);
    expect(sum('adSpend')).toBe(300_000);
    expect(s.confirmedShare).toEqual({ VND: 0 });
    expect(s.warnings.some((w: string) => /chưa được xác nhận/.test(w))).toBe(true);
  });

  it('checks what the ad platforms report against what the stores really sold', async () => {
    const r = (await http.get(`/api/v1/finance/reconciliation?${range}`).set(as()).expect(200)).body;
    const c = vnd(r);
    expect(c).toMatchObject({
      orders: 3,
      netRevenue: 1_500_000,
      spend: 300_000,
      conversions: 5,
      value: 1_800_000,
      realRoas: 5,
      claimShare: 120,
      conversionShare: 166.7,
    });
    expect(c.platforms).toEqual([
      { platform: 'meta', spend: 200_000, conversions: 3, value: 1_800_000, hasValue: true, reportedRoas: 9, claimShare: 120 },
      { platform: 'tiktok_ads', spend: 100_000, conversions: 2, value: 0, hasValue: false, reportedRoas: null, claimShare: null },
    ]);
    expect(c.daily).toHaveLength(40);
    expect(c.daily.find((d: Row) => d.day === vnDay(2))).toEqual({ day: vnDay(2), orders: 1, netRevenue: 500_000, spend: 200_000, conversions: 3, value: 1_800_000 });
    expect(r.findings).toHaveLength(3);
    expect(r.findings[0]).toMatch(/120% doanh thu thật/);
    expect(r.findings[1]).toMatch(/5 chuyển đổi, nhiều hơn 3 đơn/);
    expect(r.findings[2]).toMatch(/riêng Meta/);
  });

  it('downloads each report as a CSV file and writes each download to the audit log', async () => {
    const res = await http.get(`/api/v1/finance/export?kind=statement&${range}`).set(as()).buffer(true).parse((r, cb) => {
      let b = '';
      r.setEncoding('utf8');
      r.on('data', (x: string) => (b += x));
      r.on('end', () => cb(null, b));
    }).expect(200);
    expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['content-disposition']).toContain(`filename="maris-bao-cao-ket-qua-kinh-doanh-${vnDay(39)}-${vnDay(0)}.csv"`);
    const lines = (res.body as string).replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toMatch(/^Loại tiền,Cột,Từ ngày,Đến ngày,Số đơn/);
    expect(lines.find((l) => l.startsWith('VND,Cả kỳ,'))).toContain(',3,1500000,1500000,');
    expect(lines.find((l) => l.startsWith('VND,Kỳ trước,'))).toBeDefined();

    const text = async (kind: string) =>
      (await http.get(`/api/v1/finance/export?kind=${kind}&${range}`).set(as()).buffer(true).parse((r, cb) => {
        let b = '';
        r.setEncoding('utf8');
        r.on('data', (x: string) => (b += x));
        r.on('end', () => cb(null, b));
      }).expect(200)).body as string;
    const orders = await text('orders');
    expect(orders.split('\r\n').filter((l) => l.includes('Maris Shopify'))).toHaveLength(4);
    expect(orders).toMatch(/#3,Maris Shopify,.*Đã hủy/);
    // A SKU that looks like a formula is written as text.
    expect(await text('products')).toContain(`VND,'=1+2,`);
    expect((await text('reconciliation')).split('\r\n')).toHaveLength(42);

    const audit = await db`SELECT metadata FROM security.audit_logs WHERE action = 'finance.exported' ORDER BY created_at`;
    expect(audit.map((a) => a.metadata.kind)).toEqual(['statement', 'orders', 'products', 'reconciliation']);
    expect(audit[1]!.metadata).toEqual({ kind: 'orders', from: vnDay(39), to: vnDay(0), rows: 4 });
  });
});
