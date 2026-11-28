'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { DashboardResponse, DashboardTile } from '@maris/contracts';
import { money, num, when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const REFRESH_MS = 60_000;
const TONE = { good: 'var(--series-3)', warn: 'var(--series-2)', bad: 'var(--danger)' } as const;

function valueOf(t: DashboardTile): string {
  if (t.value === null) return 'Chưa kết nối';
  if (t.unit === 'money') return money(t.value, t.currency ?? 'VND');
  if (t.unit === 'usd') return `${num(t.value, 2)} USD`;
  if (t.unit === 'percent') return `${num(t.value, 1)}%`;
  return num(t.value);
}

function Tile({ t }: { t: DashboardTile }) {
  return (
    <Link href={t.href} className="block rounded-lg border border-line bg-panel p-3 hover:border-accent">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        {t.tone && <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[t.tone] }} aria-hidden />}
        {t.label}
      </div>
      <div
        className={`mt-1 whitespace-nowrap tabular-nums ${t.value === null ? 'text-sm font-medium text-muted' : 'text-lg font-semibold'} ${t.value !== null && t.value < 0 ? 'text-danger' : ''}`}
      >
        {valueOf(t)}
      </div>
      {t.hint && <div className="mt-0.5 text-xs text-muted">{t.hint}</div>}
    </Link>
  );
}

/**
 * Main dashboard (spec Part 34): this month's revenue, profit and ad spend, orders, content,
 * waiting customers, AI, approvals, API use, AI cost, servers, GPU workers, alerts and channels,
 * all read from the tenant's own data. A figure without a source says so; never sample numbers.
 */
export default function Home() {
  const me = useMe();
  const [d, setD] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<DashboardResponse>('/dashboard')
      .then((x) => {
        setD(x);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Không đọc được bảng điều khiển'));
  }, []);
  useEffect(() => {
    if (!me) return;
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [me, load]);

  if (!me) return <div className="p-8 text-sm text-muted">Đang tải…</div>;
  const [y, m] = (d?.month ?? '').split('-');
  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Xin chào, {me.displayName}</h1>
      <p className="mb-4 text-sm text-muted">
        Bảng điều khiển chính{d ? `, tháng ${Number(m)}/${y} theo giờ ${d.timezone}` : ''}. Mọi ô đọc từ dữ liệu thật của doanh
        nghiệp; ô chưa có nguồn hiển thị “Chưa kết nối”, không bao giờ điền số mẫu. Bấm vào ô để xem chi tiết.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {!d && !error && <p className="text-sm text-muted">Đang đọc số liệu…</p>}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
            {d.tiles.map((t) => (
              <Tile key={t.key} t={t} />
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">
            Cập nhật {when(d.checkedAt)}, tự làm mới mỗi phút.
            {d.hidden > 0 ? ` ${d.hidden} ô khác cần quyền mà vai trò của bạn chưa có.` : ''}
          </p>
        </>
      )}
      {!me.mfaEnabled && (
        <p className="mt-6 rounded-md border border-accent p-3 text-sm">
          Bạn chưa bật xác thực 2 lớp (MFA). Nên bật trước khi kết nối tài khoản kinh doanh.
        </p>
      )}
    </Shell>
  );
}
