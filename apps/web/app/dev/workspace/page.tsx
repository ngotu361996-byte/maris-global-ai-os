'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { DevCommit, DevDiffResponse, DevFile, DevPushResponse, DevSearchResponse, DevTreeEntry, DevTreeResponse, DevWorkspaceDetail } from '@maris/contracts';
import { when } from '@/components/finance';
import { DevCoding } from '@/components/DevCoding';
import { DevSubmit } from '@/components/DevUpgrades';
import { DevTests } from '@/components/DevTests';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const CodeEditor = dynamic(() => import('@/components/CodeEditor').then((m) => m.CodeEditor), {
  ssr: false,
  loading: () => <p className="p-3 text-sm text-muted">Đang mở trình sửa mã…</p>,
});

const STATE_LABEL = { added: 'Thêm', modified: 'Sửa', deleted: 'Xóa', renamed: 'Đổi tên' } as const;
const STATE_COLOR = { added: 'var(--series-3)', modified: 'var(--series-1)', deleted: 'var(--danger)', renamed: 'var(--series-2)' } as const;

/** The folders of the workspace, opened one level at a time. */
function Tree({ wsId, open, onOpen, current }: { wsId: string; open: string; onOpen: (path: string) => void; current: string | null }) {
  const [dirs, setDirs] = useState<Record<string, DevTreeEntry[] | 'loading'>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['']));
  const read = useCallback(
    (path: string) => {
      setDirs((d) => ({ ...d, [path]: 'loading' }));
      api<DevTreeResponse>(`/dev/workspaces/${wsId}/tree?path=${encodeURIComponent(path)}`)
        .then((t) => setDirs((d) => ({ ...d, [path]: t.entries })))
        .catch(() => setDirs((d) => ({ ...d, [path]: [] })));
    },
    [wsId],
  );
  useEffect(() => {
    // Re-read the open folders when the workspace changes (a file was added or deleted).
    for (const p of expanded) read(p);
    // Only `open` (and the workspace) start a re-read; opening folders reads them on click.
  }, [open, read]);

  const render = (path: string, depth: number): React.ReactNode => {
    const list = dirs[path];
    if (list === undefined || list === 'loading') return <li className="py-0.5 text-xs text-muted" style={{ paddingLeft: depth * 12 + 8 }}>…</li>;
    return list.map((e) => (
      <li key={e.path}>
        <button
          className={`flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[13px] hover:bg-bg ${current === e.path ? 'bg-bg font-medium text-accent' : ''}`}
          style={{ paddingLeft: depth * 12 + 4 }}
          title={e.path}
          onClick={() => {
            if (e.kind === 'file') return onOpen(e.path);
            const next = new Set(expanded);
            if (next.has(e.path)) next.delete(e.path);
            else {
              next.add(e.path);
              if (!dirs[e.path]) read(e.path);
            }
            setExpanded(next);
          }}
        >
          <span className="w-3 shrink-0 text-muted" aria-hidden>
            {e.kind === 'dir' ? (expanded.has(e.path) ? '▾' : '▸') : ''}
          </span>
          <span className="truncate">{e.name}</span>
        </button>
        {e.kind === 'dir' && expanded.has(e.path) && <ul>{render(e.path, depth + 1)}</ul>}
      </li>
    ));
  };
  return <ul className="text-sm">{render('', 0)}</ul>;
}

function Patch({ patch }: { patch: string }) {
  const lines = patch.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|rename (from|to) )/.test(l));
  return (
    <pre className="overflow-x-auto rounded border border-line bg-bg p-2 text-xs leading-5">
      {lines.map((l, i) => (
        <div
          key={i}
          style={
            l.startsWith('+')
              ? { background: 'color-mix(in srgb, var(--series-3) 16%, transparent)' }
              : l.startsWith('-')
                ? { background: 'color-mix(in srgb, var(--danger) 16%, transparent)' }
                : l.startsWith('@@')
                  ? { color: 'var(--muted)' }
                  : undefined
          }
        >
          {l || ' '}
        </div>
      ))}
    </pre>
  );
}

/**
 * A workspace of the AI Development Studio: file tree, code editor, search, the changes since the
 * base branch, commit and push. Everything happens on the workspace's own maris/... branch.
 */
export default function WorkspacePage() {
  const me = useMe();
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [ws, setWs] = useState<DevWorkspaceDetail | null>(null);
  const [tab, setTab] = useState<'ai' | 'code' | 'test' | 'submit' | 'diff' | 'log'>('code');
  const [prefill, setPrefill] = useState<{ text: string; at: number } | null>(null);
  const [file, setFile] = useState<DevFile | null>(null);
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<DevSearchResponse | null>(null);
  const [diff, setDiff] = useState<DevDiffResponse | null>(null);
  const [message, setMessage] = useState('');
  const [treeKey, setTreeKey] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setId(q.get('id'));
    const t = q.get('tab');
    if (t === 'test' || t === 'submit') setTab(t);
  }, []);
  const load = useCallback(() => {
    if (!id) return;
    api<DevWorkspaceDetail>(`/dev/workspaces/${id}`)
      .then(setWs)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, [id]);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  const loadDiff = useCallback(() => {
    if (!id) return;
    api<DevDiffResponse>(`/dev/workspaces/${id}/diff`)
      .then(setDiff)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
  }, [id]);
  useEffect(() => {
    if (tab === 'diff') loadDiff();
  }, [tab, loadDiff]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    setOk(null);
    try {
      await fn();
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định');
    } finally {
      setBusy(null);
    }
  };

  const openFile = (path: string) => {
    if (dirty && !window.confirm('File đang sửa chưa lưu. Bỏ thay đổi và mở file khác?')) return;
    void act('open', async () => {
      const f = await api<DevFile>(`/dev/workspaces/${id}/file?path=${encodeURIComponent(path)}`);
      setFile(f);
      setText(f.content ?? '');
      setDirty(false);
      setTab('code');
    });
  };

  const save = () => {
    if (!file || file.content === null || busy) return;
    void act('save', async () => {
      const f = await api<DevFile>(`/dev/workspaces/${id}/file`, {
        method: 'PUT',
        body: JSON.stringify({ path: file.path, content: text, baseHash: file.hash || null }),
      });
      setFile(f);
      setDirty(false);
      setOk(`Đã lưu ${f.path}`);
      load();
    });
  };

  const newFile = () => {
    const path = window.prompt('Đường dẫn file mới, ví dụ src/utils/gia.ts');
    if (!path) return;
    void act('new', async () => {
      const f = await api<DevFile>(`/dev/workspaces/${id}/file`, { method: 'PUT', body: JSON.stringify({ path, content: '', baseHash: null }) });
      setFile(f);
      setText('');
      setDirty(false);
      setTreeKey(String(Date.now()));
      load();
    });
  };

  const removeFile = () => {
    if (!file || !window.confirm(`Xóa ${file.path} trong nhánh làm việc này?`)) return;
    void act('delete', async () => {
      await api(`/dev/workspaces/${id}/file?path=${encodeURIComponent(file.path)}`, { method: 'DELETE' });
      setFile(null);
      setDirty(false);
      setTreeKey(String(Date.now()));
      load();
    });
  };

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2) return setHits(null);
    void act('search', async () => setHits(await api<DevSearchResponse>(`/dev/workspaces/${id}/search?q=${encodeURIComponent(q.trim())}`)));
  };

  if (!me) return null;
  const changes = ws?.uncommitted.length ?? 0;
  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/dev" className="text-muted underline">
          AI Development Studio
        </Link>
        {ws && (
          <>
            {' / '}
            <Link href={`/dev/repo?id=${ws.repoId}`} className="text-muted underline">
              {ws.repoName}
            </Link>
          </>
        )}
      </p>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-xl font-semibold">{ws?.title ?? 'Nhánh làm việc'}</h1>
        {ws && (
          <span className="text-xs text-muted">
            <code>{ws.branch}</code> từ {ws.baseBranch} ({ws.baseCommit.slice(0, 7)}) · {ws.createdBy}
          </span>
        )}
        {ws?.status === 'open' && (
          <div className="ml-auto flex flex-wrap gap-2">
            {ws.remoteUrl && (
              <button
                className={`${btnGhostCls} px-3 py-2 text-sm`}
                disabled={busy !== null || !ws.commits.length}
                title={ws.commits.length ? undefined : 'Commit trước rồi mới đẩy'}
                onClick={() =>
                  void act('push', async () => {
                    const p = await api<DevPushResponse>(`/dev/workspaces/${id}/push`, { method: 'POST' });
                    setOk(`Đã đẩy nhánh ${p.branch} (${p.commit.slice(0, 7)}) lên kho từ xa. Mở Pull Request trên GitHub để gộp vào nhánh chính.`);
                    load();
                  })
                }
              >
                {busy === 'push' ? 'Đang đẩy…' : 'Đẩy nhánh lên'}
              </button>
            )}
            <button
              className={`${btnGhostCls} border-danger px-3 py-2 text-sm text-danger`}
              disabled={busy !== null}
              onClick={() => {
                if (!window.confirm('Bỏ nhánh làm việc này? Thay đổi chưa đẩy lên sẽ mất.')) return;
                void act('discard', async () => {
                  await api(`/dev/workspaces/${id}/discard`, { method: 'POST' });
                  router.push(`/dev/repo?id=${ws.repoId}`);
                });
              }}
            >
              Bỏ nhánh
            </button>
          </div>
        )}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      {ws?.status === 'discarded' && <Notice kind="info">Nhánh làm việc này đã bỏ.</Notice>}

      {ws?.status === 'open' && (
        <>
          <div className="mb-2 flex flex-wrap gap-1 text-sm" role="tablist">
            {(
              [
                ['ai', 'AI lập trình'],
                ['code', 'Mã nguồn'],
                ['test', 'Kiểm thử'],
                ['diff', `Thay đổi${changes ? ` (${changes} chưa commit)` : ''}`],
                ['log', `Lịch sử (${ws.commits.length})`],
                ['submit', 'Trình duyệt'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? btnCls : `${btnGhostCls} px-3 py-2 text-sm`} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'ai' && id && (
            <DevCoding
              wsId={id}
              prefill={prefill}
              onChanged={() => {
                load();
                setTreeKey(String(Date.now()));
              }}
            />
          )}

          {tab === 'test' && id && ws && (
            <DevTests
              wsId={id}
              repoId={ws.repoId}
              onFix={(text) => {
                setPrefill({ text, at: Date.now() });
                setTab('ai');
              }}
            />
          )}

          {tab === 'submit' && id && <DevSubmit wsId={id} uncommitted={changes} />}

          {tab === 'code' && (
            <div className="grid gap-2 md:grid-cols-[15rem_minmax(0,1fr)] [&>*]:min-w-0">
              <aside className="rounded-lg border border-line bg-panel p-2 md:h-[70vh] md:overflow-y-auto">
                <form onSubmit={search} className="mb-2">
                  <input className={inputCls} placeholder="Tìm trong mã (Enter)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm trong mã" />
                </form>
                {hits ? (
                  <div className="text-xs">
                    <button className="mb-1 text-muted underline" onClick={() => setHits(null)}>
                      ← Cây thư mục
                    </button>
                    {!hits.hits.length && <p className="text-muted">Không thấy.</p>}
                    <ul>
                      {hits.hits.map((h, i) => (
                        <li key={i}>
                          <button className="w-full truncate rounded px-1 py-0.5 text-left hover:bg-bg" title={`${h.path}:${h.line}`} onClick={() => openFile(h.path)}>
                            <span className="text-accent">
                              {h.path}:{h.line}
                            </span>{' '}
                            <span className="text-muted">{h.text.trim()}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    {hits.truncated && <p className="text-muted">Chỉ hiện 200 kết quả đầu.</p>}
                  </div>
                ) : (
                  id && <Tree wsId={id} open={treeKey} onOpen={openFile} current={file?.path ?? null} />
                )}
                <button className={`${btnGhostCls} mt-2 w-full`} onClick={newFile} disabled={busy !== null}>
                  + File mới
                </button>
              </aside>
              <section className="flex min-h-[60vh] flex-col overflow-hidden rounded-lg border border-line bg-panel md:h-[70vh]">
                {!file ? (
                  <p className="p-4 text-sm text-muted">Chọn một file bên trái để xem và sửa. Ctrl+S để lưu, Ctrl+F để tìm trong file.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm">
                      <code className="min-w-0 truncate" title={file.path}>
                        {file.path}
                      </code>
                      {dirty && <span className="text-xs text-accent">● chưa lưu</span>}
                      <div className="ml-auto flex gap-2">
                        <button className={`${btnGhostCls} text-danger`} onClick={removeFile} disabled={busy !== null}>
                          Xóa file
                        </button>
                        <button className={btnCls} onClick={save} disabled={!dirty || busy !== null || file.content === null}>
                          {busy === 'save' ? 'Đang lưu…' : 'Lưu'}
                        </button>
                      </div>
                    </div>
                    {file.content === null ? (
                      <p className="p-4 text-sm text-muted">
                        {file.tooLarge ? 'File lớn hơn 1 MB nên không mở trong trình sửa.' : 'File nhị phân (ảnh, tệp nén...) không mở được trong trình sửa.'}
                      </p>
                    ) : (
                      <div className="min-h-0 flex-1">
                        <CodeEditor
                          path={`${file.path}#${file.hash}`}
                          value={text}
                          onChange={(v) => {
                            setText(v);
                            setDirty(true);
                          }}
                          onSave={save}
                        />
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {tab === 'diff' && (
            <div className="grid min-w-0 gap-3 [&>*]:min-w-0">
              <form
                className="rounded-lg border border-line bg-panel p-3 text-sm"
                onSubmit={(e) => {
                  e.preventDefault();
                  void act('commit', async () => {
                    const c = await api<DevCommit>(`/dev/workspaces/${id}/commit`, { method: 'POST', body: JSON.stringify({ message }) });
                    setMessage('');
                    setOk(`Đã commit ${c.sha.slice(0, 7)}: ${c.message}`);
                    load();
                    loadDiff();
                  });
                }}
              >
                <label className="grid gap-1">
                  Mô tả thay đổi (commit)
                  <textarea className={inputCls} rows={2} required maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Sửa lỗi hiển thị giá trên trang chủ" />
                </label>
                <div className="mt-2 flex items-center gap-3">
                  <button className={btnCls} disabled={busy !== null || !changes}>
                    {busy === 'commit' ? 'Đang commit…' : `Commit ${changes} file`}
                  </button>
                  {!changes && <span className="text-xs text-muted">Không có thay đổi nào chưa commit.</span>}
                </div>
              </form>
              <div className="rounded-lg border border-line bg-panel p-3">
                <h2 className="mb-2 text-sm font-semibold">So với {ws.baseBranch} lúc tạo nhánh ({ws.baseCommit.slice(0, 7)})</h2>
                {!diff ? (
                  <p className="text-sm text-muted">Đang so sánh…</p>
                ) : !diff.files.length ? (
                  <p className="text-sm text-muted">Chưa có thay đổi nào.</p>
                ) : (
                  <ul className="grid gap-2 [&>*]:min-w-0">
                    {diff.files.map((f) => (
                      <li key={f.path} className="min-w-0">
                        <details open={diff.files.length <= 5}>
                          <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                            <span className="text-xs font-medium" style={{ color: STATE_COLOR[f.state] }}>
                              {STATE_LABEL[f.state]}
                            </span>
                            <code>{f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}</code>
                            <span className="text-xs" style={{ color: 'var(--series-3)' }}>
                              +{f.additions}
                            </span>
                            <span className="text-xs text-danger">−{f.deletions}</span>
                          </summary>
                          {f.binary ? <p className="mt-1 text-xs text-muted">File nhị phân.</p> : f.patch && <Patch patch={f.patch} />}
                        </details>
                      </li>
                    ))}
                  </ul>
                )}
                {diff?.truncated && <p className="mt-2 text-xs text-muted">Thay đổi quá lớn, chỉ hiện phần đầu.</p>}
              </div>
            </div>
          )}

          {tab === 'log' && (
            <div className="rounded-lg border border-line bg-panel p-3">
              {!ws.commits.length ? (
                <p className="text-sm text-muted">Chưa có commit nào trên nhánh này.</p>
              ) : (
                <ul className="divide-y divide-line text-sm">
                  {ws.commits.map((c) => (
                    <li key={c.sha} className="flex flex-wrap gap-x-3 py-2">
                      <code className="text-xs text-accent">{c.sha.slice(0, 7)}</code>
                      <span className="font-medium">{c.message}</span>
                      <span className="text-xs text-muted">
                        {c.author} · {when(c.at)}
                      </span>
                      {ws.pushedCommit === c.sha && <span className="text-xs" style={{ color: 'var(--series-3)' }}>đã đẩy lên</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
