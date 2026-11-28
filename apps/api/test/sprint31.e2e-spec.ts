import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { admin, APP_URL, resetDatabase, startApp } from './helpers';

const OWNER = {
  email: 'owner31@example.com',
  password: 'mat-khau-rat-dai-123',
  displayName: 'Chủ shop',
  tenantName: 'Maris Fishing',
};
const SHOP = 'maris-fishing.myshopify.com';
const CLIENT_ID = 'a1b2c3d4e5f6client31';
const CLIENT_SECRET = 'test-test-test-31';
const POS_SHOP = '6036602';
const POS_KEY = 'test-test-pos-31';
const SCOPES = 'read_products,read_inventory,read_locations,read_orders';

/** A date some days back, in Vietnam (the market's time zone). */
const vnDay = (back: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(Date.now() - back * 86_400_000));
/** Noon in Vietnam on that day, as UTC. */
const noon = (back: number, hourShift = 0) => new Date(Date.parse(`${vnDay(back)}T05:00:00Z`) + hourShift * 3_600_000);

interface ShopOrder {
  id: number;
  at: Date;
  updated: Date;
  cancelled: boolean;
  fin: string;
  ful: string;
  phone: string | null;
  name: string;
  subtotal: number;
  discount: number;
  shipping: number;
  refunded: number;
  items: { sku: string; quantity: number; price: number }[];
}

const money = (n: number) => ({ shopMoney: { amount: n.toFixed(2), currencyCode: 'VND' } });

/** Shopify (under /<shop domain>) and POSCake (under /pos) with orders that carry their money. */
class FakeStores {
  server!: Server;
  url = '';
  shopOrders: ShopOrder[] = [
    // Paid and delivered, with a discount and shipping.
    { id: 2001, at: noon(3), updated: noon(3, 1), cancelled: false, fin: 'PAID', ful: 'FULFILLED', phone: '+84 912 345 678', name: 'Nguyễn Lan', subtotal: 358_200, discount: 39_800, shipping: 30_000, refunded: 0, items: [{ sku: 'AO-01', quantity: 2, price: 199_000 }] },
    // Cash on delivery, not paid yet.
    { id: 2002, at: noon(2), updated: noon(2, 1), cancelled: false, fin: 'PENDING', ful: 'UNFULFILLED', phone: '0987 000 111', name: 'Trần Minh', subtotal: 200_000, discount: 0, shipping: 0, refunded: 0, items: [{ sku: 'MOI', quantity: 8, price: 25_000 }] },
    // Cancelled.
    { id: 2003, at: noon(2), updated: noon(2, 2), cancelled: true, fin: 'VOIDED', ful: 'UNFULFILLED', phone: '0987 000 222', name: 'Lê Hùng', subtotal: 850_000, discount: 0, shipping: 0, refunded: 0, items: [{ sku: 'CAN', quantity: 1, price: 850_000 }] },
    // Delivered, part refunded.
    { id: 2004, at: noon(1), updated: noon(1, 3), cancelled: false, fin: 'PARTIALLY_REFUNDED', ful: 'FULFILLED', phone: '0987 000 333', name: 'Phạm Thu', subtotal: 500_000, discount: 0, shipping: 0, refunded: 100_000, items: [{ sku: 'BO', quantity: 1, price: 500_000 }] },
  ];
  posOrders: Record<string, unknown>[] = [
    // POSCake's copy of Shopify #2001: same buyer, same amount, two hours later.
    { id: 601, display_id: 601, status: 3, inserted_at: noon(3, 2).toISOString().slice(0, 19), updated_at: noon(3, 3).toISOString().slice(0, 19), bill_full_name: 'Lan Nguyễn', bill_phone_number: '0912345678', total_price: 388_200, total_discount: 39_800, shipping_fee: 30_000, items: [{ quantity: 2, variation_info: { name: 'Áo thun S', display_id: 'AO-01', retail_price: 199_000 } }] },
    // Confirmed in the shop, not delivered.
    { id: 602, display_id: 602, status: 1, inserted_at: noon(1).toISOString().slice(0, 19), updated_at: noon(1, 1).toISOString().slice(0, 19), bill_full_name: 'Hoa', bill_phone_number: '0977 555 666', total_price: 170_000, total_discount: 0, shipping_fee: 20_000, items: [{ quantity: 6, variation_info: { name: 'Mồi câu', display_id: 'MOI', retail_price: 25_000 } }] },
    // An order without discount or shipping fields: MARIS estimates its money.
    { id: 603, display_id: 603, status: 16, inserted_at: noon(1).toISOString().slice(0, 19), updated_at: noon(1, 1).toISOString().slice(0, 19), bill_full_name: 'Khách lẻ', bill_phone_number: null, total_price: 120_000, items: [{ quantity: 1, variation_info: { name: 'Hộp mồi', display_id: 'HOP', retail_price: 120_000 } }] },
  ];

  async start() {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  stop() {
    return new Promise<void>((r) => this.server.close(() => r()));
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const u = new URL(req.url!, this.url);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const type = req.headers['content-type'] ?? '';
    const body = (
      type.startsWith('application/json')
        ? JSON.parse(raw || '{}')
        : Object.fromEntries(new URLSearchParams(raw))
    ) as Record<string, unknown>;
    const send = (status: number, b: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(b));
    };
    if (u.pathname.startsWith('/pos/')) {
      if (u.searchParams.get('api_key') !== POS_KEY) return send(401, { success: false });
      const p = u.pathname.slice(4);
      if (p === '/shops') return send(200, { success: true, shops: [{ id: Number(POS_SHOP), name: 'Maris POS' }] });
      if (p === `/shops/${POS_SHOP}/warehouses`) return send(200, { success: true, data: [{ id: 'w-1', name: 'Kho chính' }] });
      if (p === `/shops/${POS_SHOP}/products/variations`) return send(200, { success: true, data: [], total_pages: 1 });
      if (p === `/shops/${POS_SHOP}/orders`) {
        const start = Number(u.searchParams.get('startDateTime') ?? 0);
        const list = this.posOrders.filter((o) => Date.parse(`${String(o.updated_at)}Z`) / 1000 > start);
        return send(200, { success: true, data: list, total_pages: 1 });
      }
      return send(404, { success: false });
    }
    const path = u.pathname.slice(SHOP.length + 1);
    if (path === '/admin/oauth/access_token') {
      if (body.client_secret !== CLIENT_SECRET) return send(400, { error: 'invalid_client' });
      return send(200, { access_token: 'shpat_31', scope: SCOPES, expires_in: 86399 });
    }
    if (req.headers['x-shopify-access-token'] !== 'shpat_31') return send(401, { errors: 'Invalid API key' });
    const q = String(body.query ?? '');
    const vars = (body.variables ?? {}) as Record<string, unknown>;
    const cost = { requestedQueryCost: 10, throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1990, restoreRate: 100 } };
    const ok = (data: unknown) => send(200, { data, extensions: { cost } });
    if (q.startsWith('query Shop')) return ok({ shop: { name: 'Maris Shopify', currencyCode: 'VND' } });
    if (q.startsWith('query Locations')) return ok({ locations: { nodes: [{ id: 'gid://shopify/Location/1', name: 'Kho', isActive: true }] } });
    if (q.startsWith('query Variants')) return ok({ productVariants: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } });
    if (q.startsWith('query Orders')) {
      const since = /updated_at:>'([^']+)'/.exec(String(vars.q ?? ''))?.[1];
      const list = this.shopOrders.filter((o) => !since || o.updated.toISOString() > since);
      return ok({
        orders: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: list.map((o) => ({
            id: `gid://shopify/Order/${o.id}`,
            name: `#${o.id}`,
            createdAt: o.at.toISOString(),
            updatedAt: o.updated.toISOString(),
            cancelledAt: o.cancelled ? o.updated.toISOString() : null,
            email: null,
            phone: o.phone,
            displayFinancialStatus: o.fin,
            displayFulfillmentStatus: o.ful,
            currentTotalPriceSet: money(o.subtotal + o.shipping - o.refunded),
            subtotalPriceSet: money(o.subtotal),
            totalDiscountsSet: money(o.discount),
            totalShippingPriceSet: money(o.shipping),
            totalTaxSet: money(0),
            totalRefundedSet: money(o.refunded),
            customer: { displayName: o.name },
            billingAddress: { name: o.name, phone: o.phone },
            lineItems: {
              nodes: o.items.map((i) => ({
                sku: i.sku,
                title: i.sku,
                quantity: i.quantity,
                originalUnitPriceSet: { shopMoney: { amount: i.price.toFixed(2) } },
              })),
            },
          })),
        },
      });
    }
    return send(200, { errors: [{ message: `unknown ${q.slice(0, 30)}` }] });
  }
}

describe('Sprint 31 (e2e): revenue in Business Intelligence', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const stores = new FakeStores();
  const db = admin();
  let token: string;
  let tenantId: string;
  let memberToken: string;
  let managerToken: string;
  let posId = '';
  const as = (t = token) => ({ Authorization: `Bearer ${t}`, 'X-Tenant-Id': tenantId });
  const F = '/api/v1/finance';
  const range = `from=${vnDay(6)}&to=${vnDay(0)}`;
  const revenue = async () => (await http.get(`${F}/revenue?${range}`).set(as()).expect(200)).body;
  const vnd = (r: { currencies: { currency: string }[] }) => r.currencies.find((c) => c.currency === 'VND') as Record<string, any>;
  const orderId = async (n: string) => (await db`SELECT id FROM commerce.orders WHERE number = ${n}`)[0]!.id as string;

  beforeAll(async () => {
    await resetDatabase();
    await stores.start();
    app = await startApp({
      SHOPIFY_ORIGIN: stores.url,
      POSCAKE_API_URL: `${stores.url}/pos`,
      COMMERCE_RETRY_BASE_MS: '1',
      COMMERCE_SYNC_MIN: '0',
      META_TIMEZONE: 'Asia/Ho_Chi_Minh',
      TIKTOK_PUBLISHER_ENABLED: 'false',
      YOUTUBE_UPLOADER_ENABLED: 'false',
    });
    http = request(app.getHttpServer());
    token = (await http.post('/api/v1/auth/bootstrap').send(OWNER).expect(201)).body.token;
    tenantId = (await http.get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).body.memberships[0].tenantId;
    const roles = (await http.get('/api/v1/roles').set(as()).expect(200)).body as { id: string; key: string }[];
    const join = async (key: string) => {
      const inv = await http
        .post('/api/v1/tenants/current/invitations')
        .set(as())
        .send({ email: `s31.${key}@example.com`, roleId: roles.find((r) => r.key === key)!.id })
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

    await http.post('/api/v1/secrets').set(as()).send({ name: 'shopify.client_secret', value: CLIENT_SECRET }).expect(201);
    await http.post('/api/v1/secrets').set(as()).send({ name: 'poscake.api_key', value: POS_KEY }).expect(201);
    await http.post('/api/v1/commerce/stores/shopify').set(as()).send({ shop: SHOP, clientId: CLIENT_ID }).expect(201);
    posId = (await http.post('/api/v1/commerce/stores/poscake').set(as()).send({ shopId: POS_SHOP }).expect(201)).body.id;
    const s = await http.post('/api/v1/commerce/sync').set(as()).expect(200);
    expect(s.body).toMatchObject({ stores: 2, orders: 7, errors: [] });
  });

  afterAll(async () => {
    await app.close();
    await stores.stop();
    await db.end();
  });

  it('keeps revenue to finance.read and changes to finance.manage', async () => {
    await http.get(`${F}/revenue?${range}`).set(as(memberToken)).expect(403);
    await http.get(`${F}/settings`).set(as(memberToken)).expect(403);
    const m = await http.get(`${F}/settings`).set(as(managerToken)).expect(200);
    expect(m.body.canManage).toBe(false);
    await http.get(`${F}/revenue?${range}`).set(as(managerToken)).expect(200);
    await http.post(`${F}/formulas`).set(as(managerToken)).send({ key: 'net_revenue', expression: 'subtotal' }).expect(403);
    await http.patch(`${F}/sources/${posId}`).set(as(managerToken)).send({ counted: false }).expect(403);
    await http.get(`${F}/revenue?from=${vnDay(0)}&to=${vnDay(3)}`).set(as()).expect(400);
  });

  it('keeps the money of each order the stores send', async () => {
    const [o] = await db`SELECT subtotal, discount, shipping, refunded, financial_status FROM commerce.orders WHERE number = '#2001'`;
    expect(o).toEqual({ subtotal: '398000.00', discount: '39800.00', shipping: '30000.00', refunded: '0.00', financial_status: 'paid' });
    const [c] = await db`SELECT cancelled_at FROM commerce.orders WHERE number = '#2003'`;
    expect(c!.cancelled_at).not.toBeNull();
    const [p] = await db`SELECT subtotal, financial_status FROM commerce.orders WHERE number = '603'`;
    expect(p).toEqual({ subtotal: null, financial_status: 'paid' });
  });

  it('reports gross, net and provisional revenue, refunds and cancellations, counting a sale in two stores once', async () => {
    const r = await revenue();
    expect(r.formulas).toEqual({
      gross_revenue: { version: 0, expression: 'subtotal' },
      net_revenue: { version: 0, expression: 'subtotal - discount - refunded' },
    });
    const v = vnd(r);
    // Counted: #2001, #2002, #2004, 602, 603. POSCake 601 repeats #2001; #2003 is cancelled.
    expect(v).toMatchObject({
      orders: 5,
      gross: 398_000 + 200_000 + 500_000 + 150_000 + 120_000,
      net: 358_200 + 200_000 + 400_000 + 150_000 + 120_000,
      provisional: 200_000 + 150_000 + 120_000,
      refunded: 100_000,
      returnedOrders: 0,
      cancelled: { orders: 1, value: 850_000 },
      discount: 39_800,
      shipping: 50_000,
      byStatus: {
        unreconciled: { orders: 2, net: 758_200 },
        estimated: { orders: 3, net: 470_000 },
        confirmed: { orders: 0, net: 0 },
      },
    });
    expect(v.daily).toHaveLength(7);
    expect(v.daily.find((d: { day: string }) => d.day === vnDay(1))).toEqual({
      day: vnDay(1),
      estimated: 270_000,
      unreconciled: 400_000,
      confirmed: 0,
    });
    const pos = v.stores.find((s: { platform: string }) => s.platform === 'poscake');
    expect(pos).toMatchObject({ orders: 2, duplicates: 1, net: 270_000 });
    expect(r.duplicates).toEqual([
      expect.objectContaining({ number: '601', storeName: 'Maris POS', otherNumber: '#2001', otherStoreName: 'Maris Shopify', bothCounted: false }),
    ]);
    expect(r.amountsMissing).toBe(1);
    expect(r.warnings).toEqual([expect.stringMatching(/1 đơn chưa có số tiền chi tiết/)]);
  });

  it('counts both orders when a person says they are two sales, and can undo it', async () => {
    const [a, b] = [await orderId('601'), await orderId('#2001')];
    await http.post(`${F}/duplicates`).set(as()).send({ orderId: a, otherId: b, duplicate: false }).expect(200);
    let r = await revenue();
    expect(vnd(r).orders).toBe(6);
    expect(r.duplicates).toEqual([expect.objectContaining({ number: '601', otherNumber: '#2001', bothCounted: true })]);
    await http.post(`${F}/duplicates`).set(as()).send({ orderId: b, otherId: a, duplicate: true }).expect(200);
    r = await revenue();
    expect(vnd(r).orders).toBe(5);
    const [audit] = await db`SELECT metadata FROM security.audit_logs WHERE action = 'finance.duplicate_decided' ORDER BY created_at LIMIT 1`;
    expect(audit!.metadata).toEqual({ orders: ['#2001', '601'], bothCounted: true });
  });

  it('changes a formula as a new version, keeping the old ones', async () => {
    const bad = await http.post(`${F}/formulas`).set(as()).send({ key: 'net_revenue', expression: 'subtotal - cost' }).expect(400);
    expect(bad.body.error.code).toBe('FINANCE_FORMULA_INVALID');
    expect(bad.body.error.message).toMatch(/Không có biến "cost"/);
    await http.post(`${F}/formulas`).set(as()).send({ key: 'net_revenue', expression: 'require("fs")' }).expect(400);
    const s = await http
      .post(`${F}/formulas`)
      .set(as())
      .send({ key: 'net_revenue', expression: 'subtotal-discount-refunded+shipping', note: 'Tính cả phí giao' })
      .expect(201);
    const net = s.body.formulas.find((f: { key: string }) => f.key === 'net_revenue');
    expect(net.current).toMatchObject({ version: 1, expression: 'subtotal - discount - refunded + shipping', note: 'Tính cả phí giao', createdBy: 'Chủ shop' });
    expect(net.history.map((h: { version: number }) => h.version)).toEqual([1, 0]);
    const same = await http.post(`${F}/formulas`).set(as()).send({ key: 'net_revenue', expression: 'subtotal - discount - refunded + shipping' }).expect(409);
    expect(same.body.error.code).toBe('FINANCE_FORMULA_SAME');
    const r = await revenue();
    expect(r.formulas.net_revenue).toEqual({ version: 1, expression: 'subtotal - discount - refunded + shipping' });
    // #2001 and 602 carry 30 000 and 20 000 shipping.
    expect(vnd(r).net).toBe(1_228_200 + 50_000);
    // Back to MARIS's formula: version 2, the same words as version 0.
    await http.post(`${F}/formulas`).set(as()).send({ key: 'net_revenue', expression: 'subtotal - discount - refunded' }).expect(201);
    expect(vnd(await revenue()).net).toBe(1_228_200);
    const [audit] = await db`SELECT metadata FROM security.audit_logs WHERE action = 'finance.formula_saved' ORDER BY created_at LIMIT 1`;
    expect(audit!.metadata).toMatchObject({ key: 'net_revenue', version: 1, from: 'subtotal - discount - refunded' });
  });

  it('leaves a store out of revenue', async () => {
    const s = await http.patch(`${F}/sources/${posId}`).set(as()).send({ counted: false }).expect(200);
    expect(s.body.stores.find((x: { id: string }) => x.id === posId).counted).toBe(false);
    const r = await revenue();
    expect(r.excludedStores).toEqual(['Maris POS']);
    expect(vnd(r).orders).toBe(3);
    expect(r.duplicates).toEqual([]);
    await http.patch(`${F}/sources/${posId}`).set(as()).send({ counted: true }).expect(200);
    expect(vnd(await revenue()).orders).toBe(5);
    await http.patch(`${F}/sources/${randomUUID()}`).set(as()).send({ counted: false }).expect(404);
  });

  it('confirms a checked period, keeps its totals and shows when they change', async () => {
    const from = vnDay(6);
    const to = vnDay(1);
    await http.post(`${F}/closes`).set(as()).send({ from, to: vnDay(0) }).expect(400);
    const c = await http.post(`${F}/closes`).set(as()).send({ from, to, note: 'Đã đối chiếu sao kê' }).expect(201);
    const close = c.body.closes[0];
    expect(close).toMatchObject({
      from,
      to,
      totals: [{ currency: 'VND', orders: 5, gross: 1_368_000, net: 1_228_200 }],
      formulaVersions: { gross_revenue: 0, net_revenue: 2 },
      note: 'Đã đối chiếu sao kê',
      confirmedBy: 'Chủ shop',
      changed: false,
    });
    await http.post(`${F}/closes`).set(as()).send({ from: vnDay(2), to: vnDay(2) }).expect(409);
    let r = await revenue();
    expect(vnd(r).byStatus).toMatchObject({ confirmed: { orders: 5, net: 1_228_200 }, estimated: { orders: 0 }, unreconciled: { orders: 0 } });
    expect(vnd(r).provisional).toBe(0);
    expect(r.closes).toHaveLength(1);

    // Shopify refunds more on #2004 after the period was confirmed.
    const o = stores.shopOrders.find((x) => x.id === 2004)!;
    o.refunded = 200_000;
    o.updated = new Date();
    await http.post('/api/v1/commerce/sync').set(as()).expect(200);
    r = await revenue();
    expect(r.closes[0].changed).toBe(true);
    expect(r.warnings).toEqual(expect.arrayContaining([expect.stringMatching(/đã khác lúc xác nhận/)]));

    await http.post(`${F}/closes/${close.id}/reopen`).set(as()).send({ reason: 'x' }).expect(400);
    const re = await http.post(`${F}/closes/${close.id}/reopen`).set(as()).send({ reason: 'Shopify hoàn thêm tiền' }).expect(200);
    expect(re.body.closes[0]).toMatchObject({ reopenedBy: 'Chủ shop', reopenReason: 'Shopify hoàn thêm tiền' });
    await http.post(`${F}/closes/${close.id}/reopen`).set(as()).send({ reason: 'lần nữa' }).expect(409);
    r = await revenue();
    expect(vnd(r).byStatus.confirmed.orders).toBe(0);
    expect(r.closes).toEqual([]);
    const actions = (await db`SELECT action FROM security.audit_logs WHERE action LIKE 'finance.period%'`).map((a) => a.action);
    expect(actions.sort()).toEqual(['finance.period_confirmed', 'finance.period_reopened']);
  });

  it('lists the orders behind the figures', async () => {
    const all = (await http.get(`${F}/orders?${range}`).set(as()).expect(200)).body;
    expect(all.total).toBe(7);
    const dup = (await http.get(`${F}/orders?${range}&status=duplicate`).set(as()).expect(200)).body;
    expect(dup.items).toEqual([expect.objectContaining({ number: '601', duplicateOf: '#2001', dataStatus: null })]);
    const est = (await http.get(`${F}/orders?${range}&status=estimated`).set(as()).expect(200)).body;
    expect(est.items.map((i: { number: string }) => i.number).sort()).toEqual(['#2002', '602', '603']);
    expect(est.items.find((i: { number: string }) => i.number === '603').amountsKnown).toBe(false);
    const can = (await http.get(`${F}/orders?${range}&status=cancelled`).set(as()).expect(200)).body;
    expect(can.items).toEqual([expect.objectContaining({ number: '#2003', dataStatus: null, gross: 850_000 })]);
    await http.get(`${F}/orders?${range}&status=nope`).set(as()).expect(400);
  });

  it('keeps one tenant out of another tenant’s finance settings (RLS)', async () => {
    const appSql = postgres(APP_URL, { max: 1, onnotice: () => {} });
    const count = (tenant: string) =>
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenant}, true)`;
        const out: number[] = [];
        for (const t of ['store_settings', 'formulas', 'not_duplicates', 'closes'])
          out.push((await tx`SELECT count(*)::int AS n FROM ${tx('finance.' + t)}`)[0]!.n);
        return out;
      });
    const mine = await count(tenantId);
    expect(mine[0]).toBeGreaterThan(0);
    expect(mine[1]).toBeGreaterThan(0);
    expect(await count(randomUUID())).toEqual([0, 0, 0, 0]);
    await expect(
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${randomUUID()}, true)`;
        await tx`INSERT INTO finance.store_settings (store_id, tenant_id, counted, updated_by) VALUES (${posId}, ${tenantId}, false, ${randomUUID()})`;
      }),
    ).rejects.toThrow(/row-level security/);
    await expect(
      appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
        await tx`UPDATE finance.formulas SET expression = 'total'`;
      }),
    ).rejects.toThrow(/permission denied/);
    await appSql.end();
  });
});
