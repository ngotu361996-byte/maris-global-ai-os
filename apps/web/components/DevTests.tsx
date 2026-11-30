'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DEV_TEST_SERVICE_INFO,
  DEV_TEST_STATUS_LABEL,
  fixInstruction,
  type DevTestError,
  type DevTestProfile,
  type DevTestRun,
  type DevTestStatus,
  type DevTestStepResult,
} from '@maris/contracts';
import { DemoPreview } from '@/components/DemoPreview';
import { when } from '@/components/finance';
import { btnCls, btnGhostCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';

export const TEST_TONE: Record<DevTestStatus, string> = {
  queued: 'var(--series-2)',
  running: 'var(--series-1)',
  passed: 'var(--series-3)',
  failed: 'var(--danger)',
  error: 'var(--danger)',
  cancelled: 'var(--muted)',
};

const activeRun = (r: DevTestRun) => r.status === 'queued' || r.status === 'running';
const secs = (ms: number | null) => (ms == null ? '' : ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} giây`);

export function TestBadge({ status }: { status: DevTestStatus }) {
  return (
    <span className="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium" style={{ color: TEST_TONE[status], border: `1px solid ${TEST_TONE[status]}` }}>
      {DEV_TEST_STATUS_LABEL[status]}
    </span>
  );
}

/** The errors read from a run, one per line, with the file and line when known. */
export function ErrorList({ errors, max = 100 }: { errors: DevTestError[]; max?: number }) {
  if (!errors.length) return null;
  return (
    <ul className="grid gap-1 text-xs [&>*]:min-w-0">
      {errors.slice(0, max).map((e, i) => (
        <li key={i} className="overflow-hidden rounded border border-line bg-bg px-2 py-1">
          <span className="text-muted">[{e.step}]</span>{' '}
          {e.file && (
            <code className="font-medium" style={{ color: 'var(--danger)' }}>
              {e.file}
              {e.line ? `:${e.line}` : ''}
              {e.column ? `:${e.column}` : ''}
            </code>
          )}{' '}
          {e.code && <span className="text-muted">{e.code}</span>} <span className="whitespace-pre-wrap break-words">{e.message}</span>
        </li>
      ))}
      {errors.length > max && <li className="text-muted">…và {errors.length - max} lỗi nữa</li>}
    </ul>
  );
}

function StepRow({ s, open }: { s: DevTestStepResult; open: boolean }) {
  const label = s.skipped ? 'Bỏ qua' : s.timedOut ? 'Quá giờ' : s.exitCode === 0 ? 'Đạt' : `Lỗi (mã ${s.exitCode ?? '?'})`;
  const color = s.skipped ? 'var(--muted)' : s.exitCode === 0 ? 'var(--series-3)' : 'var(--danger)';
  return (
    <li className="overflow-hidden rounded border border-line">
      <details open={open} className="min-w-0">
        <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5 text-sm">
          <span className="font-medium">{s.name}</span>
          <span className="text-xs" style={{ color }}>
            {label}
          </span>
          {!s.skipped && <span className="text-xs text-muted">{secs(s.durationMs)}</span>}
        </summary>
        {s.output ? (
          <pre className="max-h-96 overflow-auto border-t border-line bg-bg p-2 text-xs leading-5">
            {s.truncated ? '…(chỉ giữ phần cuối)\n' : ''}
            {s.output}
          </pre>
        ) : (
          <p className="border-t border-line px-2 py-1 text-xs text-muted">{s.skipped ? 'Không chạy vì bước trước lỗi.' : 'Không in ra gì.'}</p>
        )}
      </details>
    </li>
  );
}

/** One run: its steps with their output, and the errors read from them. */
export function TestRunView({ run, onCancel, onFix, busy }: { run: DevTestRun; onCancel?: () => void; onFix?: (text: string) => void; busy?: boolean }) {
  const firstBad = run.steps.findIndex((s) => !s.skipped && s.exitCode !== 0);
  return (
    <div className="grid gap-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <TestBadge status={run.status} />
        <span className="text-xs text-muted">
          {when(run.createdAt)} · {run.taskId ? 'AI lập trình chạy' : run.createdBy} · {run.profile.image}
          {run.device ? ` · máy ${run.device}` : ''}
          {run.durationMs != null ? ` · ${secs(run.durationMs)}` : ''} · bản chụp <code>{run.treeSha.slice(0, 8)}</code>
        </span>
      </div>
      {run.note && <p className="text-xs text-muted">{run.note}</p>}
      {activeRun(run) && run.status === 'queued' && (
        <Notice kind="info">
          Đang chờ một máy Code Runner nhận việc. Máy đó cần chạy MARIS Worker với <code>--allow-code</code> và có Docker. Xem trang{' '}
          <Link href="/infra" className="underline">
            VPS, Worker, GPU
          </Link>
          .
        </Notice>
      )}
      <div className="flex flex-wrap gap-2">
        {activeRun(run) && onCancel && (
          <button className={`${btnGhostCls} px-3 py-1.5 text-sm`} disabled={busy} onClick={onCancel}>
            Dừng
          </button>
        )}
        {(run.status === 'failed' || run.status === 'error') && run.errors.length > 0 && onFix && (
          <button className={btnCls} onClick={() => onFix(fixInstruction(run.errors))}>
            Giao AI sửa các lỗi này
          </button>
        )}
      </div>
      {run.demo && (run.demo.some((p) => p.hasImage || p.status !== null) || !activeRun(run)) && <DemoPreview runId={run.id} pages={run.demo} />}
      {run.errors.length > 0 && (
        <section className="grid gap-1">
          <h3 className="text-sm font-semibold">Lỗi đọc được ({run.errorCount})</h3>
          <ErrorList errors={run.errors} />
        </section>
      )}
      {run.steps.length > 0 && (
        <section className="grid gap-1">
          <h3 className="text-sm font-semibold">Các bước</h3>
          <ol className="grid gap-1 [&>*]:min-w-0">
            {run.steps.map((s, i) => (
              <StepRow key={i} s={s} open={i === firstBad} />
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

/**
 * Test Center of a workspace (spec Part 28): runs the repository's set-up, build and tests on a
 * Code Runner against a snapshot of this workspace (uncommitted changes included).
 */
export function DevTests({ wsId, repoId, onFix }: { wsId: string; repoId: string; onFix: (instruction: string) => void }) {
  const [profile, setProfile] = useState<DevTestProfile | null | undefined>(undefined);
  const [runs, setRuns] = useState<DevTestRun[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      api<DevTestRun[]>(`/dev/workspaces/${wsId}/test-runs`)
        .then((x) => {
          setRuns(x);
          return x;
        })
        .catch((e: unknown) => {
          setError(e instanceof Error ? e.message : 'Lỗi');
          return null;
        }),
    [wsId],
  );
  useEffect(() => {
    void load().then((x) => x?.[0] && setOpenId((o) => o ?? x[0]!.id));
    api<{ profile: DevTestProfile | null }>(`/dev/repos/${repoId}/test-profile`)
      .then((p) => setProfile(p.profile))
      .catch(() => setProfile(null));
  }, [load, repoId]);
  const running = runs?.some(activeRun) ?? false;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [running, load]);

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi');
    } finally {
      setBusy(false);
    }
  };
  const open = runs?.find((r) => r.id === openId) ?? null;

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] [&>*]:min-w-0">
      <div className="grid content-start gap-3">
        <div className="grid gap-2 rounded-lg border border-line bg-panel p-3 text-sm">
          {profile === undefined ? (
            <p className="text-muted">Đang đọc cấu hình kiểm thử…</p>
          ) : profile ? (
            <>
              <p>
                Chạy trên ảnh <code>{profile.image}</code>
                {profile.services.length ? ` với ${profile.services.map((s) => DEV_TEST_SERVICE_INFO[s].label).join(', ')}` : ''}:
              </p>
              <ol className="list-decimal pl-5 text-xs">
                {profile.setup && <li>Cài đặt: <code>{profile.setup}</code></li>}
                {profile.steps.map((s, i) => (
                  <li key={i}>
                    {s.name}: <code className="break-all">{s.command}</code>
                  </li>
                ))}
                {profile.demo && (
                  <li>
                    Build DEMO: <code className="break-all">{profile.demo.command}</code>, chụp {profile.demo.pages.join(', ')}
                  </li>
                )}
              </ol>
              <button
                className={btnCls}
                disabled={busy || running}
                onClick={() =>
                  void act(async () => {
                    const r = await api<DevTestRun>(`/dev/workspaces/${wsId}/test-runs`, { method: 'POST' });
                    setOpenId(r.id);
                    await load();
                  })
                }
              >
                {running ? 'Đang có lần chạy…' : 'Chạy kiểm thử'}
              </button>
              <p className="text-xs text-muted">
                Chạy trên bản chụp nhánh này lúc bấm (gồm cả thay đổi chưa commit), trong Docker của một máy Code Runner. Các bước kiểm thử không có Internet.{' '}
                <Link href={`/dev/repo?id=${repoId}`} className="underline">
                  Sửa cấu hình
                </Link>
              </p>
            </>
          ) : (
            <p>
              Kho này chưa có cấu hình kiểm thử.{' '}
              <Link href={`/dev/repo?id=${repoId}`} className="text-accent underline">
                Thiết lập ở trang kho
              </Link>{' '}
              (ảnh Docker, lệnh cài đặt, các bước build và kiểm thử).
            </p>
          )}
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="rounded-lg border border-line bg-panel p-2">
          <h3 className="px-1 pb-1 text-sm font-semibold">Các lần chạy</h3>
          {!runs?.length ? (
            <p className="px-1 text-sm text-muted">Chưa chạy lần nào.</p>
          ) : (
            <ul className="grid gap-1">
              {runs.map((r) => (
                <li key={r.id}>
                  <button
                    className={`flex w-full flex-wrap items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-bg ${openId === r.id ? 'bg-bg' : ''}`}
                    onClick={() => setOpenId(r.id)}
                  >
                    <TestBadge status={r.status} />
                    <span className="text-xs text-muted">
                      {when(r.createdAt)}
                      {r.errorCount ? ` · ${r.errorCount} lỗi` : ''}
                      {r.taskId ? ' · AI' : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="rounded-lg border border-line bg-panel p-3">
        {open ? (
          <TestRunView
            run={open}
            busy={busy}
            onFix={onFix}
            onCancel={() =>
              void act(async () => {
                await api(`/dev/test-runs/${open.id}/cancel`, { method: 'POST' });
                await load();
              })
            }
          />
        ) : (
          <p className="text-sm text-muted">Chọn một lần chạy để xem kết quả.</p>
        )}
      </div>
    </div>
  );
}
