import { monthsOf, previousPeriod, reconcileFindings, toCsv, cogsOf, sourceLabel, splitByLines, costBook, expensePerDay, keptShareOf, dataStatusOf, evalFormula, findDuplicates, FormulaError, normalizeFormula, pairKey, parseFormula, varsOf, type DupCandidate } from './rules';
import { poscakeAmounts, poscakeOrigin, shopifyOrigin, skuNorm, shopifyAmounts, shopifyFinancialStatus } from '../commerce/rules';

const V = { subtotal: 500_000, discount: 50_000, shipping: 30_000, tax: 0, refunded: 100_000, total: 380_000 };

describe('finance rules', () => {
  it('reads formulas of amounts, numbers, + - * / and brackets only', () => {
    expect(evalFormula(parseFormula('subtotal - discount - refunded'), V)).toBe(350_000);
    expect(evalFormula(parseFormula('(subtotal + shipping) * 0.9'), V)).toBe(477_000);
    expect(evalFormula(parseFormula('-discount / 0'), V)).toBe(0);
    expect(evalFormula(parseFormula('total / 3'), V)).toBe(126_666.67);
    expect(normalizeFormula('subtotal-discount  -(refunded*2)')).toBe('subtotal - discount - (refunded * 2)');
    for (const bad of ['', 'subtotal +', 'price', 'process.exit()', 'subtotal; 1', '(subtotal', 'subtotal)', '1 2'])
      expect(() => parseFormula(bad)).toThrow(FormulaError);
    expect(() => parseFormula('profit')).toThrow(/Không có biến "profit"/);
  });

  it('estimates the money of orders read before amounts were kept', () => {
    const base = { state: 'completed', financialStatus: 'paid', total: 380_000, discount: null, shipping: null, tax: null, refunded: null };
    expect(varsOf({ ...base, subtotal: null, items: [{ quantity: 2, price: 200_000 }] })).toEqual({
      known: false,
      vars: { subtotal: 400_000, discount: 20_000, shipping: 0, tax: 0, refunded: 0, total: 380_000 },
    });
    expect(varsOf({ ...base, state: 'returned', subtotal: null, items: [] }).vars.refunded).toBe(380_000);
    expect(varsOf({ ...base, subtotal: 500_000, discount: 50_000, items: [] })).toMatchObject({ known: true, vars: { subtotal: 500_000, discount: 50_000 } });
  });

  it('tells estimated, not yet reconciled and confirmed apart', () => {
    expect(dataStatusOf({ state: 'new', financialStatus: 'pending' }, true, false)).toBe('estimated');
    expect(dataStatusOf({ state: 'shipping', financialStatus: 'paid' }, true, false)).toBe('unreconciled');
    expect(dataStatusOf({ state: 'completed', financialStatus: 'pending' }, true, false)).toBe('unreconciled');
    expect(dataStatusOf({ state: 'completed', financialStatus: 'paid' }, false, false)).toBe('estimated');
    expect(dataStatusOf({ state: 'new', financialStatus: null }, false, true)).toBe('confirmed');
  });

  it('counts a sale in two stores once, keeping the first store connected', () => {
    const t = (h: number) => new Date(Date.UTC(2026, 10, 20, h));
    const shopify = new Date('2026-01-01');
    const pos = new Date('2026-02-01');
    const c = (id: string, storeId: string, contactId: string | null, total: number, h: number): DupCandidate => ({
      id,
      storeId,
      contactId,
      currency: 'VND',
      total,
      placedAt: t(h),
      storeSince: storeId === 'S' ? shopify : pos,
    });
    const rows = [
      c('s1', 'S', 'lan', 398_000, 3),
      c('p1', 'P', 'lan', 398_000, 5), // POSCake copy of s1
      c('p2', 'P', 'lan', 398_000, 6), // repeats s2: s1 already absorbed its POSCake copy
      c('s2', 'S', 'lan', 398_000, 3), // same store: never a duplicate of s1
      c('p3', 'P', 'minh', 100_000, 4), // other buyer
      c('p4', 'P', null, 398_000, 3), // no buyer: cannot match
      c('p5', 'P', 'lan', 450_000, 4), // other amount
    ];
    const d = findDuplicates(rows, new Set());
    expect(Object.fromEntries(d)).toEqual({ p1: 's1', p2: 's2' });
    const kept = findDuplicates(rows, new Set([pairKey('p1', 's1')]));
    expect(kept.get('p1')).toBe('s2');
    expect(findDuplicates([c('s1', 'S', 'lan', 398_000, 3), c('p1', 'P', 'lan', 398_000, 30)], new Set()).size).toBe(0);
  });

  it('reads Shopify and POSCake order money', () => {
    const m = (amount: string) => ({ shopMoney: { amount } });
    expect(
      shopifyAmounts({
        subtotalPriceSet: m('358200.00'),
        totalDiscountsSet: m('39800.00'),
        totalShippingPriceSet: m('30000.00'),
        totalTaxSet: m('0.00'),
        totalRefundedSet: m('0.00'),
      }),
    ).toEqual({ subtotal: 398_000, discount: 39_800, shipping: 30_000, tax: 0, refunded: 0 });
    expect(shopifyAmounts({})).toBeNull();
    expect(shopifyFinancialStatus('PARTIALLY_REFUNDED')).toBe('partially_refunded');
    expect(shopifyFinancialStatus('AUTHORIZED')).toBe('pending');
    expect(shopifyFinancialStatus(null)).toBeNull();
    const items = [{ quantity: 1, price: 189_000 }];
    expect(poscakeAmounts({ status: 3, total_price: 199_000, total_discount: 20_000, shipping_fee: 30_000 }, 'VND', items)).toEqual({
      subtotal: 189_000,
      discount: 20_000,
      shipping: 30_000,
      tax: 0,
      refunded: 0,
    });
    expect(poscakeAmounts({ status: 5, total_price: 189_000, total_discount: 0 }, 'VND', items)!.refunded).toBe(189_000);
    expect(poscakeAmounts({ status: 3, total_price: 189_000 }, 'VND', items)).toBeNull();
  });

  it('reads profit formulas with the period totals only', () => {
    const names = ['net_revenue', 'cogs', 'ad_spend'];
    expect(evalFormula(parseFormula('net_revenue - cogs - ad_spend', names), { net_revenue: 1000, cogs: 400, ad_spend: 150 })).toBe(450);
    expect(() => parseFormula('subtotal - cogs', names)).toThrow(/Không có biến "subtotal"/);
  });

  it('costs goods sold at the unit cost of the order day, keeping what was not refunded', () => {
    const book = costBook([
      { skuNorm: 'AO-01', currency: 'VND', from: '2026-11-01', cost: 80_000 },
      { skuNorm: 'AO-01', currency: 'VND', from: '2026-11-20', cost: 90_000 },
      { skuNorm: 'CAN', currency: 'USD', from: '2026-01-01', cost: 20 },
    ]);
    expect(book('AO-01', 'VND', '2026-10-31')).toBeNull();
    expect(book('AO-01', 'VND', '2026-11-19')).toBe(80_000);
    expect(book('AO-01', 'VND', '2026-11-20')).toBe(90_000);
    expect(book('CAN', 'VND', '2026-11-20')).toBeNull();
    const items = [
      { sku: 'ao-01 ', quantity: 2 },
      { sku: null, quantity: 1 },
      { sku: 'MOI', quantity: 3 },
    ];
    expect(cogsOf(items, 1, (s) => book(s, 'VND', '2026-11-21'), skuNorm)).toEqual({
      cogs: 180_000,
      missing: [
        { sku: '(không có SKU)', units: 1 },
        { sku: 'MOI', units: 3 },
      ],
    });
    expect(keptShareOf({ subtotal: 500_000, discount: 0, refunded: 100_000 })).toBe(0.8);
    expect(keptShareOf({ subtotal: 500_000, discount: 0, refunded: 600_000 })).toBe(0);
    expect(keptShareOf({ subtotal: 0, discount: 0, refunded: 10 })).toBe(1);
  });

  it('spreads an expense evenly over the days it covers', () => {
    const per = expensePerDay({ amount: 3_000_000, from: '2026-11-01', to: '2026-11-30' }, ['2026-10-31', '2026-11-01', '2026-11-30']);
    expect([...per]).toEqual([
      ['2026-11-01', 100_000],
      ['2026-11-30', 100_000],
    ]);
  });
});

describe('performance (Sprint 33)', () => {
  it('splits an order over its lines by value, keeping the total', () => {
    expect(splitByLines(300_000, [{ price: 25_000, quantity: 4 }, { price: 200_000, quantity: 1 }])).toEqual([100_000, 200_000]);
    const odd = splitByLines(100, [{ price: 1, quantity: 1 }, { price: 1, quantity: 1 }, { price: 1, quantity: 1 }]);
    expect(odd).toEqual([33.33, 33.33, 33.34]);
    // No prices: by quantity; nothing at all: the first line takes it.
    expect(splitByLines(90, [{ price: 0, quantity: 1 }, { price: 0, quantity: 2 }])).toEqual([30, 60]);
    expect(splitByLines(50, [{ price: 0, quantity: 0 }])).toEqual([50]);
    expect(splitByLines(50, [])).toEqual([]);
  });

  it('names Shopify sales channels and keeps other names', () => {
    expect(sourceLabel('web')).toBe('Cửa hàng trực tuyến');
    expect(sourceLabel('shopify_draft_order')).toBe('Đơn tạo tay');
    expect(sourceLabel('Shopee')).toBe('Shopee');
    expect(sourceLabel(null)).toBe('Không rõ nguồn');
  });

  it('reads where an order came from and goes to', () => {
    expect(
      shopifyOrigin({ sourceName: 'web', shippingAddress: { countryCodeV2: 'vn', province: ' Hà  Nội ' }, billingAddress: { countryCodeV2: 'US', province: 'CA' } }),
    ).toEqual({ source: 'web', country: 'VN', region: 'Hà Nội', seller: null });
    // Picked up in store: no shipping address, the billing one gives the market.
    expect(shopifyOrigin({ sourceName: 'pos', shippingAddress: null, billingAddress: { countryCodeV2: 'US', province: null } })).toEqual({
      source: 'pos',
      country: 'US',
      region: null,
      seller: null,
    });
    expect(
      poscakeOrigin({ order_sources_name: 'Facebook', shipping_address: { province_name: 'Đà Nẵng' }, assigning_seller: { name: 'Lan' }, creator: { name: 'Admin' } }),
    ).toEqual({ source: 'Facebook', country: 'VN', region: 'Đà Nẵng', seller: 'Lan' });
    expect(poscakeOrigin({ creator: { name: 'Admin' }, shipping_address: { country_code: 'xx1' } })).toEqual({
      source: null,
      country: null,
      region: null,
      seller: 'Admin',
    });
  });

  it('cuts a period into calendar months and finds the period before it', () => {
    expect(monthsOf('2026-01-15', '2026-03-10')).toEqual([
      { label: '1/2026', from: '2026-01-15', to: '2026-01-31' },
      { label: '2/2026', from: '2026-02-01', to: '2026-02-28' },
      { label: '3/2026', from: '2026-03-01', to: '2026-03-10' },
    ]);
    expect(monthsOf('2025-12-31', '2026-01-01').map((m) => m.label)).toEqual(['12/2025', '1/2026']);
    expect(monthsOf('2024-02-01', '2024-02-29')).toEqual([{ label: '2/2024', from: '2024-02-01', to: '2024-02-29' }]);
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-01-29', to: '2026-02-28' });
    expect(previousPeriod('2026-01-01', '2026-01-01')).toEqual({ from: '2025-12-31', to: '2025-12-31' });
  });

  it('writes CSV that spreadsheets open safely', () => {
    const csv = toCsv([
      ['Tên', 'Số'],
      ['Áo "đẹp", size M', 1_250_000.5],
      ['=HYPERLINK("http://x")', -3],
      ['+84 912', null],
      ['@sum', Number.NaN],
      ['dòng\nhai', 0],
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.slice(1).split('\r\n')).toEqual([
      'Tên,Số',
      '"Áo ""đẹp"", size M",1250000.5',
      '"\'=HYPERLINK(""http://x"")",-3',
      "'+84 912,",
      "'@sum,",
      '"dòng\nhai",0',
      '',
    ]);
  });

  it('says in words where the ad platforms claim more than the stores sold', () => {
    const base = { currency: 'VND', netRevenue: 1_000_000, orders: 4, value: 0, conversions: 0, spend: 0, platforms: [] };
    expect(reconcileFindings(base)).toEqual([]);
    const meta = { label: 'Meta', value: 1_200_000, hasValue: true };
    const google = { label: 'Google Ads', value: 500_000, hasValue: true };
    const f = reconcileFindings({ ...base, value: 1_700_000, conversions: 6, spend: 300_000, platforms: [meta, google] });
    expect(f).toHaveLength(3);
    expect(f[0]).toMatch(/170% doanh thu thật/);
    expect(f[1]).toMatch(/6 chuyển đổi, nhiều hơn 4 đơn/);
    expect(f[2]).toMatch(/riêng Meta/);
    expect(reconcileFindings({ ...base, netRevenue: 0, orders: 0, spend: 100 })[0]).toMatch(/không có doanh thu thật/);
    expect(reconcileFindings({ ...base, spend: 100, platforms: [{ label: 'Meta', value: 0, hasValue: true }] })[0]).toMatch(/pixel/);
    // TikTok Ads sends no value, so no value is not a tracking problem.
    expect(reconcileFindings({ ...base, spend: 100, conversions: 2, platforms: [{ label: 'TikTok Ads', value: 0, hasValue: false }] })).toEqual([]);
  });
});
