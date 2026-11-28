import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { admin, APP_URL, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner32@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};

/** A date some days back, in Vietnam (the market's time zone). */
const vnDay = (back: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - back * 86_400_000));
/** Noon in Vietnam on that day, as UTC. */
const noon = (back: number) => new Date(`${vnDay(back)}T12:00:00+07:00`);

describe('Sprint 32 (e2e): costs and profit', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token: string;
  let tenantId: string;
  let userId: string;
  let memberToken: string;
  let managerToken: string;
  const shop = randomUUID();
  const pos = randomUUID();
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const F = '/api/v1/finance';
  const range = `from=${vnDay(6)}&to=${vnDay(0)}`;
  const profit = async () => (await http.get(`${F}/profit?${range}`).set(as()).expect(200)).body;
  const cur = (r: { currencies: { currency: string }[] }, c = 'VND') => r.currencies.find((x) => x.currency === c) as Record<string, any>;

  const order = async (
    store: string,
    number: string,
    back: number,
    state: string,
    fin: string,
    items: { sku: string | null; quantity: number; price: number }[],
    m: { discount?: number; shipping?: number; refunded?: number } = {},
  ) => {
    const subtotal = items.reduce((a, i) => a + i.quantity * i.price, 0);
    const total = subtotal - (m.discount ?? 0) + (m.shipping ?? 0) - (m.refunded ?? 0);
    await db`INSERT INTO commerce.orders (id, tenant_id, store_id, external_id, number, state, raw_status, total, currency, items, placed_at, updated_ext, subtotal, discount, shipping, tax, refunded, financial_status, cancelled_at)
      VALUES (${randomUUID()}, ${tenantId}, ${store}, ${number}, ${number}, ${state}, ${state}, ${total}, 'VND', ${db.json(items.map((i) => ({ ...i, title: i.sku ?? '' })))}, ${noon(back)}, ${noon(back)},
              ${subtotal}, ${m.discount ?? 0}, ${m.shipping ?? 0}, 0, ${m.refunded ?? 0}, ${fin}, ${state === 'cancelled' ? noon(back) : null})`;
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
    const join = async (key: string) => {
      const inv = await http
        .post('/api/v1/tenants/current/invitations')
        .set(as())
        .send({ email: `s32.${key}@example.com`, roleId: roles.find((r) => r.key === key)!.id })
        .expect(201);
      return (
        await http
          .post('/api/v1/invitations/accept')
          .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: key })
          .expect(200)
      ).body.token as string;
    };
    memberToken = await join('member');
    managerToken = await join('manager');

    await db`INSERT INTO commerce.stores (id, tenant_id, platform, external_id, name, client_id, secret_name, currency, connected_by, connected_at)
      VALUES (${shop}, ${tenantId}, 'shopify', 'maris-fishing.myshopify.com', 'Maris Shopify', 'a1b2c3d4e5f6client32', 'shopify.client_secret', 'VND', ${userId}, now() - interval '90 days')`;
    await db`INSERT INTO commerce.stores (id, tenant_id, platform, external_id, name, secret_name, currency, connected_by, connected_at)
      VALUES (${pos}, ${tenantId}, 'poscake', '6036602', 'Maris POS', 'poscake.api_key', 'VND', ${userId}, now() - interval '30 days')`;
    await order(shop, '#1', 2, 'completed', 'paid', [{ sku: 'AO-01', quantity: 2, price: 200_000 }], { discount: 40_000, shipping: 30_000 });
    await order(shop, '#2', 2, 'new', 'pending', [{ sku: 'CAN', quantity: 1, price: 850_000 }]);
    await order(shop, '#3', 1, 'returned', 'partially_refunded', [{ sku: 'AO-01', quantity: 1, price: 200_000 }], { refunded: 100_000 });
    await order(shop, '#4', 1, 'cancelled', 'voided', [{ sku: 'CAN', quantity: 1, price: 850_000 }]);
    await order(pos, 'P1', 1, 'completed', 'paid', [{ sku: 'moi', quantity: 4, price: 25_000 }]);

    // Ad spend: a Meta campaign (its ad set rows are not added again) and a TikTok Ads account.
    const conn = randomUUID();
    const asset = randomUUID();
    const camp = randomUUID();
    const adset = randomUUID();
    await db`INSERT INTO meta.connections (id, tenant_id, fb_user_id, fb_name, connected_by) VALUES (${conn}, ${tenantId}, '1001', 'Tú', ${userId})`;
    await db`INSERT INTO meta.assets (id, tenant_id, connection_id, kind, external_id, name, currency, timezone, enabled)
      VALUES (${asset}, ${tenantId}, ${conn}, 'ad_account', 'act_1', 'Maris Meta Ads', 'VND', 'Asia/Ho_Chi_Minh', true)`;
    await db`INSERT INTO meta.ad_objects (id, tenant_id, asset_id, level, external_id, name, status, effective_status)
      VALUES (${camp}, ${tenantId}, ${asset}, 'campaign', '9001', 'Cần câu', 'ACTIVE', 'ACTIVE')`;
    await db`INSERT INTO meta.ad_objects (id, tenant_id, asset_id, level, external_id, campaign_id, name, status, effective_status)
      VALUES (${adset}, ${tenantId}, ${asset}, 'adset', '9002', ${camp}, 'Nhóm 1', 'ACTIVE', 'ACTIVE')`;
    await db`INSERT INTO meta.ad_insights (tenant_id, asset_id, object_id, day, spend) VALUES
      (${tenantId}, ${asset}, ${camp}, ${vnDay(2)}, 120000), (${tenantId}, ${asset}, ${adset}, ${vnDay(2)}, 999000),
      (${tenantId}, ${asset}, ${camp}, ${vnDay(10)}, 500000)`;
    const auth = randomUUID();
    const acc = randomUUID();
    const tc = randomUUID();
    await db`INSERT INTO ads.tiktok_auths (id, tenant_id, connected_by) VALUES (${auth}, ${tenantId}, ${userId})`;
    await db`INSERT INTO ads.accounts (id, tenant_id, platform, external_id, name, currency, tiktok_auth_id, created_by)
      VALUES (${acc}, ${tenantId}, 'tiktok_ads', '7012345678901234567', 'Maris TikTok Ads', 'VND', ${auth}, ${userId})`;
    await db`INSERT INTO ads.campaigns (id, tenant_id, account_id, external_id, name, status) VALUES (${tc}, ${tenantId}, ${acc}, '1781234567890123456', 'Video mồi', 'ENABLE')`;
    await db`INSERT INTO ads.campaign_daily (campaign_id, tenant_id, account_id, day, spend) VALUES (${tc}, ${tenantId}, ${acc}, ${vnDay(1)}, 80000)`;
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('keeps costs to finance.read and changes to finance.manage', async () => {
    await http.get(`${F}/profit?${range}`).set(as(memberToken)).expect(403);
    await http.get(`${F}/profit?${range}`).set(as(managerToken)).expect(200);
    await http.get(`${F}/costs`).set(as(managerToken)).expect(200);
    await http
      .put(`${F}/costs`)
      .set(as(managerToken))
      .send({ items: [{ sku: 'AO-01', cost: 1, currency: 'VND', from: vnDay(30) }] })
      .expect(403);
    await http
      .post(`${F}/expenses`)
      .set(as(managerToken))
      .send({ category: 'rent', description: 'x', amount: 1, currency: 'VND', from: vnDay(1), to: vnDay(1) })
      .expect(403);
    await http.patch(`${F}/sources/${shop}`).set(as(managerToken)).send({ feePercent: 2 }).expect(403);
  });

  it('keeps unit costs per SKU from a day on', async () => {
    await http.put(`${F}/costs`).set(as()).send({ items: [{ sku: 'AO-01', cost: 1, currency: 'vnd', from: vnDay(1) }] }).expect(400);
    await http.put(`${F}/costs`).set(as()).send({ items: [] }).expect(400);
    const r = await http
      .put(`${F}/costs`)
      .set(as())
      .send({
        items: [
          { sku: 'AO-01', cost: 70_000, currency: 'VND', from: vnDay(30) },
          { sku: 'ao-01', cost: 80_000, currency: 'VND', from: vnDay(30) }, // the same SKU and day: replaces
          { sku: 'AO-01', cost: 90_000, currency: 'VND', from: vnDay(1) },
          { sku: 'CAN', cost: 500_000, currency: 'VND', from: vnDay(30) },
        ],
      })
      .expect(200);
    expect(r.body).toEqual({ saved: 4 });
    const list = (await http.get(`${F}/costs?q=ao`).set(as()).expect(200)).body;
    expect(list.total).toBe(2);
    expect(list.items.map((i: { cost: number; from: string }) => [i.cost, i.from])).toEqual([
      [90_000, vnDay(1)],
      [80_000, vnDay(30)],
    ]);
    expect(list.items[0].setBy).toBe('Chủ shop');
    const [audit] = await db`SELECT metadata FROM security.audit_logs WHERE action = 'finance.unit_costs_saved'`;
    expect(audit!.metadata.count).toBe(4);
  });

  it('sets the platform fee and shipping cost of a store', async () => {
    await http.patch(`${F}/sources/${shop}`).set(as()).send({}).expect(400);
    await http.patch(`${F}/sources/${shop}`).set(as()).send({ feePercent: 101 }).expect(400);
    const s = await http
      .patch(`${F}/sources/${shop}`)
      .set(as())
      .send({ feePercent: 2, feePerOrder: 1_000, shippingCostPerOrder: 25_000 })
      .expect(200);
    expect(s.body.stores.find((x: { id: string }) => x.id === shop)).toMatchObject({
      counted: true,
      feePercent: 2,
      feePerOrder: 1_000,
      shippingCostPerOrder: 25_000,
    });
    expect(s.body.stores.find((x: { id: string }) => x.id === pos)).toMatchObject({ feePercent: 0, shippingCostPerOrder: 0 });
  });

  it('records operating costs spread over their days', async () => {
    await http
      .post(`${F}/expenses`)
      .set(as())
      .send({ category: 'rent', description: 'Thuê kho', amount: 1, currency: 'VND', from: vnDay(1), to: vnDay(2) })
      .expect(400);
    const rent = await http
      .post(`${F}/expenses`)
      .set(as())
      .send({ category: 'rent', description: 'Thuê kho tháng này', amount: 3_000_000, currency: 'VND', from: vnDay(29), to: vnDay(0) })
      .expect(201);
    expect(rent.body.id).toBeTruthy();
    await http
      .post(`${F}/expenses`)
      .set(as())
      .send({ category: 'software', description: 'Phần mềm kế toán', amount: 70, currency: 'USD', from: vnDay(6), to: vnDay(0) })
      .expect(201);
    const list = (await http.get(`${F}/expenses?${range}`).set(as()).expect(200)).body;
    expect(list.map((e: { description: string }) => e.description).sort()).toEqual(['Phần mềm kế toán', 'Thuê kho tháng này']);
  });

  it('works out cost of goods, fees, shipping, ad spend, operating costs and profit', async () => {
    const r = await profit();
    expect(r.formulas).toEqual({
      gross_profit: { version: 0, expression: 'net_revenue - cogs' },
      profit: { version: 0, expression: 'net_revenue - cogs - platform_fees - shipping_cost - ad_spend - operating_cost' },
    });
    const v = cur(r);
    expect(v).toMatchObject({
      orders: 4,
      realizedOrders: 3,
      grossRevenue: 1_550_000,
      netRevenue: 1_410_000,
      realizedNetRevenue: 560_000,
      // #1: 2 × 80 000; #2: 500 000; #3: 90 000, half kept; P1: no cost.
      cogs: 705_000,
      realizedCogs: 205_000,
      platformFees: 8_200 + 18_000 + 3_000,
      shippingCost: 75_000,
      adSpend: 200_000,
      operatingCost: 700_000,
      grossProfit: 705_000,
      provisionalProfit: -299_200,
      actualProfit: 560_000 - 205_000 - 11_200 - 50_000 - 200_000 - 700_000,
      margin: -21.22,
      unitsWithoutCost: 4,
      operatingByCategory: [{ category: 'rent', amount: 700_000 }],
    });
    expect(v.adSpendByPlatform).toEqual(
      expect.arrayContaining([
        { platform: 'meta', spend: 120_000 },
        { platform: 'tiktok_ads', spend: 80_000 },
      ]),
    );
    expect(v.daily).toHaveLength(7);
    expect(v.daily.find((d: { day: string }) => d.day === vnDay(2))).toEqual({
      day: vnDay(2),
      netRevenue: 1_210_000,
      costs: 1_210_000 - 253_800,
      profit: 253_800,
    });
    expect(cur(r, 'USD')).toMatchObject({ orders: 0, operatingCost: 70, provisionalProfit: -70, margin: null });
    expect(r.missingCosts).toEqual([{ sku: 'MOI', currency: 'VND', units: 4 }]);
    expect(r.warnings).toEqual([expect.stringMatching(/4 sản phẩm đã bán chưa có giá vốn/)]);
  });

  it('changes a profit formula as a new version', async () => {
    const bad = await http.post(`${F}/formulas`).set(as()).send({ key: 'profit', expression: 'subtotal - cogs' }).expect(400);
    expect(bad.body.error.message).toMatch(/Không có biến "subtotal"/);
    await http
      .post(`${F}/formulas`)
      .set(as())
      .send({ key: 'profit', expression: 'net_revenue + shipping - cogs - platform_fees - shipping_cost - ad_spend - operating_cost', note: 'Cộng phí giao thu của khách' })
      .expect(201);
    const r = await profit();
    expect(r.formulas.profit.version).toBe(1);
    expect(cur(r).provisionalProfit).toBe(-299_200 + 30_000);
    const s = (await http.get(`${F}/settings`).set(as()).expect(200)).body;
    expect(s.formulas.map((f: { key: string }) => f.key)).toEqual(['gross_revenue', 'net_revenue', 'gross_profit', 'profit']);
  });

  it('removes a unit cost and an expense, keeping the record', async () => {
    const list = (await http.get(`${F}/costs?q=CAN`).set(as()).expect(200)).body;
    await http.delete(`${F}/costs/${list.items[0].id}`).set(as()).expect(204);
    await http.delete(`${F}/costs/${list.items[0].id}`).set(as()).expect(404);
    const ex = (await http.get(`${F}/expenses?${range}`).set(as()).expect(200)).body as { id: string; currency: string }[];
    const usd = ex.find((e) => e.currency === 'USD')!;
    await http.delete(`${F}/expenses/${usd.id}`).set(as()).expect(204);
    await http.delete(`${F}/expenses/${usd.id}`).set(as()).expect(404);
    const r = await profit();
    expect(cur(r, 'USD')).toBeUndefined();
    expect(cur(r).cogs).toBe(205_000);
    expect(r.missingCosts.map((m: { sku: string }) => m.sku).sort()).toEqual(['CAN', 'MOI']);
    const [kept] = await db`SELECT deleted_at FROM finance.expenses WHERE id = ${usd.id}`;
    expect(kept!.deleted_at).not.toBeNull();
    const actions = (await db`SELECT action FROM security.audit_logs WHERE action IN ('finance.unit_cost_removed', 'finance.expense_removed', 'finance.expense_added')`).map((a) => a.action);
    expect(actions.sort()).toEqual(['finance.expense_added', 'finance.expense_added', 'finance.expense_removed', 'finance.unit_cost_removed']);
  });

  it('keeps one tenant out of another tenant’s costs (RLS)', async () => {
    const appSql = postgres(APP_URL, { max: 1, onnotice: () => {} });
    const counts = (tenant: string) =>
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenant}, true)`;
        const [a] = await tx`SELECT count(*)::int AS n FROM finance.unit_costs`;
        const [b] = await tx`SELECT count(*)::int AS n FROM finance.expenses`;
        return [a!.n, b!.n];
      });
    expect((await counts(tenantId)).every((n) => n > 0)).toBe(true);
    expect(await counts(randomUUID())).toEqual([0, 0]);
    await expect(
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        await tx`DELETE FROM finance.expenses`;
      }),
    ).rejects.toThrow(/permission denied/);
    await appSql.end();
  });
});
