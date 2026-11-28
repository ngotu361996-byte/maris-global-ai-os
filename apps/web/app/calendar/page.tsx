'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CALENDAR_PLATFORM_LABEL,
  CALENDAR_PLATFORMS,
  type CalendarEntry,
  type CalendarPlatform,
  type CalendarResponse,
} from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnGhostCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const REFRESH_MS = 60_000;
const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Đã lên lịch',
  publishing: 'Đang đăng',
  uploading: 'Đang tải lên',
  processing: 'Đang xử lý',
  published: 'Đã đăng',
  in_inbox: 'Trong hộp nháp TikTok',
  failed: 'Lỗi',
};

const DOT: Record<CalendarPlatform, string> = {
  facebook: 'bg-blue-600',
  instagram: 'bg-pink-600',
  youtube: 'bg-red-600',
  tiktok: 'bg-ink',
};

/** Where each platform's posts are managed. */
const CENTER: Record<CalendarPlatform, string> = {
  facebook: '/meta/posts',
  instagram: '/meta/posts',
  youtube: '/youtube',
  tiktok: '/tiktok',
};

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const time = (at: string, tz: string) =>
  new Date(at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: tz });

/**
 * The shared publishing calendar (M16): scheduled and published posts of Facebook, Instagram,
 * YouTube and TikTok, by day in the market's time zone. Posts are changed in each platform's
 * center; this page only shows them together.
 */
export default function CalendarPage() {
  const me = useMe();
  const [month, setMonth] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [r, setR] = useState<CalendarResponse | null>(null);
  const [off, setOff] = useState<Set<CalendarPlatform>>(new Set());
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Whole weeks, Monday first, covering the month.
  const grid = useMemo(() => {
    const first = new Date(month);
    first.setDate(1 - ((first.getDay() + 6) % 7));
    const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
    last.setDate(last.getDate() + ((7 - last.getDay()) % 7));
    const out: Date[] = [];
    for (const d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) out.push(new Date(d));
    return out;
  }, [month]);
  const from = iso(grid[0]!);
  const to = iso(grid.at(-1)!);

  const load = useCallback(() => {
    api<CalendarResponse>(`/calendar?from=${from}&to=${to}`)
      .then((x) => {
        setR(x);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, [from, to]);

  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [me, load]);

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEntry[]>();
    for (const e of r?.entries ?? []) {
      if (off.has(e.platform)) continue;
      m.set(e.day, [...(m.get(e.day) ?? []), e]);
    }
    return m;
  }, [r, off]);

  if (!me) return null;
  const tz = r?.timezone ?? 'Asia/Ho_Chi_Minh';
  // Today in the market's time zone, not the browser's.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  const shown = picked ? (byDay.get(picked) ?? []) : [];
  const counts = (r?.entries ?? []).filter((e) => e.day.slice(0, 7) === iso(month).slice(0, 7));
  const failed = counts.filter((e) => e.status === 'failed').length;
  return (
    <Shell me={me}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Lịch xuất bản</h1>
        <div className="flex items-center gap-1 text-sm">
          <button className={btnGhostCls} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Tháng trước">
            ‹
          </button>
          <span className="min-w-32 text-center font-medium">
            Tháng {month.getMonth() + 1}/{month.getFullYear()}
          </span>
          <button className={btnGhostCls} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Tháng sau">
            ›
          </button>
          <button
            className={btnGhostCls}
            onClick={() => {
              const n = new Date();
              setMonth(new Date(n.getFullYear(), n.getMonth(), 1));
            }}
          >
            Hôm nay
          </button>
        </div>
      </div>
      <p className="mb-4 text-sm text-muted">
        Bài Facebook, Instagram, video YouTube và TikTok đã lên lịch hoặc đã đăng, theo ngày giờ {tz}. Sửa hoặc hủy bài ở
        trung tâm của từng nền tảng. Tháng này: {counts.length} bài{failed ? `, ${failed} bài lỗi` : ''}.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {r && r.hidden.length > 0 && (
        <Notice kind="info">
          Bạn không có quyền xem {r.hidden.map((p) => CALENDAR_PLATFORM_LABEL[p]).join(', ')} nên lịch không hiện các nền
          tảng này.
        </Notice>
      )}

      <div className="mb-3 flex flex-wrap gap-2 text-sm" role="group" aria-label="Nền tảng">
        {CALENDAR_PLATFORMS.filter((p) => !r?.hidden.includes(p)).map((p) => {
          const on = !off.has(p);
          return (
            <button
              key={p}
              aria-pressed={on}
              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 ${on ? 'border-line' : 'border-line opacity-50'}`}
              onClick={() => {
                const n = new Set(off);
                if (on) n.add(p);
                else n.delete(p);
                setOff(n);
              }}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${DOT[p]}`} aria-hidden /> {CALENDAR_PLATFORM_LABEL[p]}
            </button>
          );
        })}
      </div>

      <div className="mb-6 overflow-x-auto">
        <div className="grid min-w-[36rem] grid-cols-[repeat(7,minmax(0,1fr))] gap-px rounded-lg border border-line bg-line">
          {WEEKDAYS.map((w) => (
            <div key={w} className="bg-panel px-2 py-1 text-center text-xs font-medium text-muted">
              {w}
            </div>
          ))}
          {grid.map((d) => {
            const key = iso(d);
            const list = byDay.get(key) ?? [];
            const inMonth = d.getMonth() === month.getMonth();
            return (
              <button
                key={key}
                onClick={() => setPicked(key === picked ? null : key)}
                className={`min-h-24 min-w-0 bg-panel p-1 text-left align-top ${inMonth ? '' : 'opacity-50'} ${key === picked ? 'ring-2 ring-accent ring-inset' : ''}`}
                aria-label={`${d.toLocaleDateString('vi-VN')}: ${list.length} bài`}
              >
                <div className={`mb-1 text-xs ${key === today ? 'font-bold text-accent' : 'text-muted'}`}>{d.getDate()}</div>
                <ul className="space-y-0.5">
                  {list.slice(0, 4).map((e) => (
                    <li key={e.id} className={`flex items-center gap-1 truncate text-[11px] ${e.status === 'failed' ? 'text-danger' : ''}`}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[e.platform]}`} aria-hidden />
                      <span className="text-muted">{time(e.at, tz)}</span>
                      <span className="truncate">{e.title}</span>
                    </li>
                  ))}
                  {list.length > 4 && <li className="text-[11px] text-muted">+{list.length - 4} bài nữa</li>}
                </ul>
              </button>
            );
          })}
        </div>
      </div>

      {picked && (
        <Panel title={`Ngày ${new Date(`${picked}T00:00:00`).toLocaleDateString('vi-VN')} (${shown.length} bài)`}>
          {!shown.length && <p className="text-sm text-muted">Không có bài nào.</p>}
          <ul className="space-y-2 text-sm">
            {shown.map((e) => (
              <li key={e.id} className="rounded-md border border-line p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-full ${DOT[e.platform]}`} aria-hidden />
                  <span className="font-medium">{e.title}</span>
                  <span className="text-xs text-muted">
                    {time(e.at, tz)} · {CALENDAR_PLATFORM_LABEL[e.platform]} · {e.target} · {e.format}
                  </span>
                  <span className={`ml-auto text-xs ${e.status === 'failed' ? 'text-danger' : 'text-muted'}`}>
                    {STATUS_LABEL[e.status] ?? e.status}
                  </span>
                </div>
                {e.error && <p className="mt-1 text-xs text-danger">{e.error}</p>}
                <div className="mt-1 flex gap-3 text-xs">
                  {e.link && (
                    <a href={e.link} target="_blank" rel="noreferrer" className="text-accent underline">
                      Xem bài
                    </a>
                  )}
                  <Link href={CENTER[e.platform]} className="text-accent underline">
                    Mở trung tâm {CALENDAR_PLATFORM_LABEL[e.platform]}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </Shell>
  );
}
