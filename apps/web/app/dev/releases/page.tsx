'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type { DevRelease, DevSigningKey } from '@maris/contracts';
import { LevelBadge } from '@/components/DevUpgrades';
import { when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

function ReleaseRow({ r, onChanged }: { r: DevRelease; onChanged: () => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <li className="grid gap-2 py-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-base font-semibold">{r.version}</span>
        <LevelBadge level={r.level} />
        <span
          className="rounded px-1.5 py-0.5 text-xs font-medium"
          style={{ color: r.verified ? 'var(--series-3)' : 'var(--danger)', border: `1px solid ${r.verified ? 'var(--series-3)' : 'var(--danger)'}` }}
        >
          {r.verified ? 'Chữ ký hợp lệ' : 'Chữ ký KHÔNG khớp'}
        </span>
        {r.status === 'rolled_back' && <span className="text-xs text-muted">Đã hoàn tác</span>}
        <span className="text-xs text-muted">
          {r.repoName} · {r.branch} · commit <code>{r.commit.slice(0, 8)}</code> · {r.createdByName} · {when(r.createdAt)} · {r.pushed ? 'đã đẩy lên kho từ xa' : 'chỉ trong MARIS'}
        </span>
      </div>
      <p>{r.upgradeTitle}</p>
      {r.status === 'rolled_back' && (
        <p className="text-xs text-muted">
          Hoàn tác bởi {r.rolledBackByName} {r.rolledBackAt ? `lúc ${when(r.rolledBackAt)}` : ''} bằng commit <code>{r.rollbackCommit?.slice(0, 8)}</code> (thẻ{' '}
          <code>{r.version}-rollback</code>).
        </p>
      )}
      <details className="rounded border border-line">
        <summary className="cursor-pointer px-2 py-1 text-xs">Ghi chú phát hành và bản kê đã ký</summary>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap border-t border-line bg-bg p-2 text-xs">{r.notes}</pre>
        <pre className="max-h-60 overflow-auto border-t border-line bg-bg p-2 text-xs">{JSON.stringify(r.manifest, null, 2)}</pre>
        <p className="break-all border-t border-line p-2 text-xs text-muted">
          Chữ ký Ed25519 (khóa {r.keyFingerprint}): {r.signature}
        </p>
      </details>
      {r.status === 'released' && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-xs">
            Lý do hoàn tác
            <input className={inputCls} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button
            className={`${btnGhostCls} px-3 py-2 text-sm`}
            disabled={busy}
            onClick={() => {
              if (!window.confirm(`Hoàn tác ${r.version}? MARIS thêm một commit đảo ngược vào nhánh ${r.branch}.`)) return;
              setBusy(true);
              api(`/dev/releases/${r.id}/rollback`, { method: 'POST', body: JSON.stringify({ note }) })
                .then(() => {
                  setError(null);
                  onChanged();
                })
                .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? 'Đang hoàn tác…' : 'Hoàn tác'}
          </button>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </li>
  );
}

/**
 * Release Manager (spec Part 28, 30): every version released into a base branch, its signature
 * checked against the tenant's release key, and the rollback of a release.
 */
export default function ReleaseManagerPage() {
  const me = useMe();
  const [list, setList] = useState<DevRelease[] | null>(null);
  const [key, setKey] = useState<DevSigningKey | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<DevRelease[]>('/dev/releases')
      .then(setList)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
    api<DevSigningKey | null>('/dev/signing-key')
      // An empty answer (no key yet) arrives as {}.
      .then((k) => setKey(k?.fingerprint ? k : null))
      .catch(() => setKey(null));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  if (!me) return null;
  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/dev" className="text-muted underline">
          AI Development Studio
        </Link>
      </p>
      <h1 className="mb-1 text-xl font-semibold">Release Manager</h1>
      <p className="mb-4 text-sm text-muted">
        Mỗi lần phát hành là một commit gộp vào nhánh chính, gắn thẻ phiên bản và ký bằng khóa riêng của doanh nghiệp. Hoàn tác thêm một commit đảo ngược, không xóa lịch sử.{' '}
        <Link href="/dev/approvals" className="text-accent underline">
          Approval Center
        </Link>
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      <Panel title="Khóa ký phát hành">
        {key === undefined ? (
          <p className="text-sm text-muted">Đang đọc…</p>
        ) : key ? (
          <p className="text-sm [overflow-wrap:anywhere]">
            Ed25519, dấu vân tay <code>{key.fingerprint}</code>, tạo {when(key.createdAt)}. Khóa riêng được mã hóa trong kho bí mật và không bao giờ rời máy chủ.
          </p>
        ) : (
          <p className="text-sm text-muted">Chưa có. MARIS tạo khóa ở lần phát hành đầu tiên.</p>
        )}
      </Panel>
      <Panel title="Các phiên bản">
        {!list ? (
          <p className="text-sm text-muted">Đang tải…</p>
        ) : !list.length ? (
          <p className="text-sm text-muted">Chưa phát hành bản nào.</p>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((r) => (
              <ReleaseRow key={r.id} r={r} onChanged={load} />
            ))}
          </ul>
        )}
      </Panel>
    </Shell>
  );
}
