'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  FINANCE_EXPORT_KINDS,
  FINANCE_EXPORT_LABEL,
  type FinanceExportKind,
  type FinanceReconcileCurrency,
  type FinanceReconcileResponse,
  type FinanceStatementColumn,
  type FinanceStatementResponse,
} from '@maris/contracts';
import { money, num, PeriodPicker, rangeOf, shift, Tile, todayIn, vnDate, type PeriodKey } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api, apiDownload } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const AD_LABEL = { meta: 'Meta', google_ads: 'Google Ads', tiktok_ads: 'TikTok Ads' } as const;

type Line = { key: keyof FinanceStatementColumn; label: string; kind?: 'count' | 'cost' | 'result' | 'percent' };
const LINES: Line[] = [
  { key: 'orders', label: 'Số đơn', kind: 'count' },
  { key: 'grossRevenue', label: 'Doanh thu gộp' },
  { key: 'netRevenue', label: 'Doanh thu thuần', kind: 'result' },
  { key: 'cogs', label: 'Giá vốn hàng bán', kind: 'cost' },
  { key: 'grossProfit', label: 'Lợi nhuận gộp', kind: 'result' },
  { key: 'platformFees', label: 'Phí nền tảng', kind: 'cost' },
  { key: 'shippingCost', label: 'Phí vận chuyển', kind: 'cost' },
  { key: 'adSpend', label: 'Chi phí quảng cáo', kind: 'cost' },
  { key: 'operatingCost', label: 'Chi phí vận hành', kind: 'cost' },
  { key: 'provisionalProfit', label: 'Lợi nhuận tạm tính', kind: 'result' },
  { key: 'actualProfit', label: 'Lợi nhuận thực', kind: 'result' },
  { key: 'margin', label: 'Biên lợi nhuận', kind: 'percent' },
];

function cell(c: FinanceStatementColumn, l: Line, cur: string): string {
  const v = c[l.key] as number | null;
  if (v === null) return '—';
  if (l.kind === 'count') return num(v);
  if (l.kind === 'percent') return `${num(v, 1)}%`;
  // The currency is in the table heading, so cells keep only the number.
  return num(v, cur === 'VND' ? 0 : 2);
}

/** Change against the period before, in percent, or a word when it cannot be one. */
function change(now: number | null, before: number | null, kind?: Line['kind']): { text: string; tone?: 'good' | 'bad' } {
  if (now === null || before === null) return { text: '—' };
  if (kind === 'percent') {
    const d = Math.round((now - before) * 10) / 10;
    return { text: `${d > 0 ? '+' : ''}${num(d, 1)} điểm`, tone: d === 0 ? undefined : d > 0 ? 'good' : 'bad' };
  }
  if (before === 0) return { text: now === 0 ? '0%' : 'Mới' };
  const p = Math.round(((now - before) / Math.abs(before)) * 1000) / 10;
  const better = kind === 'cost' ? p < 0 : p > 0;
  return { text: `${p > 0 ? '+' : ''}${num(p, 1)}%`, tone: p === 0 ? undefined : better ? 'good' : 'bad' };
}

/** Real net revenue next to what the platforms claim, one pair of bars per day. */
function DailyClaims({ c }: { c: FinanceReconcileCurrency }) {
  const days = c.daily;
  const max = Math.max(...days.map((d) => Math.max(d.netRevenue, d.value)), 0);
  if (max <= 0) return <p className="text-sm text-muted">Chưa có doanh thu hoặc giá trị chuyển đổi trong kỳ.</p>;
  const W = 720;
  const H = 140;
  const step = W / days.length;
  const bw = Math.max(1, Math.min(10, step / 2 - 1));
  const y = (v: number) => (Math.max(v, 0) / max) * (H - 4);
  const ticks = days.length <= 10 ? days : days.filter((_, i) => i % Math.ceil(days.length / 6) === 0);
  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-3 text-xs text-muted">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--series-1)' }} aria-hidden />
          Doanh thu thuần thật
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm" style={{ background: 'var(--series-2)' }} aria-hidden />
          Giá trị các nền tảng báo
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 18}`} className="w-full" role="img" aria-label="Doanh thu thật và giá trị nền tảng báo theo ngày">
        <line x1={0} x2={W} y1={H} y2={H} stroke="var(--line)" />
        {days.map((d, i) => {
          const x = i * step + step / 2;
          return (
            <g key={d.day}>
              <title>{`${vnDate(d.day)}: thật ${money(d.netRevenue, c.currency)}, nền tảng báo ${money(d.value, c.currency)}, chi tiêu ${money(d.spend, c.currency)}`}</title>
              <rect x={x - bw - 0.5} y={H - y(d.netRevenue)} width={bw} height={y(d.netRevenue)} rx={1} fill="var(--series-1)" />
              <rect x={x + 0.5} y={H - y(d.value)} width={bw} height={y(d.value)} rx={1} fill="var(--series-2)" />
            </g>
          );
        })}
        {ticks.map((d) => {
          const i = days.indexOf(d);
          return (
            <text key={d.day} x={i * step + step / 2} y={H + 13} textAnchor="middle" fontSize={10} fill="var(--muted)">
              {vnDate(d.day).slice(0, 5)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Financial reports (spec Part 21, M27): the income statement by month against the period before,
 * the check of what the ad platforms say they sold against what the stores really sold, and CSV
 * files of every report. The same formulas as revenue and profit; no AI takes part in the sums.
 */
export default function ReportsPage() {
  const me = useMe();
  const [s, setS] = useState<FinanceStatementResponse | null>(null);
  const [r, setR] = useState<FinanceReconcileResponse | null>(null);
  const [period, setPeriod] = useState<PeriodKey>('90');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [currency, setCurrency] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<FinanceExportKind | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const tz = s?.timezone ?? 'Asia/Ho_Chi_Minh';
  const today = todayIn(tz);
  const range = rangeOf(period, today, custom.from && custom.to ? custom : { from: shift(today, -29), to: today });
  const query = `from=${range.from}&to=${range.to}`;
  const load = useCallback(() => {
    Promise.all([api<FinanceStatementResponse>(`/finance/statement?${query}`), api<FinanceReconcileResponse>(`/finance/reconciliation?${query}`)])
      .then(([a, b]) => {
        setS(a);
        setR(b);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, [query]);
  useEffect(() => {
    if (me) load();
  }, [me, load]);

  const all = useMemo(() => [...new Set([...(s?.currencies ?? []).map((c) => c.currency), ...(r?.currencies ?? []).map((c) => c.currency)])], [s, r]);
  const code = all.includes(currency) ? currency : (all[0] ?? '');
  const st = s?.currencies.find((c) => c.currency === code) ?? null;
  const rc = r?.currencies.find((c) => c.currency === code) ?? null;

  const download = async (kind: FinanceExportKind) => {
    setBusy(kind);
    setSaved(null);
    try {
      setSaved(await apiDownload(`/finance/export?kind=${kind}&${query}`));
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Không tải được tệp');
    } finally {
      setBusy(null);
    }
  };

  if (!me) return null;
  const cols = st ? [...(st.months.length > 1 ? st.months : []), st.total] : [];
  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Báo cáo tài chính</h1>
      <p className="mb-4 text-sm text-muted">
        Kết quả kinh doanh theo tháng so với kỳ trước, đối chiếu doanh thu thật với số các nền tảng quảng cáo báo, và tải mọi
        báo cáo về dạng CSV (mở được bằng Excel). Số liệu tính bằng cùng công thức như trang{' '}
        <Link href="/finance/profit" className="text-accent underline">
          Chi phí và lợi nhuận
        </Link>
        . AI không tham gia vào phép tính.
      </p>
      {error && <Notice kind="error">{error}</Notice>}

      <PeriodPicker period={period} setPeriod={setPeriod} custom={custom} setCustom={setCustom} today={today} range={range}>
        {all.length > 1 && (
          <select className={inputCls} style={{ width: 'auto' }} value={code} onChange={(e) => setCurrency(e.target.value)} aria-label="Loại tiền">
            {all.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
      </PeriodPicker>

      {s && s.warnings.length > 0 && (
        <Notice kind="info">
          <ul className="list-disc space-y-0.5 pl-4">
            {s.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      <Panel title="Báo cáo kết quả kinh doanh">
        {!st ? (
          <p className="text-sm text-muted">{s ? 'Chưa có số liệu trong khoảng này.' : 'Đang đọc số liệu…'}</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                <thead className="text-right text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3 text-left">Khoản mục ({code})</th>
                    {cols.map((c) => (
                      <th key={c.label} className="pr-3" title={`${vnDate(c.from)} – ${vnDate(c.to)}`}>
                        {c.label === 'Cả kỳ' ? 'Cả kỳ' : `Tháng ${c.label}`}
                      </th>
                    ))}
                    <th className="pr-3" title={st.previous ? `${vnDate(st.previous.from)} – ${vnDate(st.previous.to)}` : undefined}>
                      Kỳ trước
                    </th>
                    <th>Thay đổi</th>
                  </tr>
                </thead>
                <tbody>
                  {LINES.map((l) => {
                    const ch = change(st.total[l.key] as number | null, st.previous ? (st.previous[l.key] as number | null) : null, l.kind);
                    const strong = l.kind === 'result';
                    return (
                      <tr key={l.key} className={`border-t border-line ${strong ? 'font-medium' : ''}`}>
                        <td className={`py-1 pr-3 ${l.kind === 'cost' ? 'pl-3 text-muted' : ''}`}>{l.label}</td>
                        {cols.map((c) => {
                          const v = c[l.key] as number | null;
                          return (
                            <td key={c.label} className={`pr-3 text-right tabular-nums ${strong && v !== null && v < 0 ? 'text-danger' : ''} ${c.label === 'Cả kỳ' ? 'font-semibold' : ''}`}>
                              {cell(c, l, code)}
                            </td>
                          );
                        })}
                        <td className="pr-3 text-right tabular-nums text-muted">{st.previous ? cell(st.previous, l, code) : '—'}</td>
                        <td className={`text-right tabular-nums ${ch.tone === 'bad' ? 'text-danger' : ''}`} style={ch.tone === 'good' ? { color: 'var(--series-3)' } : undefined}>
                          {ch.text}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted">
              Kỳ trước là {st.previous ? `${vnDate(st.previous.from)} – ${vnDate(st.previous.to)}` : 'cùng số ngày ngay trước kỳ này'}.
              {s!.confirmedShare[code] !== undefined && ` Đã xác nhận ${num(s!.confirmedShare[code]!, 1)}% doanh thu thuần của kỳ.`} Lợi nhuận tạm
              tính gồm mọi đơn; lợi nhuận thực chỉ gồm đơn đã thanh toán, đã giao hoặc đã xác nhận. Cả hai đã trừ giá vốn, phí, quảng cáo
              và chi phí vận hành.
            </p>
          </>
        )}
      </Panel>

      <Panel title="Đối chiếu với nền tảng quảng cáo">
        {!rc ? (
          <p className="text-sm text-muted">{r ? 'Chưa có số liệu trong khoảng này.' : 'Đang đọc số liệu…'}</p>
        ) : (
          <>
            <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Tile label="Doanh thu thuần thật" value={money(rc.netRevenue, code)} hint={`${num(rc.orders)} đơn của mọi kênh`} />
              <Tile
                label="Các nền tảng báo"
                value={money(rc.value, code)}
                hint={rc.claimShare === null ? `${num(rc.conversions)} chuyển đổi` : `${num(rc.claimShare, 1)}% doanh thu thật · ${num(rc.conversions)} chuyển đổi`}
                tone={rc.claimShare !== null && rc.claimShare > 100 ? 'bad' : undefined}
              />
              <Tile label="Chi tiêu quảng cáo" value={money(rc.spend, code)} />
              <Tile
                label="ROAS thật"
                value={rc.realRoas === null ? '—' : `${num(rc.realRoas, 2)} lần`}
                hint="Doanh thu thuần thật chia chi tiêu"
              />
            </div>
            {r!.findings.length > 0 && (
              <Notice kind="info">
                <ul className="list-disc space-y-0.5 pl-4">
                  {r!.findings.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </Notice>
            )}
            {rc.platforms.length > 0 && (
              <div className="mb-3 overflow-x-auto">
                <table className="w-full text-sm [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="py-1 pr-3">Nền tảng</th>
                      <th className="pr-3 text-right">Chi tiêu</th>
                      <th className="pr-3 text-right">Chuyển đổi</th>
                      <th className="pr-3 text-right">Giá trị báo</th>
                      <th className="pr-3 text-right">ROAS báo</th>
                      <th className="text-right" title="Giá trị nền tảng báo chia doanh thu thuần thật">% doanh thu thật</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rc.platforms.map((p) => (
                      <tr key={p.platform} className="border-t border-line">
                        <td className="py-1 pr-3">{AD_LABEL[p.platform]}</td>
                        <td className="pr-3 text-right tabular-nums">{money(p.spend, code)}</td>
                        <td className="pr-3 text-right tabular-nums">{num(p.conversions, 2)}</td>
                        <td className="pr-3 text-right tabular-nums">{p.hasValue ? money(p.value, code) : 'Không gửi giá trị'}</td>
                        <td className="pr-3 text-right tabular-nums">{p.reportedRoas === null ? '—' : `${num(p.reportedRoas, 2)} lần`}</td>
                        <td className={`text-right tabular-nums ${p.claimShare !== null && p.claimShare > 100 ? 'text-danger' : ''}`}>
                          {p.claimShare === null ? '—' : `${num(p.claimShare, 1)}%`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <DailyClaims c={rc} />
            <p className="mt-2 text-xs text-muted">
              Nền tảng quảng cáo tự ghi nhận chuyển đổi theo cách riêng (cửa sổ nhấp, xem; một đơn có thể được nhiều nền tảng cùng tính),
              nên giá trị nền tảng báo không phải doanh thu. Doanh thu thật là đơn của cửa hàng sau khi bỏ đơn trùng, đơn hủy. Meta tính ở cấp
              chiến dịch; TikTok Ads chỉ gửi số chuyển đổi.
            </p>
          </>
        )}
      </Panel>

      <Panel title="Tải về CSV">
        <p className="mb-2 text-sm text-muted">
          Mỗi tệp là số liệu của {vnDate(range.from)} – {vnDate(range.to)}, mã hóa UTF-8 để Excel đọc đúng tiếng Việt. Mỗi lần tải được ghi vào nhật ký kiểm toán.
        </p>
        <div className="flex flex-wrap gap-2">
          {FINANCE_EXPORT_KINDS.map((k) => (
            <button key={k} className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy !== null} onClick={() => void download(k)}>
              {busy === k ? 'Đang tạo…' : FINANCE_EXPORT_LABEL[k]}
            </button>
          ))}
        </div>
        {saved && <p className="mt-2 text-xs text-muted">Đã tải {saved}.</p>}
      </Panel>
    </Shell>
  );
}
