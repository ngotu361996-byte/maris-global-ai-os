'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  FINANCE_COST_LIMITS,
  FINANCE_EXPENSE_CATEGORIES,
  FINANCE_EXPENSE_LABEL,
  FINANCE_FORMULA_LABEL,
  FINANCE_FORMULA_VARIABLES,
  FINANCE_PROFIT_KEYS,
  FINANCE_PROFIT_VARIABLE_LABEL,
  type FinanceExpenseRow,
  type FinanceFormulaKey,
  type FinanceProfitFigures,
  type FinanceProfitResponse,
  type FinanceProfitVariable,
  type FinanceSettingsResponse,
  type FinanceStoreSource,
  type FinanceUnitCostsResponse,
} from '@maris/contracts';
import { money, num, PeriodPicker, rangeOf, shift, Tile, todayIn, vnDate, when, type PeriodKey } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const REFRESH_MS = 120_000;
const AD_LABEL = { meta: 'Meta', google_ads: 'Google Ads', tiktok_ads: 'TikTok Ads' } as const;

/** Net revenue, each cost taken from it, and what is left, as bars on one scale. */
function Breakdown({ f }: { f: FinanceProfitFigures }) {
  const rows: { label: string; value: number; hint?: string; kind: 'rev' | 'cost' | 'result' }[] = [
    { label: 'Doanh thu thuần', value: f.netRevenue, kind: 'rev', hint: `${num(f.orders)} đơn` },
    { label: 'Giá vốn hàng bán', value: f.cogs, kind: 'cost', hint: f.unitsWithoutCost ? `${num(f.unitsWithoutCost)} sản phẩm chưa có giá vốn` : undefined },
    { label: 'Lợi nhuận gộp', value: f.grossProfit, kind: 'result' },
    { label: 'Phí nền tảng', value: f.platformFees, kind: 'cost' },
    { label: 'Chi phí vận chuyển', value: f.shippingCost, kind: 'cost' },
    {
      label: 'Quảng cáo',
      value: f.adSpend,
      kind: 'cost',
      hint: f.adSpendByPlatform.filter((a) => a.spend).map((a) => `${AD_LABEL[a.platform]} ${money(a.spend, f.currency)}`).join(' · ') || undefined,
    },
    {
      label: 'Chi phí vận hành',
      value: f.operatingCost,
      kind: 'cost',
      hint: f.operatingByCategory.map((o) => `${FINANCE_EXPENSE_LABEL[o.category]} ${money(o.amount, f.currency)}`).join(' · ') || undefined,
    },
    { label: 'Lợi nhuận tạm tính', value: f.provisionalProfit, kind: 'result' },
  ];
  const scale = Math.max(...rows.map((r) => Math.abs(r.value)), 1);
  return (
    <div className="space-y-2 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[9rem_1fr] items-center gap-x-3 gap-y-0.5 sm:grid-cols-[11rem_1fr_9rem]">
          <span className={r.kind === 'result' ? 'font-medium' : ''}>
            {r.kind === 'cost' ? '− ' : r.kind === 'result' ? '= ' : ''}
            {r.label}
          </span>
          <div className="h-3 rounded bg-bg" aria-hidden>
            <div
              className="h-3 rounded"
              style={{
                width: `${(Math.abs(r.value) / scale) * 100}%`,
                minWidth: r.value ? 2 : 0,
                background: r.kind === 'cost' ? 'var(--series-2)' : r.value < 0 ? 'var(--danger)' : 'var(--series-1)',
              }}
            />
          </div>
          <span className={`text-right tabular-nums max-sm:col-start-2 max-sm:text-left ${r.kind === 'result' ? 'font-medium' : ''} ${r.value < 0 ? 'text-danger' : ''}`}>
            {money(r.value, f.currency)}
          </span>
          {r.hint && <span className="col-span-full text-xs text-muted sm:col-start-2">{r.hint}</span>}
        </div>
      ))}
    </div>
  );
}

/** Profit per day around a zero line: above it a profitable day, below it a loss. */
function DailyProfit({ f }: { f: FinanceProfitFigures }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(...f.daily.map((d) => d.profit), 0);
  const bottom = Math.min(...f.daily.map((d) => d.profit), 0);
  const span = top - bottom || 1;
  const h = hover === null ? null : f.daily[hover]!;
  return (
    <figure aria-label={`Lợi nhuận theo ngày (${f.currency})`}>
      <div className="mb-2 min-h-4 text-right text-xs">
        {h ? (
          <span>
            {vnDate(h.day)}: doanh thu thuần {money(h.netRevenue, f.currency)} · chi phí {money(h.costs, f.currency)} ·{' '}
            <b className={h.profit < 0 ? 'text-danger' : ''}>lợi nhuận {money(h.profit, f.currency)}</b>
          </span>
        ) : (
          <span className="text-muted">Rê chuột lên một ngày để xem số liệu</span>
        )}
      </div>
      <div className="relative flex h-40 gap-0.5" onMouseLeave={() => setHover(null)}>
        <div className="absolute inset-x-0 border-t border-line" style={{ top: `${(top / span) * 100}%` }} aria-hidden />
        {f.daily.map((d, i) => (
          <div
            key={d.day}
            className="relative h-full flex-1"
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            tabIndex={0}
            aria-label={`${d.day}: lợi nhuận ${money(d.profit, f.currency)}`}
          >
            {d.profit !== 0 && (
              <div
                className={`absolute inset-x-0 ${d.profit > 0 ? 'rounded-t' : 'rounded-b'}`}
                style={{
                  top: `${((top - Math.max(d.profit, 0)) / span) * 100}%`,
                  height: `${Math.max((Math.abs(d.profit) / span) * 100, 1)}%`,
                  background: d.profit > 0 ? 'var(--series-1)' : 'var(--danger)',
                  opacity: hover === null || hover === i ? 1 : 0.6,
                }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>{f.daily[0] && vnDate(f.daily[0].day)}</span>
        <span>
          Lãi nhất {money(top, f.currency)} · lỗ nhất {money(bottom, f.currency)}
        </span>
        <span>{f.daily.at(-1) && vnDate(f.daily.at(-1)!.day)}</span>
      </div>
    </figure>
  );
}

/** Platform fee and shipping cost of one store, edited in place. */
function StoreFees({ st, manage, busy, save }: { st: FinanceStoreSource; manage: boolean; busy: boolean; save: (st: FinanceStoreSource, v: Record<string, number>) => void }) {
  const [v, setV] = useState({ feePercent: String(st.feePercent), feePerOrder: String(st.feePerOrder), shippingCostPerOrder: String(st.shippingCostPerOrder) });
  const dirty = Number(v.feePercent) !== st.feePercent || Number(v.feePerOrder) !== st.feePerOrder || Number(v.shippingCostPerOrder) !== st.shippingCostPerOrder;
  const field = (k: keyof typeof v, label: string, suffix: string, max?: number) => (
    <label className="text-xs text-muted">
      {label}
      <span className="flex items-center gap-1">
        <input
          type="number"
          min={0}
          max={max}
          step="any"
          className={`${inputCls} w-28 text-right tabular-nums`}
          value={v[k]}
          disabled={!manage}
          onChange={(e) => setV({ ...v, [k]: e.target.value })}
        />
        <span>{suffix}</span>
      </span>
    </label>
  );
  return (
    <li className="flex flex-wrap items-end gap-3 border-t border-line py-2">
      <div className="min-w-40 flex-1">
        <div className="font-medium">{st.name}</div>
        <div className="text-xs text-muted">
          {st.platform === 'shopify' ? 'Shopify' : 'POSCake'} · {st.currency}
          {st.counted ? '' : ' · không tính vào doanh thu'}
        </div>
      </div>
      {field('feePercent', 'Phí nền tảng', '%', 100)}
      {field('feePerOrder', 'Phí cố định mỗi đơn', st.currency)}
      {field('shippingCostPerOrder', 'Vận chuyển mỗi đơn', st.currency)}
      {manage && (
        <button
          className={btnGhostCls}
          disabled={busy || !dirty}
          onClick={() => save(st, { feePercent: Number(v.feePercent), feePerOrder: Number(v.feePerOrder), shippingCostPerOrder: Number(v.shippingCostPerOrder) })}
        >
          Lưu
        </button>
      )}
    </li>
  );
}

/** Reads "SKU, cost[, currency][, from]" lines, as pasted from a spreadsheet. */
function parseCostLines(text: string, currency: string, from: string): { items: { sku: string; cost: number; currency: string; from: string }[]; bad: number[] } {
  const items: { sku: string; cost: number; currency: string; from: string }[] = [];
  const bad: number[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return;
    const parts = line.split(/[\t,;]/).map((x) => x.trim());
    const cost = Number((parts[1] ?? '').replace(/[.\s](?=\d{3}\b)/g, ''));
    const cur = (parts[2] || currency).toUpperCase();
    const day = parts[3] || from;
    if (!parts[0] || !Number.isFinite(cost) || cost < 0 || !/^[A-Z]{3}$/.test(cur) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) bad.push(i + 1);
    else items.push({ sku: parts[0], cost, currency: cur, from: day });
  });
  return { items, bad };
}

/**
 * Costs and profit (spec Part 21, M27): cost of goods from the unit cost of each SKU, platform fees
 * and shipping per store, ad spend from Meta, Google Ads and TikTok Ads, and operating costs, taken
 * from net revenue by versioned formulas. No AI takes part in the sums.
 */
export default function ProfitPage() {
  const me = useMe();
  const [s, setS] = useState<FinanceSettingsResponse | null>(null);
  const [p, setP] = useState<FinanceProfitResponse | null>(null);
  const [costs, setCosts] = useState<FinanceUnitCostsResponse | null>(null);
  const [expenses, setExpenses] = useState<FinanceExpenseRow[]>([]);
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [currency, setCurrency] = useState('');
  const [costQ, setCostQ] = useState('');
  const [costPage, setCostPage] = useState(1);
  const [costText, setCostText] = useState('');
  const [editing, setEditing] = useState<FinanceFormulaKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'), []);

  const tz = s?.timezone ?? 'Asia/Ho_Chi_Minh';
  const today = todayIn(tz);
  const range = rangeOf(period, today, custom.from && custom.to ? custom : { from: shift(today, -29), to: today });
  const q = `from=${range.from}&to=${range.to}`;

  const load = useCallback(() => {
    api<FinanceSettingsResponse>('/finance/settings').then(setS).catch(fail);
    api<FinanceProfitResponse>(`/finance/profit?${q}`).then(setP).catch(fail);
    api<FinanceExpenseRow[]>(`/finance/expenses?${q}`).then(setExpenses).catch(fail);
  }, [q, fail]);
  const loadCosts = useCallback(() => {
    api<FinanceUnitCostsResponse>(`/finance/costs?page=${costPage}${costQ.trim() ? `&q=${encodeURIComponent(costQ.trim())}` : ''}`)
      .then(setCosts)
      .catch(fail);
  }, [costQ, costPage, fail]);

  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [me, load]);
  useEffect(() => {
    if (me) loadCosts();
  }, [me, loadCosts]);
  useEffect(() => setCostPage(1), [costQ]);

  const cur = useMemo(() => {
    const list = p?.currencies ?? [];
    return list.find((c) => c.currency === currency) ?? list[0] ?? null;
  }, [p, currency]);
  const mainCurrency = cur?.currency ?? s?.stores[0]?.currency ?? 'VND';

  async function run<T>(fn: () => Promise<T>, msg: string): Promise<T | null> {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      const x = await fn();
      setOk(msg);
      load();
      loadCosts();
      return x;
    } catch (e) {
      fail(e);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function saveCosts(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { items, bad } = parseCostLines(costText, String(f.get('currency') || mainCurrency).toUpperCase(), String(f.get('from') || today));
    if (bad.length) return setError(`Dòng ${bad.join(', ')} chưa đúng dạng "SKU, giá vốn, loại tiền, từ ngày (YYYY-MM-DD)".`);
    if (!items.length) return setError('Nhập ít nhất một dòng.');
    if (items.length > FINANCE_COST_LIMITS.batch) return setError(`Tối đa ${FINANCE_COST_LIMITS.batch} dòng mỗi lần.`);
    const x = await run(() => api('/finance/costs', { method: 'PUT', body: JSON.stringify({ items }) }), `Đã lưu giá vốn của ${items.length} SKU.`);
    if (x !== null) setCostText('');
  }

  async function addExpense(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const x = await run(
      () =>
        api('/finance/expenses', {
          method: 'POST',
          body: JSON.stringify({
            category: f.get('category'),
            description: String(f.get('description') ?? ''),
            amount: Number(f.get('amount')),
            currency: String(f.get('currency') || mainCurrency).toUpperCase(),
            from: f.get('from'),
            to: f.get('to'),
          }),
        }),
      'Đã thêm chi phí.',
    );
    if (x) form.reset();
  }

  async function saveFormula(e: FormEvent<HTMLFormElement>, key: FinanceFormulaKey) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const x = await run(
      () =>
        api('/finance/formulas', {
          method: 'POST',
          body: JSON.stringify({ key, expression: String(f.get('expression') ?? ''), note: String(f.get('note') ?? '') || undefined }),
        }),
      `Đã lưu phiên bản mới của công thức ${FINANCE_FORMULA_LABEL[key].toLowerCase()}.`,
    );
    if (x) setEditing(null);
  }

  if (!me) return null;
  const manage = !!s?.canManage;
  const profitFormulas = (s?.formulas ?? []).filter((f) => (FINANCE_PROFIT_KEYS as readonly string[]).includes(f.key));
  const monthStart = `${today.slice(0, 8)}01`;
  const monthEnd = shift(`${shift(monthStart, 32).slice(0, 8)}01`, -1);
  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Chi phí và lợi nhuận</h1>
      <p className="mb-4 text-sm text-muted">
        Lợi nhuận lấy{' '}
        <Link href="/finance" className="text-accent underline">
          doanh thu thuần
        </Link>{' '}
        trừ giá vốn theo SKU, phí nền tảng, phí vận chuyển, chi phí quảng cáo (Meta, Google Ads, TikTok Ads) và chi phí vận
        hành, theo công thức ở cuối trang và theo ngày giờ {tz}. Các loại tiền không cộng với nhau. AI không tham gia vào
        phép tính.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}

      <PeriodPicker period={period} setPeriod={setPeriod} custom={custom} setCustom={setCustom} today={today} range={range}>
        {p && p.currencies.length > 1 && (
          <select className={`${inputCls} w-auto`} value={cur?.currency ?? ''} onChange={(e) => setCurrency(e.target.value)} aria-label="Loại tiền">
            {p.currencies.map((c) => (
              <option key={c.currency} value={c.currency}>
                {c.currency}
              </option>
            ))}
          </select>
        )}
      </PeriodPicker>

      {p && p.warnings.length > 0 && (
        <Notice kind="info">
          <ul className="list-disc space-y-0.5 pl-4">
            {p.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      {!cur ? (
        <Panel title="Lợi nhuận">
          <p className="text-sm text-muted">Chưa có doanh thu hay chi phí trong khoảng này.</p>
        </Panel>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-3">
            <Tile label="Doanh thu thuần" value={money(cur.netRevenue, cur.currency)} hint={`${num(cur.orders)} đơn`} />
            <Tile label="Lợi nhuận gộp" value={money(cur.grossProfit, cur.currency)} hint={`Giá vốn ${money(cur.cogs, cur.currency)}`} tone={cur.grossProfit < 0 ? 'bad' : undefined} />
            <Tile
              label="Lợi nhuận tạm tính"
              value={money(cur.provisionalProfit, cur.currency)}
              hint={cur.margin === null ? 'Chưa có doanh thu' : `Biên lợi nhuận ${num(cur.margin, 1)}%`}
              tone={cur.provisionalProfit < 0 ? 'bad' : undefined}
            />
            <Tile
              label="Lợi nhuận thực"
              value={money(cur.actualProfit, cur.currency)}
              hint={`${num(cur.realizedOrders)} đơn đã thanh toán, đã giao hoặc đã xác nhận`}
              tone={cur.actualProfit < 0 ? 'bad' : undefined}
            />
            <Tile label="Quảng cáo" value={money(cur.adSpend, cur.currency)} hint={cur.netRevenue ? `${num((cur.adSpend / cur.netRevenue) * 100, 1)}% doanh thu thuần` : undefined} />
            <Tile label="Chi phí vận hành" value={money(cur.operatingCost, cur.currency)} hint="Chia đều theo ngày" />
          </div>

          <Panel title="Từ doanh thu đến lợi nhuận">
            <Breakdown f={cur} />
            <p className="mt-3 text-xs text-muted">
              Lợi nhuận tạm tính gồm cả đơn chưa thanh toán, chưa giao. Lợi nhuận thực chỉ tính doanh thu, giá vốn, phí của
              đơn đã thanh toán, đã giao hoặc đã xác nhận ({money(cur.realizedNetRevenue, cur.currency)} doanh thu thuần),
              còn quảng cáo và chi phí vận hành tính đủ.
            </p>
          </Panel>

          <Panel title="Lợi nhuận theo ngày">
            <DailyProfit f={cur} />
          </Panel>
        </>
      )}

      {p && p.missingCosts.length > 0 && (
        <Panel title={`SKU đã bán chưa có giá vốn (${p.missingCosts.length})`}>
          <p className="mb-2 text-xs text-muted">Giá vốn của các sản phẩm này đang tính là 0, nên lợi nhuận cao hơn thực tế.</p>
          <ul className="mb-2 flex flex-wrap gap-2 text-sm">
            {p.missingCosts.slice(0, 30).map((m) => (
              <li key={`${m.sku}${m.currency}`} className="rounded border border-line px-2 py-0.5">
                <b>{m.sku}</b> <span className="text-xs text-muted">{num(m.units)} sản phẩm · {m.currency}</span>
              </li>
            ))}
          </ul>
          {manage && (
            <button
              className={btnGhostCls}
              onClick={() => {
                setCostText(p.missingCosts.map((m) => `${m.sku}, , ${m.currency}`).join('\n'));
                document.getElementById('unit-costs')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              Nhập giá vốn cho các SKU này
            </button>
          )}
        </Panel>
      )}

      <div id="unit-costs">
        <Panel title="Giá vốn theo SKU">
          <p className="mb-2 text-xs text-muted">
            Giá vốn của một sản phẩm, có hiệu lực từ một ngày. Đơn hàng dùng giá vốn mới nhất có hiệu lực vào ngày đặt, nên
            đổi giá vốn không làm đổi lợi nhuận của các đơn trước đó. SKU so khớp không phân biệt hoa thường và bỏ khoảng trắng.
          </p>
          {manage && (
            <form className="mb-3 space-y-2" onSubmit={(e) => void saveCosts(e)}>
              <label className="block text-xs text-muted">
                Mỗi dòng một SKU: SKU, giá vốn, loại tiền, từ ngày. Có thể dán từ bảng tính. Bỏ trống loại tiền hay ngày thì
                dùng giá trị bên dưới.
                <textarea
                  className={`${inputCls} h-28 font-mono`}
                  value={costText}
                  onChange={(e) => setCostText(e.target.value)}
                  placeholder={'AO-THUN-01, 85000\nQUAN-JEAN-02, 190000, VND, 2026-11-01'}
                />
              </label>
              <div className="flex flex-wrap items-end gap-2 text-sm">
                <label className="text-xs text-muted">
                  Loại tiền
                  <input name="currency" className={`${inputCls} w-24 uppercase`} defaultValue={mainCurrency} maxLength={3} />
                </label>
                <label className="text-xs text-muted">
                  Từ ngày
                  <input name="from" type="date" className={inputCls} defaultValue={monthStart} />
                </label>
                <button className={btnCls} disabled={busy || !costText.trim()}>
                  Lưu giá vốn
                </button>
              </div>
            </form>
          )}
          <input className={`${inputCls} mb-2 max-w-xs`} placeholder="Tìm SKU" value={costQ} onChange={(e) => setCostQ(e.target.value)} aria-label="Tìm SKU" />
          {!costs?.items.length ? (
            <p className="text-sm text-muted">{costQ ? 'Không có SKU nào khớp.' : 'Chưa nhập giá vốn nào.'}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3">SKU</th>
                    <th className="pr-3 text-right">Giá vốn</th>
                    <th className="pr-3">Từ ngày</th>
                    <th className="pr-3">Người nhập</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {costs.items.map((c) => (
                    <tr key={c.id} className="border-t border-line">
                      <td className="py-1 pr-3 font-medium">{c.sku}</td>
                      <td className="pr-3 text-right tabular-nums">{money(c.cost, c.currency)}</td>
                      <td className="pr-3">{vnDate(c.from)}</td>
                      <td className="pr-3 text-xs text-muted">
                        {c.setBy ?? '—'}, {when(c.setAt)}
                      </td>
                      <td className="text-right">
                        {manage && (
                          <button
                            className={btnGhostCls}
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`Xóa giá vốn ${c.sku} từ ${vnDate(c.from)}?`))
                                void run(() => api(`/finance/costs/${c.id}`, { method: 'DELETE' }), `Đã xóa giá vốn ${c.sku}.`);
                            }}
                          >
                            Xóa
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {costs && costs.pages > 1 && (
            <div className="mt-2 flex items-center gap-2 text-sm">
              <button className={btnGhostCls} disabled={costPage <= 1} onClick={() => setCostPage(costPage - 1)}>
                ‹ Trước
              </button>
              <span className="text-xs text-muted">
                Trang {costs.page}/{costs.pages} · {num(costs.total)} dòng
              </span>
              <button className={btnGhostCls} disabled={costPage >= costs.pages} onClick={() => setCostPage(costPage + 1)}>
                Sau ›
              </button>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Chi phí vận hành">
        <p className="mb-2 text-xs text-muted">
          Tiền thuê, lương, điện nước, phần mềm... Mỗi khoản chia đều cho các ngày nó trả cho, nên kỳ nào cũng chỉ gánh phần của
          mình. Danh sách dưới đây là các khoản có ngày nằm trong khoảng đang xem.
        </p>
        {!expenses.length ? (
          <p className="mb-2 text-sm text-muted">Không có khoản nào.</p>
        ) : (
          <ul className="mb-3 space-y-1 text-sm">
            {expenses.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
                <span className="rounded bg-bg px-1.5 text-xs">{FINANCE_EXPENSE_LABEL[x.category]}</span>
                <span className="font-medium">{x.description}</span>
                <span className="tabular-nums">{money(x.amount, x.currency)}</span>
                <span className="text-xs text-muted">
                  {vnDate(x.from)} – {vnDate(x.to)} · {x.createdBy ?? '—'}
                </span>
                {manage && (
                  <button
                    className={`${btnGhostCls} ml-auto`}
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Xóa khoản "${x.description}"?`))
                        void run(() => api(`/finance/expenses/${x.id}`, { method: 'DELETE' }), 'Đã xóa khoản chi phí.');
                    }}
                  >
                    Xóa
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {manage && (
          <form className="flex flex-wrap items-end gap-2 text-sm" onSubmit={(e) => void addExpense(e)}>
            <label className="text-xs text-muted">
              Loại
              <select name="category" className={inputCls} defaultValue="rent">
                {FINANCE_EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {FINANCE_EXPENSE_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-48 flex-1 text-xs text-muted">
              Nội dung
              <input name="description" required maxLength={300} className={inputCls} placeholder="Ví dụ: thuê kho tháng 11" />
            </label>
            <label className="text-xs text-muted">
              Số tiền
              <input name="amount" type="number" required min={0} step="any" className={`${inputCls} w-36 text-right`} />
            </label>
            <label className="text-xs text-muted">
              Loại tiền
              <input name="currency" className={`${inputCls} w-20 uppercase`} defaultValue={mainCurrency} maxLength={3} />
            </label>
            <label className="text-xs text-muted">
              Từ ngày
              <input name="from" type="date" required className={inputCls} defaultValue={monthStart} />
            </label>
            <label className="text-xs text-muted">
              Đến ngày
              <input name="to" type="date" required className={inputCls} defaultValue={monthEnd} />
            </label>
            <button className={btnCls} disabled={busy}>
              Thêm
            </button>
          </form>
        )}
      </Panel>

      <Panel title="Phí theo cửa hàng">
        {!s?.stores.length ? (
          <p className="text-sm text-muted">Chưa kết nối cửa hàng nào.</p>
        ) : (
          <ul className="text-sm">
            {s.stores
              .filter((st) => st.status !== 'removed')
              .map((st) => (
                <StoreFees
                  key={`${st.id}${st.feePercent}${st.feePerOrder}${st.shippingCostPerOrder}`}
                  st={st}
                  manage={manage}
                  busy={busy}
                  save={(x, v) => void run(() => api(`/finance/sources/${x.id}`, { method: 'PATCH', body: JSON.stringify(v) }), `Đã lưu phí của ${x.name}.`)}
                />
              ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">
          Phí nền tảng là phần trăm doanh thu thuần cộng một khoản cố định mà sàn hoặc cổng thanh toán giữ lại của mỗi đơn. Phí vận chuyển là tiền doanh nghiệp trả cho đơn
          vị giao hàng, khác với phí giao thu của khách. Đơn hủy và đơn trùng không tính phí.
        </p>
      </Panel>

      <Panel title="Cách tính lợi nhuận">
        <div className="space-y-3 text-sm">
          {profitFormulas.map((f) => (
            <div key={f.key} className="border-t border-line pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{f.label}</span>
                <code className="rounded bg-bg px-1.5 py-0.5 text-xs">{f.current.expression}</code>
                <span className="text-xs text-muted">
                  phiên bản {f.current.version}
                  {f.current.createdBy ? `, ${f.current.createdBy}` : ''}
                </span>
                {manage && editing !== f.key && (
                  <button className={`${btnGhostCls} ml-auto`} onClick={() => setEditing(f.key)}>
                    Sửa
                  </button>
                )}
              </div>
              {editing === f.key && (
                <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => void saveFormula(e, f.key)}>
                  <label className="min-w-64 flex-1 text-xs text-muted">
                    Công thức
                    <input name="expression" required maxLength={300} defaultValue={f.current.expression} className={`${inputCls} font-mono`} />
                  </label>
                  <label className="min-w-48 flex-1 text-xs text-muted">
                    Lý do thay đổi
                    <input name="note" maxLength={500} className={inputCls} />
                  </label>
                  <button className={btnCls} disabled={busy}>
                    Lưu phiên bản mới
                  </button>
                  <button type="button" className={btnGhostCls} onClick={() => setEditing(null)}>
                    Hủy
                  </button>
                </form>
              )}
              {f.history.length > 1 && (
                <details className="mt-1 text-xs text-muted">
                  <summary className="cursor-pointer">Các phiên bản trước</summary>
                  <ul className="mt-1 space-y-0.5">
                    {f.history.slice(1).map((v) => (
                      <li key={v.version}>
                        Phiên bản {v.version}: <code>{v.expression}</code>
                        {v.createdAt ? ` · ${v.createdBy ?? ''}, ${when(v.createdAt)}` : ''}
                        {v.note ? ` · ${v.note}` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ))}
          <div className="border-t border-line pt-2 text-xs text-muted">
            Công thức lợi nhuận dùng được các tổng của kỳ:{' '}
            {(FINANCE_FORMULA_VARIABLES.profit as readonly FinanceProfitVariable[]).map((v) => (
              <span key={v} className="mr-2 inline-block">
                <code>{v}</code> ({FINANCE_PROFIT_VARIABLE_LABEL[v].toLowerCase()})
              </span>
            ))}
            cùng số, dấu + − × ÷ (viết * và /) và ngoặc.
          </div>
        </div>
      </Panel>
    </Shell>
  );
}
