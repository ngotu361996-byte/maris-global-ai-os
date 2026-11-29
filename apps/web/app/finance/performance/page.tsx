'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { FinancePerformanceResponse, FinancePerformanceRow } from '@maris/contracts';
import { money, num, PeriodPicker, rangeOf, shift, Tile, todayIn, type PeriodKey } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const TABS = [
  { key: 'products', label: 'Sản phẩm', first: 'Sản phẩm' },
  { key: 'channels', label: 'Kênh bán hàng', first: 'Kênh' },
  { key: 'markets', label: 'Thị trường', first: 'Tỉnh, quốc gia' },
  { key: 'staff', label: 'Nhân viên', first: 'Nhân viên' },
] as const;
type TabKey = (typeof TABS)[number]['key'];
const SORTS = [
  ['netRevenue', 'Doanh thu'],
  ['contribution', 'Lợi nhuận sau phí'],
  ['margin', 'Biên'],
  ['orders', 'Số đơn'],
] as const;
type SortKey = (typeof SORTS)[number][0];
const AD_LABEL = { meta: 'Meta', google_ads: 'Google Ads', tiktok_ads: 'TikTok Ads' } as const;

/** Net revenue share as a bar in the row, on one scale for the table. */
function Share({ r, max }: { r: FinancePerformanceRow; max: number }) {
  return (
    <div className="mt-0.5 flex items-center justify-end gap-1.5">
      <div className="h-1.5 w-16 rounded bg-bg" aria-hidden>
        <div className="h-1.5 rounded" style={{ width: `${max > 0 ? (Math.max(r.netRevenue, 0) / max) * 100 : 0}%`, background: 'var(--series-1)' }} />
      </div>
      <span className="text-xs tabular-nums text-muted">{num(r.share, 1)}%</span>
    </div>
  );
}

/**
 * Performance (spec Part 21, M27): products, sales channels, markets and staff, from the same
 * counted orders, duplicates and costs as revenue and profit. No AI takes part in the sums.
 */
export default function PerformancePage() {
  const me = useMe();
  const [p, setP] = useState<FinancePerformanceResponse | null>(null);
  const [period, setPeriod] = useState<PeriodKey>('30');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [currency, setCurrency] = useState('');
  const [tab, setTab] = useState<TabKey>('products');
  const [sort, setSort] = useState<SortKey>('netRevenue');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);

  const tz = p?.timezone ?? 'Asia/Ho_Chi_Minh';
  const today = todayIn(tz);
  const range = rangeOf(period, today, custom.from && custom.to ? custom : { from: shift(today, -29), to: today });
  const query = `from=${range.from}&to=${range.to}`;
  const load = useCallback(() => {
    api<FinancePerformanceResponse>(`/finance/performance?${query}`)
      .then((x) => {
        setP(x);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, [query]);
  useEffect(() => {
    if (me) load();
  }, [me, load]);

  const cur = useMemo(() => {
    const list = p?.currencies ?? [];
    return list.find((c) => c.currency === currency) ?? list[0] ?? null;
  }, [p, currency]);
  const rows = useMemo(() => {
    if (!cur) return [];
    const needle = q.trim().toLowerCase();
    const list = (cur[tab] as (FinancePerformanceRow & { basis?: string })[]).filter(
      (r) => !needle || r.label.toLowerCase().includes(needle) || (r.sub ?? '').toLowerCase().includes(needle),
    );
    return [...list].sort((a, b) => (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity));
  }, [cur, tab, sort, q]);

  if (!me) return null;
  const t = cur?.totals;
  const def = TABS.find((x) => x.key === tab)!;
  const max = Math.max(...rows.map((r) => r.netRevenue), 0);
  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Hiệu suất kinh doanh</h1>
      <p className="mb-4 text-sm text-muted">
        Doanh thu, giá vốn và lợi nhuận sau phí theo sản phẩm, kênh bán hàng, thị trường và nhân viên, tính từ cùng các đơn
        và chi phí như trang{' '}
        <Link href="/finance" className="text-accent underline">
          Doanh thu
        </Link>{' '}
        và{' '}
        <Link href="/finance/profit" className="text-accent underline">
          Chi phí và lợi nhuận
        </Link>
        . Tiền của một đơn chia cho từng sản phẩm theo giá trị dòng hàng. AI không tham gia vào phép tính.
      </p>
      {error && <Notice kind="error">{error}</Notice>}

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

      {p && p.notes.length > 0 && (
        <Notice kind="info">
          <ul className="list-disc space-y-0.5 pl-4">
            {p.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </Notice>
      )}

      {!cur || !t ? (
        <Panel title="Hiệu suất">
          <p className="text-sm text-muted">{p ? 'Chưa có đơn hàng trong khoảng này.' : 'Đang đọc số liệu…'}</p>
        </Panel>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Tile label="Doanh thu thuần" value={money(t.netRevenue, cur.currency)} hint={`${num(t.orders)} đơn · ${num(t.units)} sản phẩm`} />
            <Tile label="Lợi nhuận gộp" value={money(t.grossProfit, cur.currency)} hint={`Giá vốn ${money(t.cogs, cur.currency)}`} tone={t.grossProfit < 0 ? 'bad' : undefined} />
            <Tile
              label="Lợi nhuận sau phí"
              value={money(t.contribution, cur.currency)}
              hint={t.margin === null ? 'Trước quảng cáo và chi phí vận hành' : `Biên ${num(t.margin, 1)}%, trước quảng cáo và chi phí vận hành`}
              tone={t.contribution < 0 ? 'bad' : undefined}
            />
            <Tile label="Giá trị đơn trung bình" value={t.aov === null ? '—' : money(t.aov, cur.currency)} hint={`${num(t.cancelled)} đơn hủy · ${num(t.refundedOrders)} đơn hoàn tiền`} />
          </div>

          <Panel title="Theo từng nhóm">
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <div className="flex flex-wrap gap-1" role="tablist" aria-label="Nhóm">
                {TABS.map((x) => (
                  <button key={x.key} role="tab" aria-selected={tab === x.key} className={tab === x.key ? btnCls : `${btnGhostCls} px-3 py-2 text-sm`} onClick={() => setTab(x.key)}>
                    {x.label} ({cur[x.key].length})
                  </button>
                ))}
              </div>
              <select className={inputCls} style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sắp xếp theo">
                {SORTS.map(([k, label]) => (
                  <option key={k} value={k}>
                    Xếp theo {label.toLowerCase()}
                  </option>
                ))}
              </select>
              <input className={inputCls} style={{ width: '12rem' }} placeholder="Tìm" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm trong bảng" />
            </div>
            {!rows.length ? (
              <p className="text-sm text-muted">Không có dòng nào.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-1 pr-3">{def.first}</th>
                      <th className="pr-3 text-right">Đơn</th>
                      {tab === 'products' && <th className="pr-3 text-right">Đã bán</th>}
                      <th className="pr-3 text-right">Doanh thu thuần</th>
                      <th className="pr-3 text-right">Giá vốn</th>
                      <th className="pr-3 text-right">Phí</th>
                      <th className="pr-3 text-right">Lợi nhuận sau phí</th>
                      <th className="pr-3 text-right">Biên</th>
                      {tab !== 'products' && <th className="pr-3 text-right">TB mỗi đơn</th>}
                      {tab !== 'products' && <th className="text-right">Hủy</th>}
                      {tab === 'products' && <th className="text-right">Đơn hoàn tiền</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key} className="border-t border-line align-top">
                        <td className="max-w-56 py-1 pr-3">
                          <div className="truncate font-medium" title={r.label}>
                            {r.label}
                          </div>
                          {r.sub && (
                            <div className="truncate text-xs text-muted" title={r.sub}>
                              {r.sub}
                            </div>
                          )}
                          {r.unitsWithoutCost > 0 && <div className="text-xs text-danger">{num(r.unitsWithoutCost)} sản phẩm chưa có giá vốn</div>}
                        </td>
                        <td className="pr-3 text-right tabular-nums">{num(r.orders)}</td>
                        {tab === 'products' && <td className="pr-3 text-right tabular-nums">{num(r.units)}</td>}
                        <td className="pr-3 text-right">
                          <div className="font-medium tabular-nums">{money(r.netRevenue, cur.currency)}</div>
                          <Share r={r} max={max} />
                        </td>
                        <td className="pr-3 text-right tabular-nums">{money(r.cogs, cur.currency)}</td>
                        <td className="pr-3 text-right tabular-nums">{money(r.fees, cur.currency)}</td>
                        <td className={`pr-3 text-right tabular-nums ${r.contribution < 0 ? 'text-danger' : ''}`}>{money(r.contribution, cur.currency)}</td>
                        <td className={`pr-3 text-right tabular-nums ${r.margin !== null && r.margin < 0 ? 'text-danger' : ''}`}>{r.margin === null ? '—' : `${num(r.margin, 1)}%`}</td>
                        {tab !== 'products' && <td className="pr-3 text-right tabular-nums">{r.aov === null ? '—' : money(r.aov, cur.currency)}</td>}
                        {tab !== 'products' && <td className="text-right tabular-nums">{r.cancelled || '—'}</td>}
                        {tab === 'products' && <td className="text-right tabular-nums">{r.refundedOrders || '—'}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-xs text-muted">
              {tab === 'products' &&
                `Phí gồm phí nền tảng và phí vận chuyển của đơn, chia theo giá trị dòng hàng. Tối đa ${p!.productLimit} sản phẩm doanh thu cao nhất.`}
              {tab === 'channels' && 'Kênh là nguồn bán hàng do cửa hàng ghi trên đơn (Shopify: cửa hàng trực tuyến, POS, đơn tạo tay...; POSCake: nguồn đơn).'}
              {tab === 'markets' && 'Thị trường theo địa chỉ giao hàng (đơn mua tại quầy dùng địa chỉ thanh toán).'}
              {tab === 'staff' &&
                'Nhân viên là người phụ trách khách trên CRM; nếu khách chưa có người phụ trách thì dùng người bán do cửa hàng ghi (POSCake).'}
            </p>
          </Panel>

          {cur.ads.length > 0 && (
            <Panel title="Quảng cáo so với doanh thu">
              <table className="w-full max-w-xl text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3">Nền tảng</th>
                    <th className="pr-3 text-right">Chi tiêu</th>
                    <th className="text-right">Doanh thu thuần / chi tiêu</th>
                  </tr>
                </thead>
                <tbody>
                  {cur.ads.map((a) => (
                    <tr key={a.platform} className="border-t border-line">
                      <td className="py-1 pr-3">{AD_LABEL[a.platform]}</td>
                      <td className="pr-3 text-right tabular-nums">{money(a.spend, cur.currency)}</td>
                      <td className="text-right tabular-nums">{a.roas === null ? '—' : `${num(a.roas, 2)} lần`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Panel>
          )}
        </>
      )}
    </Shell>
  );
}
