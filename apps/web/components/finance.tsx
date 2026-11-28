'use client';

import { btnCls, btnGhostCls, inputCls } from '@/components/ui';

/** Shared by the revenue and profit pages. */
export const num = (n: number, digits = 0) => n.toLocaleString('vi-VN', { maximumFractionDigits: digits });
export const money = (n: number, cur: string) => `${num(n, cur === 'VND' ? 0 : 2)}${cur === 'VND' ? ' ₫' : ` ${cur}`}`;
export const vnDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('vi-VN');
export const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
export const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());

export const PERIODS = [
  { key: 'month', label: 'Tháng này' },
  { key: 'last_month', label: 'Tháng trước' },
  { key: '7', label: '7 ngày' },
  { key: '30', label: '30 ngày' },
  { key: '90', label: '90 ngày' },
  { key: 'custom', label: 'Tùy chọn' },
] as const;
export type PeriodKey = (typeof PERIODS)[number]['key'];
export type DayRange = { from: string; to: string };

export function rangeOf(p: PeriodKey, today: string, custom: DayRange): DayRange {
  if (p === 'custom') return custom;
  if (p === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  if (p === 'last_month') {
    const first = `${today.slice(0, 8)}01`;
    const end = shift(first, -1);
    return { from: `${end.slice(0, 8)}01`, to: end };
  }
  return { from: shift(today, -(Number(p) - 1)), to: today };
}

export function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'bad' }) {
  return (
    <div className="rounded-lg border border-line bg-panel p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`mt-1 whitespace-nowrap text-lg font-semibold tabular-nums ${tone === 'bad' ? 'text-danger' : ''}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted">{hint}</div>}
    </div>
  );
}

/** Period tabs, the custom range inputs and the range shown in words. */
export function PeriodPicker({
  period,
  setPeriod,
  custom,
  setCustom,
  today,
  range,
  children,
}: {
  period: PeriodKey;
  setPeriod: (p: PeriodKey) => void;
  custom: DayRange;
  setCustom: (r: DayRange) => void;
  today: string;
  range: DayRange;
  children?: React.ReactNode;
}) {
  return (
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
      {children}
      <span className="text-xs text-muted">
        {vnDate(range.from)} – {vnDate(range.to)}
      </span>
    </div>
  );
}
