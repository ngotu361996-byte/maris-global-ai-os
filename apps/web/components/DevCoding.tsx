'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DEV_TASK_LIMITS,
  DEV_TASK_MODE_LABEL,
  DEV_TASK_STATUS_LABEL,
  type DevAiOption,
  type DevStepAction,
  type DevTask,
  type DevTaskAi,
  type DevTaskDetail,
  type DevTaskMode,
} from '@maris/contracts';
import { when } from '@/components/finance';
import { btnCls, btnGhostCls, inputCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';

const TONE: Record<DevTask['status'], string> = {
  queued: 'var(--series-2)',
  running: 'var(--series-1)',
  completed: 'var(--series-3)',
  failed: 'var(--danger)',
  cancelled: 'var(--muted)',
};

const ACTION_LABEL: Record<DevStepAction, string> = {
  tree: 'Xem thư mục',
  read: 'Đọc file',
  search: 'Tìm',
  write: 'Ghi file',
  edit: 'Sửa file',
  delete: 'Xóa file',
  test: 'Chạy kiểm thử',
  finish: 'Xong',
  review: 'Kiểm tra chéo',
  invalid: 'Trả lời sai định dạng',
  error: 'Lỗi AI',
};

const aiLabel = (a: DevTaskAi | null) => (a ? `${a.name ?? 'AI đã xóa'} · ${a.model}` : '');
const active = (t: DevTask) => t.status === 'queued' || t.status === 'running';

/**
 * Universal Coding Engine in a workspace (spec Part 29): give an AI a job, optionally with a
 * second AI that checks the change; follow every step; carry unfinished work on with another AI.
 */
export function DevCoding({ wsId, onChanged, prefill }: { wsId: string; onChanged: () => void; prefill?: { text: string; at: number } | null }) {
  const [ai, setAi] = useState<DevAiOption[] | null>(null);
  const [tasks, setTasks] = useState<DevTask[] | null>(null);
  const [open, setOpen] = useState<DevTaskDetail | null>(null);
  const [form, setForm] = useState({
    instruction: '',
    mode: 'single' as DevTaskMode,
    coder: '',
    coderModel: '',
    reviewer: '',
    reviewerModel: '',
    failover: false,
    maxSteps: String(DEV_TASK_LIMITS.defaultSteps),
    maxCostUsd: String(DEV_TASK_LIMITS.defaultCostUsd),
  });
  const [continueFrom, setContinueFrom] = useState<DevTask | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTasks = useCallback(
    () =>
      api<DevTask[]>(`/dev/workspaces/${wsId}/tasks`)
        .then((x) => {
          setTasks(x);
          return x;
        })
        .catch((e: unknown) => {
          setError(e instanceof Error ? e.message : 'Lỗi');
          return null;
        }),
    [wsId],
  );
  // "Giao AI sửa" from the test tab fills in the instruction.
  useEffect(() => {
    if (prefill) setForm((f) => ({ ...f, instruction: prefill.text }));
  }, [prefill]);
  const loadOne = useCallback((id: string) => api<DevTaskDetail>(`/dev/tasks/${id}`).then(setOpen).catch(() => undefined), []);

  useEffect(() => {
    api<DevAiOption[]>('/dev/ai')
      .then((x) => {
        setAi(x);
        if (x[0]) setForm((f) => ({ ...f, coder: f.coder || x[0]!.providerId, reviewer: f.reviewer || (x[1] ?? x[0]!).providerId }));
      })
      .catch(() => setAi([]));
    void loadTasks().then((x) => {
      const first = x?.[0];
      if (first) void loadOne(first.id);
    });
  }, [loadTasks, loadOne]);

  // While an AI works, follow it every 1.5 seconds; when it stops, show the new files and diff.
  const running = tasks?.find(active) ?? null;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => {
      void loadTasks().then((x) => {
        const still = x?.find((y) => y.id === running.id);
        if (still && !active(still)) onChanged();
      });
      if (open?.id === running.id) void loadOne(running.id);
    }, 1500);
    return () => clearInterval(t);
  }, [running, open?.id, loadTasks, loadOne, onChanged]);

  const pickAi = (providerId: string, model: string) => ({ providerId, ...(model.trim() ? { model: model.trim() } : {}) });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const t = await api<DevTask>(`/dev/workspaces/${wsId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          instruction: form.instruction,
          mode: form.mode,
          coder: pickAi(form.coder, form.coderModel),
          ...(form.mode === 'dual' ? { reviewer: pickAi(form.reviewer, form.reviewerModel) } : {}),
          failover: form.failover,
          maxSteps: Number(form.maxSteps),
          maxCostUsd: Number(form.maxCostUsd),
          ...(continueFrom ? { continueFrom: continueFrom.id } : {}),
        }),
      });
      setForm((f) => ({ ...f, instruction: '' }));
      setContinueFrom(null);
      setError(null);
      await loadTasks();
      await loadOne(t.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không giao được việc');
    } finally {
      setBusy(false);
    }
  };

  const stop = async (t: DevTask) => {
    try {
      await api(`/dev/tasks/${t.id}/cancel`, { method: 'POST' });
      await loadTasks();
      await loadOne(t.id);
      onChanged();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không dừng được');
    }
  };

  const modelsOf = (providerId: string) => {
    const p = ai?.find((x) => x.providerId === providerId);
    return p ? [...new Set([p.defaultModel, ...p.models])] : [];
  };
  const aiSelect = (key: 'coder' | 'reviewer', label: string) => (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="grid gap-1">
        {label}
        <select className={inputCls} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value, [`${key}Model`]: '' })}>
          {ai?.map((p) => (
            <option key={p.providerId} value={p.providerId}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        Model (để trống: model mặc định)
        <input
          className={inputCls}
          list={`models-${key}`}
          value={form[`${key}Model`]}
          onChange={(e) => setForm({ ...form, [`${key}Model`]: e.target.value })}
          placeholder={ai?.find((p) => p.providerId === form[key])?.defaultModel ?? ''}
        />
        <datalist id={`models-${key}`}>
          {modelsOf(form[key]).map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
      </label>
    </div>
  );

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] [&>*]:min-w-0">
      <div className="grid content-start gap-3">
        {error && <Notice kind="error">{error}</Notice>}
        {running ? (
          <div className="rounded-lg border border-line bg-panel p-3 text-sm">
            <p className="mb-2 font-medium">AI đang làm việc trong nhánh này</p>
            <p className="mb-3 text-xs text-muted">
              Trong lúc AI làm, bạn chỉ xem được: chưa sửa file, commit hay đẩy nhánh được. Muốn làm song song, tạo một nhánh làm việc khác.
            </p>
            <button className={`${btnGhostCls} border-danger px-3 py-2 text-sm text-danger`} onClick={() => void stop(running)}>
              Dừng AI
            </button>
          </div>
        ) : ai && !ai.length ? (
          <Notice kind="info">
            Chưa có AI Provider nào đang bật. Thêm ở{' '}
            <a href="/ai" className="underline">
              AI Provider
            </a>{' '}
            trước.
          </Notice>
        ) : (
          <form onSubmit={submit} className="grid gap-3 rounded-lg border border-line bg-panel p-3 text-sm">
            <p className="font-medium">{continueFrom ? 'Giao AI làm tiếp' : 'Giao việc cho AI'}</p>
            {continueFrom && (
              <p className="text-xs text-muted">
                Làm tiếp việc &quot;{continueFrom.instruction.slice(0, 80)}&quot;. AI mới đọc lại các bước AI trước đã làm, nên có thể chọn AI khác.{' '}
                <button type="button" className="underline" onClick={() => setContinueFrom(null)}>
                  Bỏ
                </button>
              </p>
            )}
            <label className="grid gap-1">
              Việc cần làm
              <textarea
                className={`${inputCls} min-h-28`}
                required
                maxLength={8000}
                value={form.instruction}
                onChange={(e) => setForm({ ...form, instruction: e.target.value })}
                placeholder="Thêm ô ghi chú cho đơn hàng ở trang thanh toán, có kiểm thử"
              />
            </label>
            <fieldset className="grid gap-1">
              <legend className="mb-1">Cách làm</legend>
              {(['single', 'dual'] as const).map((m) => (
                <label key={m} className="flex items-center gap-2">
                  <input type="radio" name="mode" checked={form.mode === m} onChange={() => setForm({ ...form, mode: m })} />
                  {DEV_TASK_MODE_LABEL[m]}
                </label>
              ))}
            </fieldset>
            {aiSelect('coder', 'AI lập trình')}
            {form.mode === 'dual' && aiSelect('reviewer', 'AI kiểm tra chéo')}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.failover} onChange={(e) => setForm({ ...form, failover: e.target.checked })} />
              Khi AI lỗi, chuyển sang AI khác đang bật
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1">
                Tối đa số lượt
                <input className={inputCls} type="number" min={1} max={DEV_TASK_LIMITS.maxSteps} value={form.maxSteps} onChange={(e) => setForm({ ...form, maxSteps: e.target.value })} />
              </label>
              <label className="grid gap-1">
                Chi phí tối đa (USD)
                <input
                  className={inputCls}
                  type="number"
                  min={0.01}
                  max={DEV_TASK_LIMITS.maxCostUsd}
                  step={0.01}
                  value={form.maxCostUsd}
                  onChange={(e) => setForm({ ...form, maxCostUsd: e.target.value })}
                />
              </label>
            </div>
            <p className="text-xs text-muted">
              AI chỉ đọc, tìm và sửa file trong nhánh này. AI không commit, không đẩy code và không chạy lệnh tùy ý; nếu kho có cấu hình kiểm thử và bạn có quyền chạy mã, AI được chạy kiểm thử của kho trên máy Code Runner. Xong việc, bạn xem tab Thay đổi rồi tự commit.
            </p>
            <div>
              <button className={btnCls} disabled={busy || !ai?.length}>
                {busy ? 'Đang giao…' : 'Giao việc'}
              </button>
            </div>
          </form>
        )}

        <div className="rounded-lg border border-line bg-panel p-3">
          <p className="mb-2 text-sm font-medium">Các việc đã giao</p>
          {!tasks ? (
            <p className="text-sm text-muted">Đang đọc…</p>
          ) : !tasks.length ? (
            <p className="text-sm text-muted">Chưa giao việc nào trong nhánh này.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {tasks.map((t) => (
                <li key={t.id}>
                  <button className={`grid w-full gap-0.5 py-2 text-left ${open?.id === t.id ? 'text-accent' : ''}`} onClick={() => void loadOne(t.id)}>
                    <span className="flex items-center gap-1.5 text-xs">
                      <span className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[t.status] }} aria-hidden />
                      {DEV_TASK_STATUS_LABEL[t.status]} · {t.stepsTaken} lượt · {t.costUsd.toFixed(3)} USD
                    </span>
                    <span className="line-clamp-2 font-medium">{t.instruction}</span>
                    <span className="text-xs text-muted">
                      {aiLabel(t.coder)}
                      {t.reviewer ? ` + kiểm tra: ${aiLabel(t.reviewer)}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="min-w-0 rounded-lg border border-line bg-panel p-3">
        {!open ? (
          <p className="text-sm text-muted">Chọn một việc để xem AI đã làm gì.</p>
        ) : (
          <TaskView
            t={open}
            onStop={() => void stop(open)}
            onContinue={() => {
              setContinueFrom(open);
              setForm((f) => ({ ...f, instruction: `Làm tiếp: ${open.instruction}`.slice(0, 8000) }));
            }}
            canContinue={!running && !active(open)}
          />
        )}
      </div>
    </div>
  );
}

function TaskView({ t, onStop, onContinue, canContinue }: { t: DevTaskDetail; onStop: () => void; onContinue: () => void; canContinue: boolean }) {
  return (
    <div className="grid gap-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs">
            <span className="inline-block h-2 w-2 rounded-full" style={{ background: TONE[t.status] }} aria-hidden />
            {DEV_TASK_STATUS_LABEL[t.status]} · {t.stage}
          </p>
          <p className="mt-1 whitespace-pre-wrap font-medium">{t.instruction}</p>
          <p className="mt-1 text-xs text-muted">
            {DEV_TASK_MODE_LABEL[t.mode]} · AI lập trình {aiLabel(t.coder)}
            {t.reviewer ? ` · AI kiểm tra ${aiLabel(t.reviewer)}` : ''}
            {t.failover ? ' · có dự phòng' : ''}{t.canTest ? ' · được chạy kiểm thử' : ''} · {t.stepsTaken}/{t.maxSteps} lượt · {t.costUsd.toFixed(3)}/{t.maxCostUsd} USD · {when(t.createdAt)}
          </p>
        </div>
        {active(t) ? (
          <button className={`${btnGhostCls} border-danger px-3 py-2 text-sm text-danger`} onClick={onStop}>
            Dừng AI
          </button>
        ) : (
          canContinue &&
          t.status !== 'completed' && (
            <button className={`${btnGhostCls} px-3 py-2 text-sm`} onClick={onContinue}>
              Làm tiếp (có thể đổi AI)
            </button>
          )
        )}
      </div>

      {t.summary && (
        <div className="rounded-md border border-line p-2">
          <p className="mb-1 text-xs text-muted">Tóm tắt của AI lập trình</p>
          <p className="whitespace-pre-wrap">{t.summary}</p>
        </div>
      )}
      {t.review && (
        <div className="rounded-md border p-2" style={{ borderColor: t.review.verdict === 'approve' ? 'var(--series-3)' : 'var(--danger)' }}>
          <p className="mb-1 text-xs" style={{ color: t.review.verdict === 'approve' ? 'var(--series-3)' : 'var(--danger)' }}>
            AI kiểm tra chéo: {t.review.verdict === 'approve' ? 'đồng ý' : 'vẫn còn điều cần sửa'}
            {t.rounds > 1 ? ` (sau ${t.rounds - 1} lần gửi lại)` : ''}
          </p>
          <p className="whitespace-pre-wrap">{t.review.notes || '—'}</p>
        </div>
      )}
      {t.status === 'completed' && <Notice kind="info">Xem tab Thay đổi, sửa thêm nếu cần, rồi commit. Sự đồng ý của AI kiểm tra không thay cho việc bạn xem lại.</Notice>}

      <ol className="grid gap-1 [&>*]:min-w-0">
        {t.steps.map((s) => (
          <li key={s.seq} className="overflow-hidden rounded-md border border-line">
            <details className="min-w-0">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 px-2 py-1.5">
                <span className="w-6 text-right text-xs text-muted">{s.seq}</span>
                <span className="rounded px-1.5 text-xs" style={{ background: s.role === 'reviewer' ? 'var(--series-2)' : 'var(--series-1)', color: 'var(--bg)' }}>
                  {s.role === 'reviewer' ? 'Kiểm tra' : 'Lập trình'}
                </span>
                <span className={s.ok ? '' : 'text-danger'}>{ACTION_LABEL[s.action]}</span>
                {s.path && <code className="min-w-0 truncate text-xs">{s.path}</code>}
                {s.thought && <span className="min-w-0 basis-full truncate pl-8 text-xs text-muted">{s.thought}</span>}
              </summary>
              <div className="border-t border-line px-2 py-1.5 text-xs">
                <p className="mb-1 text-muted">
                  {s.model ?? ''}
                  {s.costUsd != null ? ` · ${s.costUsd.toFixed(4)} USD` : ''} · {when(s.createdAt)}
                </p>
                {s.observation && <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words">{s.observation}</pre>}
              </div>
            </details>
          </li>
        ))}
        {active(t) && <li className="px-2 py-1.5 text-xs text-muted">Đang làm…</li>}
      </ol>
    </div>
  );
}
