'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DEV_UPGRADE_LEVEL_LABEL,
  DEV_UPGRADE_STATUS_LABEL,
  DEV_VERSION_RE,
  type DevCheckStatus,
  type DevRelease,
  type DevTestRun,
  type DevUpgrade,
  type DevUpgradeLevel,
  type DevUpgradeStatus,
} from '@maris/contracts';
import { DemoPreview } from '@/components/DemoPreview';
import { when } from '@/components/finance';
import { btnCls, btnGhostCls, inputCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';

const LEVEL_TONE: Record<DevUpgradeLevel, string> = { 1: 'var(--series-3)', 2: 'var(--series-2)', 3: 'var(--danger)' };
const STATUS_TONE: Record<DevUpgradeStatus, string> = {
  review: 'var(--series-2)',
  approved: 'var(--series-1)',
  rejected: 'var(--danger)',
  released: 'var(--series-3)',
  rolled_back: 'var(--muted)',
  withdrawn: 'var(--muted)',
};
const CHECK_ICON: Record<DevCheckStatus, { icon: string; color: string }> = {
  ok: { icon: '✓', color: 'var(--series-3)' },
  warn: { icon: '!', color: 'var(--series-2)' },
  fail: { icon: '✗', color: 'var(--danger)' },
  info: { icon: '·', color: 'var(--muted)' },
};

const Tag = ({ color, children }: { color: string; children: React.ReactNode }) => (
  <span className="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium" style={{ color, border: `1px solid ${color}` }}>
    {children}
  </span>
);

export const LevelBadge = ({ level }: { level: DevUpgradeLevel }) => <Tag color={LEVEL_TONE[level]}>Cấp {level}</Tag>;
export const UpgradeStatusBadge = ({ status }: { status: DevUpgradeStatus }) => <Tag color={STATUS_TONE[status]}>{DEV_UPGRADE_STATUS_LABEL[status]}</Tag>;

/** The checks of an upgrade, one per line. */
export function CheckList({ u }: { u: DevUpgrade }) {
  return (
    <ul className="grid gap-1 text-sm">
      {u.checks.map((c) => (
        <li key={c.key} className="flex gap-2">
          <span className="w-4 shrink-0 text-center font-semibold" style={{ color: CHECK_ICON[c.status].color }} aria-label={c.status}>
            {CHECK_ICON[c.status].icon}
          </span>
          <span className="min-w-0">
            <span className="font-medium">{c.label}:</span> <span className="break-words text-muted">{c.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One upgrade: what it changes and at which level, its checks, and the actions a person can take
 * on it (approve, reject, release, withdraw). The server decides who may do each.
 */
export function UpgradeView({ u, onChanged, compact }: { u: DevUpgrade; onChanged: (u?: DevUpgrade, released?: DevRelease) => void; compact?: boolean }) {
  const [note, setNote] = useState('');
  const [version, setVersion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const open = u.status === 'review' || u.status === 'approved';

  const act = async (path: string, body?: unknown, done?: string) => {
    setBusy(true);
    setOk(null);
    try {
      const r = await api<DevUpgrade | DevRelease>(`/dev/upgrades/${u.id}/${path}`, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
      setError(null);
      if (done) setOk(done);
      setNote('');
      if ('checks' in r) onChanged(r);
      else onChanged(undefined, r);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi');
    } finally {
      setBusy(false);
    }
  };
  const badVersion = version.trim() !== '' && !DEV_VERSION_RE.test(version.trim());

  return (
    <div className="grid gap-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <UpgradeStatusBadge status={u.status} />
        <LevelBadge level={u.level} />
        <span className="text-xs text-muted">
          {u.repoName} · <code>{u.branch}</code> → <code>{u.baseBranch}</code> · {u.createdByName} · {when(u.createdAt)} · commit <code>{u.headCommit.slice(0, 8)}</code>
        </span>
      </div>
      <p className="text-xs text-muted">
        {DEV_UPGRADE_LEVEL_LABEL[u.level]}
        {u.level > u.computedLevel ? ` (MARIS tính cấp ${u.computedLevel}, người trình nâng lên)` : ''}.
      </p>
      {u.description && <p className="whitespace-pre-wrap">{u.description}</p>}
      {u.decidedByName && (
        <p className="text-xs text-muted">
          {u.status === 'rejected' ? 'Từ chối' : 'Duyệt'} bởi {u.decidedByName}
          {u.decidedAt ? ` lúc ${when(u.decidedAt)}` : ''}
          {u.decisionNote ? `: ${u.decisionNote}` : ''}
        </p>
      )}
      <section className="grid gap-1">
        <h3 className="text-sm font-semibold">Kiểm tra</h3>
        <CheckList u={u} />
      </section>
      {u.testRunId && <UpgradeDemo runId={u.testRunId} />}
      {!compact && (
        <details className="rounded border border-line">
          <summary className="cursor-pointer px-2 py-1.5 text-sm">File thay đổi ({u.files.length})</summary>
          <ul className="grid gap-0.5 border-t border-line p-2 text-xs">
            {u.files.map((f) => (
              <li key={f.path} className="flex flex-wrap items-center gap-2">
                <LevelBadge level={f.level} />
                <code className="break-all">{f.path}</code>
                <span className="text-muted">
                  {f.reason} · +{f.added} −{f.removed}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {open && u.blockers.length > 0 && (
        <Notice kind="info">
          Chưa phát hành được: {u.blockers.join('. ')}.
          {u.checks.some((c) => c.key === 'tests' && c.status !== 'ok') && (
            <>
              {' '}
              <Link href={`/dev/workspace?id=${u.workspaceId}&tab=test`} className="underline">
                Chạy kiểm thử trên nhánh
              </Link>{' '}
              rồi bấm Kiểm tra lại.
            </>
          )}
        </Notice>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      {open && (
        <div className="grid gap-2">
          {u.status === 'review' && (
            <label className="grid gap-1">
              Ghi chú khi duyệt (bắt buộc khi từ chối)
              <input className={inputCls} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Đã xem thay đổi, đồng ý" />
            </label>
          )}
          <div className="flex flex-wrap items-end gap-2">
            {u.status === 'review' && (
              <>
                <button className={btnCls} disabled={busy} onClick={() => void act('decision', { decision: 'approve', note }, 'Đã duyệt.')}>
                  Duyệt
                </button>
                <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy || !note.trim()} onClick={() => void act('decision', { decision: 'reject', note }, 'Đã từ chối.')}>
                  Từ chối
                </button>
              </>
            )}
            <label className="grid gap-1 text-xs">
              Phiên bản
              <input className={`${inputCls} w-28 font-mono`} value={version} onChange={(e) => setVersion(e.target.value)} placeholder={u.nextVersion} aria-invalid={badVersion} />
            </label>
            <button
              className={u.status === 'approved' ? btnCls : `${btnGhostCls} px-3 py-2 text-sm`}
              disabled={busy || u.blockers.length > 0 || badVersion}
              onClick={() =>
                window.confirm(`Phát hành ${version.trim() || u.nextVersion} vào nhánh ${u.baseBranch}?${u.status === 'review' ? ' Phát hành cấp 1–2 tính là duyệt.' : ''}`) &&
                void act('release', version.trim() ? { version: version.trim() } : {}, 'Đã phát hành. Xem ở Release Manager.')
              }
            >
              {busy ? 'Đang làm…' : `Phát hành ${version.trim() || u.nextVersion}`}
            </button>
            <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy} onClick={() => void act('recheck')}>
              Kiểm tra lại
            </button>
            <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy} onClick={() => window.confirm('Rút bản trình duyệt này?') && void act('withdraw')}>
              Rút
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Workspace tab: submit the committed work of this branch for approval, and its upgrades so far. */
export function DevSubmit({ wsId, uncommitted }: { wsId: string; uncommitted: number }) {
  const [list, setList] = useState<DevUpgrade[] | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [level, setLevel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(
    () =>
      api<DevUpgrade[]>(`/dev/workspaces/${wsId}/upgrades`)
        .then(setList)
        .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi')),
    [wsId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const openOne = list?.find((u) => u.status === 'review' || u.status === 'approved');

  return (
    <div className="grid gap-3 [&>*]:min-w-0">
      {!openOne && (
        <form
          className="grid gap-2 rounded-lg border border-line bg-panel p-3 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy(true);
            api<DevUpgrade>(`/dev/workspaces/${wsId}/upgrades`, {
              method: 'POST',
              body: JSON.stringify({ title, description, ...(level ? { level: Number(level) } : {}) }),
            })
              .then(() => {
                setTitle('');
                setDescription('');
                setLevel('');
                setError(null);
                return load();
              })
              .catch((err: unknown) => setError(err instanceof Error ? err.message : 'Lỗi'))
              .finally(() => setBusy(false));
          }}
        >
          <h3 className="font-semibold">Trình duyệt bản nâng cấp</h3>
          <p className="text-xs text-muted">
            Gửi các commit của nhánh này để người có quyền duyệt xem và phát hành vào nhánh chính. MARIS tự xếp cấp theo file thay đổi (cấp 3 cần duyệt và kiểm thử đạt), quét bí mật
            và đọc kết quả kiểm thử trên đúng bản này. AI lập trình không tự duyệt hay phát hành được.
          </p>
          {uncommitted > 0 && <Notice kind="info">Còn {uncommitted} file chưa commit. Commit ở tab Thay đổi trước khi trình.</Notice>}
          <label className="grid gap-1">
            Tên bản nâng cấp
            <input className={inputCls} required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Thêm nút xuất Excel cho báo cáo" />
          </label>
          <label className="grid gap-1">
            Mô tả (làm gì, vì sao)
            <textarea className={inputCls} rows={3} maxLength={8000} value={description} onChange={(e) => setDescription(e.target.value)} />
          </label>
          <label className="grid gap-1">
            Cấp
            <select className={inputCls} value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="">Để MARIS tự xếp</option>
              {([1, 2, 3] as const).map((l) => (
                <option key={l} value={l}>
                  {DEV_UPGRADE_LEVEL_LABEL[l]}
                </option>
              ))}
            </select>
          </label>
          {error && <Notice kind="error">{error}</Notice>}
          <button className={`${btnCls} justify-self-start`} disabled={busy || !title.trim()}>
            {busy ? 'Đang kiểm tra…' : 'Trình duyệt'}
          </button>
        </form>
      )}
      {!list ? (
        <p className="text-sm text-muted">Đang đọc…</p>
      ) : (
        list.map((u) => (
          <div key={u.id} className="rounded-lg border border-line bg-panel p-3">
            <h3 className="mb-2 font-semibold">{u.title}</h3>
            <UpgradeView u={u} onChanged={() => void load()} />
          </div>
        ))
      )}
    </div>
  );
}

/** The DEMO build of exactly the code under review, when its test run made one (Part 30, step 15). */
function UpgradeDemo({ runId }: { runId: string }) {
  const [run, setRun] = useState<DevTestRun | null>(null);
  useEffect(() => {
    api<DevTestRun>(`/dev/test-runs/${runId}`)
      .then(setRun)
      .catch(() => setRun(null));
  }, [runId]);
  if (!run?.demo) return null;
  return <DemoPreview runId={run.id} pages={run.demo} />;
}
