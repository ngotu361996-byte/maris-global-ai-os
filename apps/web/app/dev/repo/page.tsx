'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DEV_REPO_STATUS_LABEL, type DevRepoDetail, type DevWorkspace } from '@maris/contracts';
import { when } from '@/components/finance';
import { DevTestProfileForm } from '@/components/DevTestProfileForm';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

/** One repository: its branches and workspaces; start a workspace, read the remote again, remove. */
export default function RepoPage() {
  const me = useMe();
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [r, setR] = useState<DevRepoDetail | null>(null);
  const [title, setTitle] = useState('');
  const [base, setBase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => setId(new URLSearchParams(window.location.search).get('id')), []);
  const load = useCallback(() => {
    if (!id) return;
    api<DevRepoDetail>(`/dev/repos/${id}`)
      .then((x) => {
        setR(x);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, [id]);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  useEffect(() => {
    if (r?.status !== 'cloning') return;
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [r, load]);

  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    try {
      await fn();
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định');
    } finally {
      setBusy(null);
    }
  };

  if (!me) return null;
  const open = r?.workspaces.filter((w) => w.status === 'open') ?? [];
  const closed = r?.workspaces.filter((w) => w.status !== 'open') ?? [];
  const row = (w: DevWorkspace) => (
    <li key={w.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
      {w.status === 'open' ? (
        <Link href={`/dev/workspace?id=${w.id}`} className="font-medium text-accent underline">
          {w.title}
        </Link>
      ) : (
        <span className="font-medium text-muted line-through">{w.title}</span>
      )}
      <code className="text-xs">{w.branch}</code>
      <span className="text-xs text-muted">
        từ {w.baseBranch} · {w.createdBy} · {when(w.createdAt)}
      </span>
      {w.pushedAt && <span className="text-xs" style={{ color: 'var(--series-3)' }}>Đã đẩy lên {when(w.pushedAt)}</span>}
    </li>
  );
  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/dev" className="text-muted underline">
          AI Development Studio
        </Link>
      </p>
      <h1 className="mb-1 text-xl font-semibold">{r?.name ?? 'Kho mã nguồn'}</h1>
      {r && (
        <p className="mb-4 text-sm text-muted">
          {DEV_REPO_STATUS_LABEL[r.status]} · {r.remoteUrl ?? 'Kho tạo trong MARIS'} · nhánh chính {r.defaultBranch}
          {r.secretName ? ` · token ${r.secretName}` : ''}
          {r.fetchedAt ? ` · đọc lại ${when(r.fetchedAt)}` : ''}
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {r?.error && <Notice kind="error">{r.error}</Notice>}

      {r?.status === 'ready' && (
        <Panel title="Bắt đầu một việc">
          <form
            className="flex flex-wrap items-end gap-2 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void act('create', async () => {
                const w = await api<DevWorkspace>(`/dev/repos/${r.id}/workspaces`, {
                  method: 'POST',
                  body: JSON.stringify({ title, ...(base ? { base } : {}) }),
                });
                router.push(`/dev/workspace?id=${w.id}`);
              });
            }}
          >
            <label className="grid min-w-64 flex-1 gap-1">
              Việc cần làm
              <input className={inputCls} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Sửa lỗi hiển thị giá trên trang chủ" />
            </label>
            <label className="grid gap-1">
              Từ nhánh
              <select className={inputCls} style={{ width: 'auto' }} value={base || r.defaultBranch} onChange={(e) => setBase(e.target.value)}>
                {r.branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
            <button className={btnCls} disabled={busy !== null}>
              {busy === 'create' ? 'Đang tạo…' : 'Tạo nhánh làm việc'}
            </button>
          </form>
        </Panel>
      )}

      <Panel title={`Nhánh làm việc đang mở (${open.length})`}>
        {open.length ? <ul className="divide-y divide-line">{open.map(row)}</ul> : <p className="text-sm text-muted">Chưa có nhánh nào đang mở.</p>}
        {closed.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-muted">Đã bỏ ({closed.length})</summary>
            <ul className="divide-y divide-line">{closed.map(row)}</ul>
          </details>
        )}
      </Panel>

      {r?.status === 'ready' && (
        <Panel title="Kiểm thử">
          <DevTestProfileForm repoId={r.id} />
        </Panel>
      )}

      {r && (
        <Panel title="Kho">
          <div className="flex flex-wrap gap-2">
            {r.remoteUrl && r.status === 'ready' && (
              <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy !== null} onClick={() => void act('fetch', async () => (await api(`/dev/repos/${r.id}/fetch`, { method: 'POST' }), load()))}>
                {busy === 'fetch' ? 'Đang đọc…' : 'Đọc lại kho từ xa'}
              </button>
            )}
            <button
              className={`${btnGhostCls} border-danger px-3 py-2 text-sm text-danger`}
              disabled={busy !== null || r.status === 'cloning'}
              onClick={() => {
                if (!window.confirm(`Gỡ kho ${r.name} khỏi MARIS? Các nhánh làm việc chưa đẩy lên sẽ mất. Kho trên GitHub không bị ảnh hưởng.`)) return;
                void act('remove', async () => {
                  await api(`/dev/repos/${r.id}`, { method: 'DELETE' });
                  router.push('/dev');
                });
              }}
            >
              Gỡ khỏi MARIS
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">Nhánh đang có: {r.branches.join(', ') || '—'}</p>
        </Panel>
      )}
    </Shell>
  );
}
