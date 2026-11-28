'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  FINANCE_DATA_STATUS_LABEL,
  FINANCE_FORMULA_LABEL,
  FINANCE_VARIABLE_LABEL,
  FINANCE_VARIABLES,
  ORDER_STATE_LABEL,
  type FinanceCloseResponse,
  type FinanceCurrencyFigures,
  type FinanceDataStatus,
  type FinanceDuplicate,
  type FinanceFormulaKey,
  type FinanceOrdersResponse,
  type FinanceRevenueResponse,
  type FinanceSettingsResponse,
} from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const REFRESH_MS = 120_000;
const num = (n: number, digits = 0) => n.toLocaleString('vi-VN', { maximumFractionDigits: digits });
const money = (n: number, cur: string) => `${num(n, cur === 'VND' ? 0 : 2)}${cur === 'VND' ? ' ₫' : ` ${cur}`}`;
const vnDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('vi-VN');
const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** One color per kind of data, the same on the tiles, the bar and the chart. */
const COLOR: Record<FinanceDataStatus, string> = {
  confirmed: 'var(--series-1)',
  unreconciled: 'var(--series-2)',
  estimated: 'var(--series-3)',
};
const STATUS_HELP: Record<FinanceDataStatus, string> = {
  confirmed: 'Thuộc kỳ đã được kiểm tra và xác nhận',
  unreconciled: 'Đã thanh toán hoặc đã giao, chưa đối chiếu',
  estimated: 'Chưa thanh toán, chưa giao, hoặc cửa hàng chưa gửi số tiền chi tiết',
};

const PERIODS = [
  { key: 'month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: '7', label: '7 ngày' },
  { key: '30', label: '30 ngày' },
  { key: '90', label: '90 ngày' },
  { key: 'custom', label: 'Tùy chọn' },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];

function rangeOf(p: PeriodKey, today: string, custom: { from: string; to: string }): { from: string; to: string } {
  if (p === 'custom') return custom;
  if (p === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (p === 'last_month') {
    const first = `${today.slice(0, 8)}01`;
    const end = shift(first, -1);
    return { from: `${end.slice(0, 8)}01`, to: end };
  }
  return { from: shift(today, -(Number(p) - 1)), to: today };
}

function Swatch({ s }: { s: FinanceDataStatus }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: COLOR[s] }} aria-hidden />;
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 whitespace-nowrap text-lg font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

/** Net revenue per day, stacked by kind of data, with the day's figures on hover. */
function DailyChart({ f }: { f: FinanceCurrencyFigures }) {
  const [hover, setHover] = useState<number | null>(null);
  const totals = f.daily.map((d) => d.confirmed + d.unreconciled + d.estimated);
  const max = Math.max(...totals, 0);
  const h = hover === null ? null : f.daily[hover]!;
  const order: FinanceDataStatus[] = ['confirmed', 'unreconciled', 'estimated'];
  return (
    <figure aria-label={`Doanh thu thuần theo ngày (${f.currency})`}>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-muted">
        {order.map((s) => (
          <span key={s} className="flex items-center gap-1">
            <Swatch s={s} /> {FINANCE_DATA_STATUS_LABEL[s]}
          </span>
        ))}
        <span className="ml-auto min-h-4 text-ink">
          {h &&
            `${vnDate(h.day)}: ${money(h.confirmed + h.unreconciled + h.estimated, f.currency)} (` +
              order.map((s) => `${FINANCE_DATA_STATUS_LABEL[s]} ${money(h[s], f.currency)}`).join(' · ') +
              ')'}
        </span>
      </div>
      <div className="flex h-36 items-end gap-0.5 border-b border-line" onMouseLeave={() => setHover(null)}>
        {f.daily.map((d, i) => {
          const shown = order.filter((s) => d[s] > 0);
          return (
            <div
              key={d.day}
              className="flex h-full flex-1 flex-col-reverse"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              tabIndex={0}
              aria-label={`${d.day}: ${money(totals[i]!, f.currency)}`}
            >
              {max > 0 &&
                shown.map((s, j) => (
                  <div
                    key={s}
                    className={`w-full ${j === shown.length - 1 ? 'rounded-t' : ''}`}
                    style={{ height: `${Math.max((d[s] / max) * 100, 2)}%`, background: COLOR[s], borderTop: '2px solid var(--panel)' }}
                  />
                ))}
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted">
        <span>{f.daily[0] && vnDate(f.daily[0].day)}</span>
        <span>Cao nhất {money(max, f.currency)} một ngày</span>
        <span>{f.daily.at(-1) && vnDate(f.daily.at(-1)!.day)}</span>
      </div>
    </figure>
  );
}

/**
 * Revenue (spec Part 21, M27): gross, net and provisional revenue, refunds and cancellations from
 * the Shopify and POSCake orders, worked out by versioned formulas. Each figure says how sure it
 * is: estimated, not yet reconciled, or confirmed.
 */
export default function FinancePage() {
  const me = useMe();
  const [s, setS] = useState<FinanceSettingsResponse | null>(null);
  const [r, setR] = useState<FinanceRevenueResponse | null>(null);
  const [orders, setOrders] = useState<FinanceOrdersResponse | null>(null);
  const [period, setPeriod] = useState<PeriodKey>('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [currency, setCurrency] = useState('');
  const [filter, setFilter] = useState<FinanceDataStatus | 'cancelled' | 'duplicate' | ''>('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<FinanceFormulaKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'), []);

  const tz = s?.timezone ?? 'Asia/Ho_Chi_Minh';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const range = rangeOf(period, today, custom.from && custom.to ? custom : { from: shift(today, -29), to: today });
  const q = `from=${range.from}&to=${range.to}`;

  const load = useCallback(() => {
    api<FinanceSettingsResponse>('/finance/settings').then(setS).catch(fail);
    api<FinanceRevenueResponse>(`/finance/revenue?${q}`).then(setR).catch(fail);
  }, [q, fail]);

  const cur = useMemo(() => {
    const list = r?.currencies ?? [];
    return list.find((c) => c.currency === currency) ?? list[0] ?? null;
  }, [r, currency]);

  const loadOrders = useCallback(() => {
    const extra = `${filter ? `&status=${filter}` : ''}${cur ? `&currency=${cur.currency}` : ''}&page=${page}`;
    api<FinanceOrdersResponse>(`/finance/orders?${q}${extra}`).then(setOrders).catch(fail);
  }, [q, filter, cur, page, fail]);

  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [me, load]);
  useEffect(() => {
    if (me) loadOrders();
  }, [me, loadOrders]);
  useEffect(() => setPage(1), [q, filter, currency]);

  async function run<T>(fn: () => Promise<T>, msg: string): Promise<T | null> {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      const x = await fn();
      setOk(msg);
      load();
      loadOrders();
      return x;
    } catch (e) {
      fail(e);
      return null;
    } finally {
      setBusy(false);
    }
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

  async function confirmPeriod(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const from = String(f.get('from'));
    const to = String(f.get('to'));
    if (!window.confirm(`Xác nhận doanh thu từ ${vnDate(from)} đến ${vnDate(to)} đã được kiểm tra?`)) return;
    await run(
      () => api('/finance/closes', { method: 'POST', body: JSON.stringify({ from, to, note: String(f.get('note') ?? '') || undefined }) }),
      'Đã xác nhận kỳ. MARIS giữ lại tổng doanh thu lúc này và báo nếu số liệu thay đổi sau đó.',
    );
  }

  async function reopen(c: FinanceCloseResponse) {
    const reason = window.prompt(`Vì sao mở lại kỳ ${vnDate(c.from)} – ${vnDate(c.to)}?`);
    if (!reason) return;
    await run(
      () => api(`/finance/closes/${c.id}/reopen`, { method: 'POST', body: JSON.stringify({ reason }) }),
      'Đã mở lại kỳ.',
    );
  }

  async function decide(d: FinanceDuplicate, duplicate: boolean) {
    await run(
      () => api('/finance/duplicates', { method: 'POST', body: JSON.stringify({ orderId: d.orderId, otherId: d.otherId, duplicate }) }),
      duplicate ? `Đơn ${d.number} được tính là bản sao của ${d.otherNumber}.` : `Đơn ${d.number} và ${d.otherNumber} được tính là hai đơn.`,
    );
  }

  if (!me) return null;
  const manage = !!s?.canManage;
  const activeCloses = (s?.closes ?? []).filter((c) => !c.reopenedAt);
  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Doanh thu</h1>
      <p className="mb-4 text-sm text-muted">
        Doanh thu tính từ đơn hàng của các cửa hàng{' '}
        <Link href="/shopify" className="text-accent underline">
          Shopify
        </Link>{' '}
        và{' '}
        <Link href="/poscake" className="text-accent underline">
          POSCake
        </Link>{' '}
        theo công thức ở cuối trang, theo ngày giờ {tz}. Đơn có ở hai cửa hàng chỉ tính một lần; các loại tiền không cộng
        với nhau. AI không tham gia vào phép tính.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Khoảng thời gian">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              role="tab"
              aria-selected={period === p.key}
              className={period === p.key ? btnCls : `${btnGhostCls} px-3 py-2 text-sm`}
              onClick={() => {
                if (p.key === 'custom' && !custom.from) setCustom(rangeOf('30', today, custom));
                setPeriod(p.key);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <span className="flex items-center gap-1">
            <input type="date" className={`${inputCls} w-auto`} value={custom.from} max={custom.to || today} onChange={(e) => setCustom({ ...custom, from: e.target.value })} aria-label="Từ ngày" />
            –
            <input type="date" className={`${inputCls} w-auto`} value={custom.to} min={custom.from} max={today} onChange={(e) => setCustom({ ...custom, to: e.target.value })} aria-label="Đến ngày" />
          </span>
        )}
        {r && r.currencies.length > 1 && (
          <select className={`${inputCls} w-auto`} value={cur?.currency ?? ''} onChange={(e) => setCurrency(e.target.value)} aria-label="Loại tiền">
            {r.currencies.map((c) => (
              <option key={c.currency} value={c.currency}>
                {c.currency}
              </option>
            ))}
          </select>
        )}
        <span className="text-xs text-muted">
          {vnDate(range.from)} – {vnDate(range.to)}
        </span>
      </div>

      {r && r.warnings.length > 0 && (
        <Notice kind="info">
          <ul className="list-disc space-y-0.5 pl-4">
            {r.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}
      {r && r.excludedStores.length > 0 && (
        <p className="mb-3 text-xs text-muted">Không tính vào doanh thu: {r.excludedStores.join(', ')}.</p>
      )}

      {!cur ? (
        <Panel title="Doanh thu">
          <p className="text-sm text-muted">
            Chưa có đơn hàng trong khoảng này. Kết nối cửa hàng ở{' '}
            <Link href="/shopify" className="text-accent underline">
              Shopify
            </Link>{' '}
            hoặc{' '}
            <Link href="/poscake" className="text-accent underline">
              POSCake
            </Link>
            , MARIS sẽ đọc đơn hàng mỗi 15 phút.
          </p>
        </Panel>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-3">
            <Tile label="Doanh thu gộp" value={money(cur.gross, cur.currency)} hint={`${num(cur.orders)} đơn`} />
            <Tile label="Doanh thu thuần" value={money(cur.net, cur.currency)} hint={`Giảm giá ${money(cur.discount, cur.currency)}`} />
            <Tile label="Doanh thu tạm tính" value={money(cur.provisional, cur.currency)} hint="Đơn chưa thanh toán, chưa giao" />
            <Tile label="Hoàn tiền" value={money(cur.refunded, cur.currency)} hint={`${num(cur.returnedOrders)} đơn hoàn trả`} />
            <Tile label="Đơn hủy" value={num(cur.cancelled.orders)} hint={`Giá trị ${money(cur.cancelled.value, cur.currency)}`} />
            <Tile label="Phí giao thu của khách" value={money(cur.shipping, cur.currency)} hint={cur.tax ? `Thuế ${money(cur.tax, cur.currency)}` : undefined} />
          </div>

          <Panel title="Mức chắc chắn của doanh thu thuần">
            <div className="mb-2 flex h-3 w-full overflow-hidden rounded-full bg-line" role="img" aria-label="Tỷ lệ theo mức dữ liệu">
              {(['confirmed', 'unreconciled', 'estimated'] as const).map((st) =>
                cur.net > 0 && cur.byStatus[st].net > 0 ? (
                  <div key={st} style={{ width: `${(cur.byStatus[st].net / cur.net) * 100}%`, background: COLOR[st] }} />
                ) : null,
              )}
            </div>
            <div className="grid gap-2 text-sm md:grid-cols-3">
              {(['confirmed', 'unreconciled', 'estimated'] as const).map((st) => (
                <div key={st}>
                  <div className="flex items-center gap-1.5 font-medium">
                    <Swatch s={st} /> {FINANCE_DATA_STATUS_LABEL[st]}: {money(cur.byStatus[st].net, cur.currency)}
                  </div>
                  <div className="text-xs text-muted">
                    {num(cur.byStatus[st].orders)} đơn. {STATUS_HELP[st]}.
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Doanh thu thuần theo ngày">
            <DailyChart f={cur} />
          </Panel>

          <Panel title="Theo cửa hàng">
            <div className="overflow-x-auto">
              <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3">Cửa hàng</th>
                    <th className="pr-3 text-right">Đơn</th>
                    <th className="pr-3 text-right">Doanh thu gộp</th>
                    <th className="pr-3 text-right">Doanh thu thuần</th>
                    <th className="text-right">Đơn trùng (không tính)</th>
                  </tr>
                </thead>
                <tbody>
                  {cur.stores.map((st) => (
                    <tr key={st.storeId} className="border-t border-line">
                      <td className="py-1 pr-3">
                        {st.name} <span className="text-xs text-muted">{st.platform === 'shopify' ? 'Shopify' : 'POSCake'}</span>
                      </td>
                      <td className="pr-3 text-right tabular-nums">{num(st.orders)}</td>
                      <td className="pr-3 text-right tabular-nums">{money(st.gross, cur.currency)}</td>
                      <td className="pr-3 text-right font-medium tabular-nums">{money(st.net, cur.currency)}</td>
                      <td className="text-right tabular-nums">{st.duplicates || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}

      {r && r.duplicates.length > 0 && (
        <Panel title={`Đơn có ở hai cửa hàng (${r.duplicates.length})`}>
          <p className="mb-2 text-xs text-muted">
            Cùng khách, cùng số tiền, đặt cách nhau không quá 24 giờ ở hai cửa hàng: MARIS chỉ tính đơn ở cửa hàng kết nối trước.
          </p>
          <ul className="space-y-1 text-sm">
            {r.duplicates.map((d) => (
              <li key={`${d.orderId}${d.otherId}`} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
                <span>
                  <b>{d.number}</b> ({d.storeName}) {d.bothCounted ? 'và' : 'trùng với'} <b>{d.otherNumber}</b> ({d.otherStoreName}) ·{' '}
                  {d.customerName ?? 'Không tên'} · {money(d.total, d.currency)} · {when(d.placedAt)}
                </span>
                <span className="text-xs text-muted">{d.bothCounted ? 'Tính cả hai đơn' : 'Tính một lần'}</span>
                {manage && (
                  <button className={`${btnGhostCls} ml-auto`} disabled={busy} onClick={() => void decide(d, d.bothCounted)}>
                    {d.bothCounted ? 'Là một đơn' : 'Là hai đơn khác nhau'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Đơn hàng">
        <div className="mb-2 flex flex-wrap gap-1 text-sm">
          {(
            [
              ['', 'Tất cả'],
              ['estimated', 'Ước tính'],
              ['unreconciled', 'Chưa đối soát'],
              ['confirmed', 'Đã xác nhận'],
              ['cancelled', 'Đã hủy'],
              ['duplicate', 'Trùng'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} aria-pressed={filter === k} className={filter === k ? btnCls : btnGhostCls} onClick={() => setFilter(k)}>
              {label}
            </button>
          ))}
        </div>
        {!orders?.items.length ? (
          <p className="text-sm text-muted">Không có đơn nào.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 pr-3">Đơn</th>
                  <th className="pr-3">Ngày</th>
                  <th className="pr-3">Cửa hàng</th>
                  <th className="pr-3">Khách</th>
                  <th className="pr-3">Trạng thái</th>
                  <th className="pr-3 text-right">Gộp</th>
                  <th className="pr-3 text-right">Thuần</th>
                  <th>Mức dữ liệu</th>
                </tr>
              </thead>
              <tbody>
                {orders.items.map((o) => (
                  <tr key={o.id} className="border-t border-line">
                    <td className="py-1 pr-3 font-medium">{o.number}</td>
                    <td className="pr-3">{vnDate(o.day)}</td>
                    <td className="pr-3">{o.storeName}</td>
                    <td className="pr-3">{o.customerName ?? '—'}</td>
                    <td className="pr-3" title={o.rawStatus}>
                      {ORDER_STATE_LABEL[o.state]}
                    </td>
                    <td className="pr-3 text-right tabular-nums">{money(o.gross, o.currency)}</td>
                    <td className="pr-3 text-right tabular-nums">{money(o.net, o.currency)}</td>
                    <td className="text-xs">
                      {o.duplicateOf ? (
                        <span className="text-muted">Trùng {o.duplicateOf}, không tính</span>
                      ) : o.dataStatus ? (
                        <span className="flex items-center gap-1">
                          <Swatch s={o.dataStatus} /> {FINANCE_DATA_STATUS_LABEL[o.dataStatus]}
                          {!o.amountsKnown && <span className="text-muted">(ước tính số tiền)</span>}
                        </span>
                      ) : (
                        <span className="text-muted">Không tính</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {orders && orders.pages > 1 && (
          <div className="mt-2 flex items-center gap-2 text-sm">
            <button className={btnGhostCls} disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ‹ Trước
            </button>
            <span className="text-xs text-muted">
              Trang {orders.page}/{orders.pages} · {num(orders.total)} đơn
            </span>
            <button className={btnGhostCls} disabled={page >= orders.pages} onClick={() => setPage(page + 1)}>
              Sau ›
            </button>
          </div>
        )}
      </Panel>

      <Panel title="Kỳ đã xác nhận">
        <p className="mb-2 text-xs text-muted">
          Sau khi đối chiếu với sao kê ngân hàng hoặc đối soát của đơn vị vận chuyển, xác nhận kỳ để doanh thu chuyển sang
          “Đã xác nhận”. MARIS giữ lại tổng lúc xác nhận và báo khi số liệu của kỳ thay đổi.
        </p>
        {!(s?.closes ?? []).length && <p className="mb-2 text-sm text-muted">Chưa có kỳ nào.</p>}
        <ul className="mb-3 space-y-1 text-sm">
          {(s?.closes ?? []).map((c) => (
            <li key={c.id} className={`flex flex-wrap items-center gap-2 border-t border-line py-1 ${c.reopenedAt ? 'opacity-60' : ''}`}>
              <span className="font-medium">
                {vnDate(c.from)} – {vnDate(c.to)}
              </span>
              <span>{c.totals.map((t) => `${num(t.orders)} đơn, thuần ${money(t.net, t.currency)}`).join(' · ') || 'Không có đơn'}</span>
              <span className="text-xs text-muted">
                {c.confirmedBy}, {when(c.confirmedAt)}
                {c.note ? ` · ${c.note}` : ''}
                {c.reopenedAt ? ` · Mở lại bởi ${c.reopenedBy}: ${c.reopenReason}` : ''}
              </span>
              {c.changed && <span className="text-xs text-danger">Số liệu đã thay đổi</span>}
              {manage && !c.reopenedAt && (
                <button className={`${btnGhostCls} ml-auto`} disabled={busy} onClick={() => void reopen(c)}>
                  Mở lại
                </button>
              )}
            </li>
          ))}
        </ul>
        {manage && (
          <form className="flex flex-wrap items-end gap-2 text-sm" onSubmit={(e) => void confirmPeriod(e)}>
            <label className="text-xs text-muted">
              Từ ngày
              <input name="from" type="date" required className={inputCls} defaultValue={range.from} max={shift(today, -1)} />
            </label>
            <label className="text-xs text-muted">
              Đến ngày
              <input name="to" type="date" required className={inputCls} defaultValue={range.to < today ? range.to : shift(today, -1)} max={shift(today, -1)} />
            </label>
            <label className="min-w-48 flex-1 text-xs text-muted">
              Ghi chú
              <input name="note" maxLength={500} className={inputCls} placeholder="Ví dụ: đã đối chiếu sao kê tháng 11" />
            </label>
            <button className={btnCls} disabled={busy}>
              Xác nhận kỳ
            </button>
          </form>
        )}
        {activeCloses.length > 0 && <p className="mt-2 text-xs text-muted">{activeCloses.length} kỳ đang có hiệu lực.</p>}
      </Panel>

      <Panel title="Cách tính">
        <div className="space-y-3 text-sm">
          {(s?.formulas ?? []).map((f) => (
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
            Công thức dùng được các số của từng đơn:{' '}
            {FINANCE_VARIABLES.map((v) => (
              <span key={v} className="mr-2 inline-block">
                <code>{v}</code> ({FINANCE_VARIABLE_LABEL[v].toLowerCase()})
              </span>
            ))}
            cùng số, dấu + − × ÷ (viết * và /) và ngoặc. Đơn hủy và đơn trùng không tính.
          </div>
        </div>
      </Panel>

      <Panel title="Nguồn doanh thu">
        {!s?.stores.length ? (
          <p className="text-sm text-muted">Chưa kết nối cửa hàng nào.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {s.stores.map((st) => (
              <li key={st.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
                <span className="font-medium">{st.name}</span>
                <span className="text-xs text-muted">
                  {st.platform === 'shopify' ? 'Shopify' : 'POSCake'} · {st.currency}
                  {st.status === 'removed' ? ' · đã ngắt kết nối' : ''}
                </span>
                <span className={`text-xs ${st.counted ? '' : 'text-muted'}`}>{st.counted ? 'Tính vào doanh thu' : 'Không tính'}</span>
                {manage && (
                  <button
                    className={`${btnGhostCls} ml-auto`}
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api(`/finance/sources/${st.id}`, { method: 'PATCH', body: JSON.stringify({ counted: !st.counted }) }),
                        st.counted ? `Không tính đơn của ${st.name} nữa.` : `Đã tính lại đơn của ${st.name}.`,
                      )
                    }
                  >
                    {st.counted ? 'Không tính' : 'Tính lại'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">
          Bỏ một cửa hàng ra khi nó chỉ chép đơn của cửa hàng khác (ví dụ POSCake nhận đơn từ Shopify), để doanh thu không
          bị tính hai lần.
        </p>
      </Panel>
    </Shell>
  );
}
