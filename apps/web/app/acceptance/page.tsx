'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ACCEPTANCE_STATUS_LABEL,
  DEMO_READINESS_KEYS,
  DEMO_READINESS_LABEL,
  type AcceptanceCenter,
  type AcceptanceResponse,
  type AcceptanceStatus,
} from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api, session } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const STATUS_CLS: Record<AcceptanceStatus, string> = {
  pass: 'border-green-600 text-green-500',
  fail: 'border-danger text-danger',
  skip: 'border-line text-muted',
};

/** Acceptance Center (Phase 13): try each of the 40 centers and record whether it is accepted. */
export default function AcceptancePage() {
  const me = useMe();
  const [data, setData] = useState<AcceptanceResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'open' | 'fail' | 'inactive'>('all');

  const load = useCallback(() => {
    api<AcceptanceResponse>('/demo/acceptance')
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);

  if (!me) return <div className="p-8 text-sm text-muted">Đang tải…</div>;
  const role = me.memberships.find((m) => m.tenantId === session.tenant())?.role;
  const canDecide = role === 'owner' || role === 'administrator';

  async function decide(c: AcceptanceCenter, status: AcceptanceStatus, note: string) {
    setError(null);
    try {
      setData(await api<AcceptanceResponse>(`/demo/acceptance/${c.code}`, { method: 'PUT', body: JSON.stringify({ status, note }) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không ghi được');
    }
  }

  const shown = (data?.centers ?? []).filter((c) =>
    filter === 'open' ? !c.verdict : filter === 'fail' ? c.verdict?.status === 'fail' : filter === 'inactive' ? c.missing.length > 0 : true,
  );
  const s = data?.summary;
  const done = s ? s.pass + s.fail + s.skip : 0;

  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Nghiệm thu bản DEMO</h1>
      <p className="mb-6 text-sm text-muted">
        Mở từng trung tâm, thử theo gợi ý, rồi ghi kết quả. Trung tâm “chưa kích hoạt” cần kết nối tài khoản hoặc máy trước khi thử thật.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {data && !data.isDemo && (
        <Notice kind="info">Doanh nghiệp “{data.tenantName}” không phải bản DEMO. Kết quả nghiệm thu vẫn được ghi cho doanh nghiệp này.</Notice>
      )}

      {s && (
        <Panel title={`Tiến độ: ${done}/${s.total} trung tâm`}>
          <div className="mb-3 h-2 w-full overflow-hidden rounded bg-bg">
            <div className="h-full bg-accent" style={{ width: `${(done / s.total) * 100}%` }} />
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <span className="text-green-500">Đạt: {s.pass}</span>
            <span className="text-danger">Chưa đạt: {s.fail}</span>
            <span className="text-muted">Bỏ qua: {s.skip}</span>
            <span>Chưa thử: {s.open}</span>
            <span className="text-muted">Chưa kích hoạt: {s.notActivated}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            {DEMO_READINESS_KEYS.map((k) => (
              <Link
                key={k}
                href={DEMO_READINESS_LABEL[k].href}
                title={data.readiness[k] ? 'Đã sẵn sàng' : DEMO_READINESS_LABEL[k].how}
                className={`rounded-full border px-2 py-0.5 ${data.readiness[k] ? 'border-green-600 text-green-500' : 'border-line text-muted'}`}
              >
                {data.readiness[k] ? '✓' : '○'} {DEMO_READINESS_LABEL[k].name}
              </Link>
            ))}
          </div>
        </Panel>
      )}

      <div className="mb-3 flex gap-2 text-sm">
        {(
          [
            ['all', 'Tất cả'],
            ['open', 'Chưa thử'],
            ['fail', 'Chưa đạt'],
            ['inactive', 'Chưa kích hoạt'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} onClick={() => setFilter(k)} className={`${btnGhostCls} ${filter === k ? 'border-accent text-accent' : ''}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {shown.map((c) => (
          <CenterRow key={c.code} c={c} canDecide={canDecide} onDecide={decide} />
        ))}
        {data && shown.length === 0 && <div className="text-sm text-muted">Không có trung tâm nào trong mục này.</div>}
      </div>
    </Shell>
  );
}

function CenterRow({
  c,
  canDecide,
  onDecide,
}: {
  c: AcceptanceCenter;
  canDecide: boolean;
  onDecide: (c: AcceptanceCenter, status: AcceptanceStatus, note: string) => Promise<void>;
}) {
  const [note, setNote] = useState(c.verdict?.note ?? '');
  useEffect(() => setNote(c.verdict?.note ?? ''), [c.verdict?.note]);
  const inactive = c.missing.length > 0;
  return (
    <div className="rounded-md border border-line bg-panel p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted">{c.code}</span>
        <Link href={c.href} className="font-medium text-accent underline">
          {c.name}
        </Link>
        {inactive && (
          <span className="rounded-full border border-line px-2 py-0.5 text-[11px] text-muted" title="Cần kết nối trước khi thử thật">
            chưa kích hoạt
          </span>
        )}
        {c.verdict && (
          <span className={`ml-auto rounded-full border px-2 py-0.5 text-xs ${STATUS_CLS[c.verdict.status]}`}>
            {ACCEPTANCE_STATUS_LABEL[c.verdict.status]}
          </span>
        )}
      </div>
      <div className="mt-1 text-muted">{c.tryIt}</div>
      {inactive && (
        <div className="mt-1 text-xs text-muted">
          Cần:{' '}
          {c.missing.map((k, i) => (
            <span key={k}>
              {i > 0 && ', '}
              <Link href={DEMO_READINESS_LABEL[k].href} className="underline">
                {DEMO_READINESS_LABEL[k].how}
              </Link>
            </span>
          ))}
        </div>
      )}
      {c.verdict && (
        <div className="mt-1 text-xs text-muted">
          {c.verdict.decidedByName || 'Người dùng'} ghi lúc {new Date(c.verdict.decidedAt).toLocaleString('vi-VN')}
          {c.verdict.note && ` · ${c.verdict.note}`}
        </div>
      )}
      {canDecide && (
        <div className="mt-2 flex flex-wrap gap-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            placeholder="Ghi chú (bắt buộc khi chưa đạt)"
            className={`${inputCls} min-w-60 flex-1`}
          />
          <button className={`${btnGhostCls} border-green-600 text-green-500`} onClick={() => void onDecide(c, 'pass', note)}>
            Đạt
          </button>
          <button
            className={`${btnGhostCls} border-danger text-danger`}
            disabled={!note.trim()}
            title={note.trim() ? '' : 'Ghi lý do trước'}
            onClick={() => void onDecide(c, 'fail', note)}
          >
            Chưa đạt
          </button>
          <button className={btnGhostCls} onClick={() => void onDecide(c, 'skip', note)}>
            Bỏ qua
          </button>
        </div>
      )}
    </div>
  );
}
