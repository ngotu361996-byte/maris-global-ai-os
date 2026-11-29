'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { DEV_REPO_STATUS_LABEL, type DevRepo, type SecretResponse } from '@maris/contracts';
import { when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const TONE = { cloning: 'var(--series-2)', ready: 'var(--series-3)', failed: 'var(--danger)' } as const;

/**
 * AI Development Studio (spec Part 28, M36): the repositories MARIS works on. A repository is
 * cloned into MARIS's own work folder; changes are made in workspaces on their own branches.
 */
export default function DevPage() {
  const me = useMe();
  const [repos, setRepos] = useState<DevRepo[] | null>(null);
  const [secrets, setSecrets] = useState<SecretResponse[]>([]);
  const [form, setForm] = useState({ name: '', remoteUrl: '', secretName: '', defaultBranch: '' });
  const [mode, setMode] = useState<'clone' | 'new'>('clone');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<DevRepo[]>('/dev/repos')
      .then((x) => {
        setRepos(x);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, []);
  useEffect(() => {
    if (!me) return;
    load();
    api<SecretResponse[]>('/secrets').then(setSecrets).catch(() => undefined);
  }, [me, load]);
  // While a repository is being cloned, read the list again every 2 seconds.
  useEffect(() => {
    if (!repos?.some((r) => r.status === 'cloning')) return;
    const t = setTimeout(load, 2000);
    return () => clearTimeout(t);
  }, [repos, load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body =
        mode === 'clone'
          ? {
              name: form.name,
              remoteUrl: form.remoteUrl,
              ...(form.secretName ? { secretName: form.secretName } : {}),
              ...(form.defaultBranch ? { defaultBranch: form.defaultBranch } : {}),
            }
          : { name: form.name, ...(form.defaultBranch ? { defaultBranch: form.defaultBranch } : {}) };
      await api<DevRepo>('/dev/repos', { method: 'POST', body: JSON.stringify(body) });
      setForm({ name: '', remoteUrl: '', secretName: '', defaultBranch: '' });
      setError(null);
      load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Không thêm được kho');
    } finally {
      setBusy(false);
    }
  };

  if (!me) return null;
  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">AI Development Studio</h1>
      <p className="mb-4 text-sm text-muted">
        Kho mã nguồn MARIS làm việc cùng. Mỗi thay đổi nằm trong một nhánh làm việc riêng (tên bắt đầu bằng <code>maris/</code>), không
        bao giờ sửa thẳng nhánh chính hay bản MARIS đang chạy. Bạn xem lại thay đổi, commit rồi mới đẩy nhánh lên kho từ xa.{' '}
        <Link href="/dev/errors" className="text-accent underline">
          Error Center
        </Link>{' '}
        gom các lỗi kiểm thử của mọi nhánh. Xong việc, trình duyệt nhánh ở{' '}
        <Link href="/dev/approvals" className="text-accent underline">
          Approval Center
        </Link>{' '}
        và xem các phiên bản ở{' '}
        <Link href="/dev/releases" className="text-accent underline">
          Release Manager
        </Link>
        .
      </p>
      {error && <Notice kind="error">{error}</Notice>}

      <Panel title="Kho mã nguồn">
        {!repos ? (
          <p className="text-sm text-muted">Đang đọc…</p>
        ) : !repos.length ? (
          <p className="text-sm text-muted">Chưa có kho nào. Thêm kho ở dưới.</p>
        ) : (
          <ul className="divide-y divide-line">
            {repos.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                <Link href={`/dev/repo?id=${r.id}`} className="font-medium text-accent underline">
                  {r.name}
                </Link>
                <span className="flex items-center gap-1.5 text-xs">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[r.status] }} aria-hidden />
                  {DEV_REPO_STATUS_LABEL[r.status]}
                </span>
                <span className="min-w-0 truncate text-xs text-muted">{r.remoteUrl ?? 'Kho tạo trong MARIS'}</span>
                <span className="text-xs text-muted">Nhánh chính {r.defaultBranch}</span>
                <span className="text-xs text-muted">{r.openWorkspaces} nhánh làm việc đang mở</span>
                {r.error && <span className="basis-full text-xs text-danger">{r.error}</span>}
                {r.fetchedAt && <span className="text-xs text-muted">Đọc lại {when(r.fetchedAt)}</span>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Thêm kho">
        <div className="mb-3 flex gap-1 text-sm" role="tablist">
          {(
            [
              ['clone', 'Tải từ GitHub hoặc kho Git khác'],
              ['new', 'Tạo kho mới trong MARIS'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? btnCls : 'rounded-md border border-line px-3 py-2 text-sm'} onClick={() => setMode(k)}>
              {label}
            </button>
          ))}
        </div>
        <form onSubmit={add} className="grid max-w-2xl gap-3 text-sm sm:grid-cols-2">
          <label className="grid gap-1">
            Tên kho
            <input className={inputCls} required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="maris-global-ai-os" />
          </label>
          <label className="grid gap-1">
            Nhánh chính (để trống: tự nhận)
            <input className={inputCls} maxLength={200} value={form.defaultBranch} onChange={(e) => setForm({ ...form, defaultBranch: e.target.value })} placeholder="main" />
          </label>
          {mode === 'clone' && (
            <>
              <label className="grid gap-1 sm:col-span-2">
                Địa chỉ kho (https)
                <input
                  className={inputCls}
                  required
                  type="url"
                  value={form.remoteUrl}
                  onChange={(e) => setForm({ ...form, remoteUrl: e.target.value })}
                  placeholder="https://github.com/cong-ty/ung-dung.git"
                />
              </label>
              <label className="grid gap-1 sm:col-span-2">
                Token truy cập trong Secret Vault (kho riêng tư)
                <select className={inputCls} value={form.secretName} onChange={(e) => setForm({ ...form, secretName: e.target.value })}>
                  <option value="">Không dùng (kho công khai)</option>
                  {secrets.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <span className="text-xs text-muted">
                  Với GitHub: tạo fine-grained token chỉ cho kho này, quyền Contents đọc và ghi, rồi lưu vào{' '}
                  <Link href="/secrets" className="underline">
                    Secret Vault
                  </Link>
                  . Không dán token vào địa chỉ kho.
                </span>
              </label>
            </>
          )}
          <div className="sm:col-span-2">
            <button className={btnCls} disabled={busy}>
              {busy ? 'Đang thêm…' : mode === 'clone' ? 'Tải kho về' : 'Tạo kho'}
            </button>
          </div>
        </form>
      </Panel>
    </Shell>
  );
}
