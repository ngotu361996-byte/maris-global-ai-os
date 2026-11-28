import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { admin, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner33@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};

const vnDay = (back: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - back * 86_400_000));
const noon = (back: number) => new Date(`${vnDay(back)}T12:00:00+07:00`);

describe('Sprint 33 (e2e): performance and the main dashboard', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const db = admin();
  let token: string;
  let tenantId: string;
  let userId: string;
  let memberToken: string;
  let managerToken: string;
  let managerId: string;
  const shop = randomUUID();
  const pos = randomUUID();
  const lan = randomUUID();
  const binh = randomUUID();
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const range = `from=${vnDay(6)}&to=${vnDay(0)}`;
  type Row = Record<string, any>;
  const perf = async () => (await http.get(`/api/v1/finance/performance?${range}`).set(as()).expect(200)).body;
  const vnd = (r: { currencies: { currency: string }[] }) => r.currencies.find((x) => x.currency === 'VND') as Row;
  const find = (rows: Row[], label: string) => rows.find((r) => r.label === label)!;

  const order = async (
    store: string,
    number: string,
    back: number,
    state: string,
    fin: string,
    items: { sku: string | null; quantity: number; price: number }[],
    o: { discount?: number; contact?: string; source?: string; country?: string; region?: string; seller?: string } = {},
  ) => {
    const subtotal = items.reduce((a, i) => a + i.quantity * i.price, 0);
    const total = subtotal - (o.discount ?? 0);
    await db`INSERT INTO commerce.orders (id, tenant_id, store_id, external_id, number, state, raw_status, total, currency, items, placed_at, updated_ext,
                subtotal, discount, shipping, tax, refunded, financial_status, cancelled_at, contact_id, source, country, region, seller)
      VALUES (${randomUUID()}, ${tenantId}, ${store}, ${number}, ${number}, ${state}, ${state}, ${total}, 'VND', ${db.json(items.map((i) => ({ ...i, title: `Hàng ${i.sku}` })))},
              ${noon(back)}, ${noon(back)}, ${subtotal}, ${o.discount ?? 0}, 0, 0, 0, ${fin}, ${state === 'cancelled' ? noon(back) : null},
              ${o.contact ?? null}, ${o.source ?? null}, ${o.country ?? null}, ${o.region ?? null}, ${o.seller ?? null})`;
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
        .send({ email: `s33.${key}@example.com`, roleId: roles.find((r) => r.key === key)!.id })
        .expect(201);
      return (
        await http
          .post('/api/v1/invitations/accept')
          .send({ token: inv.body.token, password: 'mat-khau-thanh-vien-1', displayName: key === 'manager' ? 'Hà quản lý' : key })
          .expect(200)
      ).body.token as string;
    };
    memberToken = await join('member');
    managerToken = await join('manager');
    managerId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${managerToken}`)).body.id;

    await db`INSERT INTO commerce.stores (id, tenant_id, platform, external_id, name, client_id, secret_name, currency, connected_by, connected_at)
      VALUES (${shop}, ${tenantId}, 'shopify', 'maris-fishing.myshopify.com', 'Maris Shopify', 'a1b2c3d4e5f6client33', 'shopify.client_secret', 'VND', ${userId}, now() - interval '90 days')`;
    await db`INSERT INTO commerce.stores (id, tenant_id, platform, external_id, name, secret_name, currency, connected_by, connected_at, sync_error)
      VALUES (${pos}, ${tenantId}, 'poscake', '6036602', 'Maris POS', 'poscake.api_key', 'VND', ${userId}, now() - interval '30 days', 'API key hết hạn')`;
    await db`INSERT INTO finance.store_settings (store_id, tenant_id, counted, fee_percent, fee_per_order, shipping_cost_per_order, updated_by)
      VALUES (${shop}, ${tenantId}, true, 2, 1000, 25000, ${userId})`;
    await db`INSERT INTO crm.contacts (id, tenant_id, name, phone, phone_norm, source, owner_id) VALUES
      (${lan}, ${tenantId}, 'Nguyễn Lan', '0901000001', '84901000001', 'shopify', ${managerId}),
      (${binh}, ${tenantId}, 'Trần Bình', '0901000002', '84901000002', 'shopify', null)`;
    await db`INSERT INTO finance.unit_costs (id, tenant_id, sku_norm, sku, cost, currency, effective_from, set_by) VALUES
      (${randomUUID()}, ${tenantId}, 'AO-01', 'AO-01', 80000, 'VND', ${vnDay(30)}, ${userId}),
      (${randomUUID()}, ${tenantId}, 'CAN', 'CAN', 500000, 'VND', ${vnDay(30)}, ${userId})`;

    await order(shop, '#1', 2, 'completed', 'paid', [{ sku: 'AO-01', quantity: 2, price: 200_000 }], {
      discount: 40_000, contact: lan, source: 'web', country: 'VN', region: 'Hà Nội',
    });
    await order(shop, '#2', 2, 'new', 'pending', [{ sku: 'CAN', quantity: 1, price: 850_000 }], {
      contact: binh, source: 'web', country: 'VN', region: 'Hồ Chí Minh',
    });
    await order(shop, '#3', 1, 'cancelled', 'voided', [{ sku: 'CAN', quantity: 1, price: 850_000 }], {
      contact: lan, source: 'shopify_draft_order', country: 'VN', region: 'Hà Nội',
    });
    await order(pos, 'P1', 1, 'completed', 'paid', [{ sku: 'moi', quantity: 4, price: 25_000 }, { sku: 'AO-01', quantity: 1, price: 200_000 }], {
      source: 'Facebook', country: 'VN', region: 'Đà Nẵng', seller: 'Lan bán hàng',
    });
    await order(shop, '#5', 1, 'completed', 'paid', [{ sku: 'AO-01', quantity: 1, price: 200_000 }], { source: 'web', country: 'US' });

    const conn = randomUUID();
    const asset = randomUUID();
    const camp = randomUUID();
    await db`INSERT INTO meta.connections (id, tenant_id, fb_user_id, fb_name, connected_by) VALUES (${conn}, ${tenantId}, '1001', 'Tú', ${userId})`;
    await db`INSERT INTO meta.assets (id, tenant_id, connection_id, kind, external_id, name, currency, timezone, enabled)
      VALUES (${asset}, ${tenantId}, ${conn}, 'ad_account', 'act_1', 'Maris Meta Ads', 'VND', 'Asia/Ho_Chi_Minh', true)`;
    await db`INSERT INTO meta.ad_objects (id, tenant_id, asset_id, level, external_id, name, status, effective_status)
      VALUES (${camp}, ${tenantId}, ${asset}, 'campaign', '9001', 'Cần câu', 'ACTIVE', 'ACTIVE')`;
    await db`INSERT INTO meta.ad_insights (tenant_id, asset_id, object_id, day, spend) VALUES (${tenantId}, ${asset}, ${camp}, ${vnDay(2)}, 171000)`;
  });

  afterAll(async () => {
    await app.close();
    await db.end();
  });

  it('keeps performance to finance.read', async () => {
    await http.get(`/api/v1/finance/performance?${range}`).set(as(memberToken)).expect(403);
    await http.get(`/api/v1/finance/performance?${range}`).set(as(managerToken)).expect(200);
  });

  it('adds up products, channels, markets and staff from the same orders and costs', async () => {
    const c = vnd(await perf());
    // Net 360k + 850k + 300k + 200k; cost of goods 160k + 500k + 80k + 80k (4 "moi" have no cost);
    // Shopify fees 2% + 1,000 + 25,000 shipping per order: 33,200 + 43,000 + 30,000.
    expect(c.totals).toMatchObject({
      orders: 4,
      units: 9,
      netRevenue: 1_710_000,
      cogs: 820_000,
      grossProfit: 890_000,
      fees: 106_200,
      contribution: 783_800,
      cancelled: 1,
      unitsWithoutCost: 4,
      aov: 427_500,
    });

    expect(c.products.map((p: Row) => p.label)).toEqual(['CAN', 'AO-01', 'moi']);
    expect(find(c.products, 'AO-01')).toMatchObject({ orders: 3, units: 4, netRevenue: 760_000, cogs: 320_000, fees: 63_200, contribution: 376_800 });
    expect(find(c.products, 'moi')).toMatchObject({ units: 4, netRevenue: 100_000, cogs: 0, unitsWithoutCost: 4, sub: 'Hàng moi' });
    expect(find(c.products, 'CAN')).toMatchObject({ netRevenue: 850_000, share: 49.7 });

    const web = find(c.channels, 'Cửa hàng trực tuyến');
    expect(web).toMatchObject({ orders: 3, netRevenue: 1_410_000, sub: 'Maris Shopify · Shopify' });
    expect(find(c.channels, 'Đơn tạo tay')).toMatchObject({ orders: 0, netRevenue: 0, cancelled: 1 });
    expect(find(c.channels, 'Facebook')).toMatchObject({ orders: 1, netRevenue: 300_000, sub: 'Maris POS · POSCake' });

    expect(find(c.markets, 'Hà Nội')).toMatchObject({ orders: 1, netRevenue: 360_000, cancelled: 1, sub: 'Việt Nam' });
    expect(find(c.markets, 'Đà Nẵng')).toMatchObject({ netRevenue: 300_000 });
    expect(find(c.markets, 'Hoa Kỳ')).toMatchObject({ netRevenue: 200_000, sub: null });

    expect(find(c.staff, 'Hà quản lý')).toMatchObject({ basis: 'crm', orders: 1, netRevenue: 360_000, cancelled: 1 });
    expect(find(c.staff, 'Lan bán hàng')).toMatchObject({ basis: 'store', netRevenue: 300_000 });
    expect(find(c.staff, 'Chưa gán')).toMatchObject({ basis: 'none', orders: 2, netRevenue: 1_050_000 });

    expect(c.ads).toEqual([{ platform: 'meta', spend: 171_000, roas: 10 }]);
    for (const t of ['channels', 'markets', 'staff'])
      expect(c[t].reduce((a: number, r: Row) => a + r.netRevenue, 0)).toBe(1_710_000);
    expect(c.products.reduce((a: number, r: Row) => a + r.netRevenue, 0)).toBe(1_710_000);
  });

  it('follows the CRM owner when it changes', async () => {
    await db`UPDATE crm.contacts SET owner_id = ${managerId} WHERE id = ${binh}`;
    const c = vnd(await perf());
    expect(find(c.staff, 'Hà quản lý')).toMatchObject({ orders: 2, netRevenue: 1_210_000 });
    await db`UPDATE crm.contacts SET owner_id = NULL WHERE id = ${binh}`;
  });

  it('shows the owner every tile with real figures', async () => {
    const d = (await http.get('/api/v1/dashboard').set(as()).expect(200)).body;
    expect(d.hidden).toBe(0);
    expect(d.tiles).toHaveLength(16);
    const t = (k: string) => d.tiles.find((x: Row) => x.key === k) as Row;
    const month = `${vnDay(0).slice(0, 8)}01`;
    const p = (await http.get(`/api/v1/finance/profit?from=${month}&to=${vnDay(0)}`).set(as()).expect(200)).body;
    const pv = p.currencies.find((x: Row) => x.currency === 'VND');
    if (pv) {
      expect(t('revenue')).toMatchObject({ value: pv.netRevenue, currency: 'VND', unit: 'money' });
      expect(t('profit').value).toBe(pv.provisionalProfit);
      expect(t('ad_spend').value).toBe(pv.adSpend);
    }
    const [{ n }] = await db`SELECT count(*)::int AS n FROM commerce.orders WHERE tenant_id = ${tenantId} AND state <> 'cancelled'
      AND placed_at >= (${month}::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh'`;
    expect(t('orders').value).toBe(n);
    expect(t('alerts')).toMatchObject({ value: 1, tone: 'bad' });
    expect(t('alerts').hint).toContain('1 nguồn dữ liệu không đọc được');
    expect(t('channels')).toMatchObject({ value: 3 });
    expect(t('channels').hint).toContain('2 cửa hàng');
    // Nothing connected yet: the tile says so instead of a number.
    expect(t('vps')).toMatchObject({ value: null, hint: 'Chưa thêm máy chủ nào' });
    expect(t('customers_waiting').value).toBeNull();
    expect(t('ai_running')).toMatchObject({ value: null, hint: 'Chưa thêm AI Provider' });
  });

  it('leaves out the tiles a member may not see', async () => {
    const d = (await http.get('/api/v1/dashboard').set(as(memberToken)).expect(200)).body;
    const keys = d.tiles.map((x: Row) => x.key);
    expect(keys).toEqual(['content_made', 'content_published', 'customers_waiting', 'ai_running', 'tasks_running', 'channels']);
    expect(d.hidden).toBe(10);
  });

  it('counts only this tenant', async () => {
    const other = randomUUID();
    const store = randomUUID();
    await db`INSERT INTO identity.tenants (id, name, slug) VALUES (${other}, 'Shop khác', 'shop-khac-33')`;
    await db`INSERT INTO commerce.stores (id, tenant_id, platform, external_id, name, secret_name, currency, connected_by, connected_at, sync_error)
      VALUES (${store}, ${other}, 'poscake', '999', 'Shop khác POS', 'poscake.api_key', 'VND', ${userId}, now(), 'lỗi')`;
    await db`INSERT INTO commerce.orders (id, tenant_id, store_id, external_id, number, state, raw_status, total, currency, items, placed_at, updated_ext, subtotal, discount, shipping, tax, refunded, financial_status, source)
      VALUES (${randomUUID()}, ${other}, ${store}, 'X1', 'X1', 'completed', 'completed', 9000000, 'VND', '[]', ${noon(1)}, ${noon(1)}, 9000000, 0, 0, 0, 0, 'paid', 'web')`;
    const d = (await http.get('/api/v1/dashboard').set(as()).expect(200)).body;
    const t = (k: string) => d.tiles.find((x: Row) => x.key === k) as Row;
    expect(t('channels').value).toBe(3);
    expect(t('alerts').value).toBe(1);
    expect(vnd(await perf()).totals.netRevenue).toBe(1_710_000);
  });
});
