'use client';

import { useEffect, useState } from 'react';
import { DEV_TEST_IMAGES, DEV_TEST_LIMITS, DEV_TEST_SERVICE_INFO, DEV_TEST_SERVICES, type DevTestProfile } from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';

interface Draft {
  image: DevTestProfile['image'];
  setup: string;
  setupNetwork: boolean;
  steps: { name: string; command: string }[];
  env: string;
  services: DevTestProfile['services'];
  stepMinutes: string;
  demoOn: boolean;
  demoCommand: string;
  demoPort: string;
  demoPages: string;
  demoReady: string;
}

const NO_DEMO = { demoOn: false, demoCommand: 'corepack pnpm start', demoPort: '3000', demoPages: '/', demoReady: '120' };

const toDraft = (p: DevTestProfile): Draft => ({
  image: p.image,
  setup: p.setup ?? '',
  setupNetwork: p.setupNetwork,
  steps: p.steps.map((s) => ({ ...s })),
  env: Object.entries(p.env)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n'),
  services: [...p.services],
  stepMinutes: String(p.stepMinutes),
  ...(p.demo
    ? { demoOn: true, demoCommand: p.demo.command, demoPort: String(p.demo.port), demoPages: p.demo.pages.join('\n'), demoReady: String(p.demo.readySeconds) }
    : NO_DEMO),
});

/** How to test a repository (spec Part 28): image, set-up, steps, services. */
export function DevTestProfileForm({ repoId }: { repoId: string }) {
  const [saved, setSaved] = useState<DevTestProfile | null | undefined>(undefined);
  const [suggested, setSuggested] = useState<DevTestProfile | null>(null);
  const [d, setD] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ profile: DevTestProfile | null; suggested: DevTestProfile }>(`/dev/repos/${repoId}/test-profile`)
      .then((r) => {
        setSaved(r.profile);
        setSuggested(r.suggested);
        if (r.profile) setD(toDraft(r.profile));
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
  }, [repoId]);

  const save = async (body: unknown) => {
    setBusy(true);
    setOk(null);
    try {
      const p = await api<DevTestProfile | null>(`/dev/repos/${repoId}/test-profile`, { method: 'PUT', body: JSON.stringify({ profile: body }) });
      setSaved(p);
      setD(p ? toDraft(p) : null);
      setOk(p ? 'Đã lưu cấu hình kiểm thử.' : 'Đã xóa cấu hình kiểm thử.');
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Lỗi');
    } finally {
      setBusy(false);
    }
  };

  if (saved === undefined) return error ? <Notice kind="error">{error}</Notice> : <p className="text-sm text-muted">Đang đọc…</p>;
  if (!d)
    return (
      <div className="grid gap-2 text-sm">
        <p>Chưa có cấu hình kiểm thử. Khi có, bạn và AI lập trình chạy được cài đặt, build và kiểm thử của kho trên một máy Code Runner.</p>
        <div className="flex flex-wrap gap-2">
          {suggested && (
            <button className={btnCls} onClick={() => setD(toDraft(suggested))}>
              Bắt đầu từ mẫu Node.js (pnpm)
            </button>
          )}
          <button
            className={`${btnGhostCls} px-3 py-2 text-sm`}
            onClick={() => setD({ image: 'python:3.12-slim', setup: 'pip install --user -r requirements.txt', setupNetwork: true, steps: [{ name: 'Kiểm thử', command: 'python -m pytest' }], env: '', services: [], stepMinutes: String(DEV_TEST_LIMITS.defaultStepMinutes), ...NO_DEMO })}
          >
            Mẫu Python (pytest)
          </button>
        </div>
      </div>
    );

  const setStep = (i: number, patch: Partial<{ name: string; command: string }>) => setD({ ...d, steps: d.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <form
      className="grid gap-3 text-sm"
      onSubmit={(e) => {
        e.preventDefault();
        const env: Record<string, string> = {};
        for (const line of d.env.split('\n').map((l) => l.trim()).filter(Boolean)) {
          const at = line.indexOf('=');
          if (at < 1) return setError(`Biến "${line}" cần dạng TÊN=giá trị`);
          env[line.slice(0, at).trim()] = line.slice(at + 1);
        }
        const demo = d.demoOn
          ? {
              command: d.demoCommand,
              port: Number(d.demoPort),
              pages: d.demoPages.split('\n').map((l) => l.trim()).filter(Boolean),
              readySeconds: Number(d.demoReady),
            }
          : null;
        void save({ image: d.image, setup: d.setup.trim() || null, setupNetwork: d.setupNetwork, steps: d.steps, env, services: d.services, stepMinutes: Number(d.stepMinutes), demo });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="grid gap-1">
          Ảnh Docker
          <select className={inputCls} value={d.image} onChange={(e) => setD({ ...d, image: e.target.value as Draft['image'] })}>
            {DEV_TEST_IMAGES.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Mỗi bước tối đa (phút)
          <input className={inputCls} type="number" min={1} max={DEV_TEST_LIMITS.maxStepMinutes} value={d.stepMinutes} onChange={(e) => setD({ ...d, stepMinutes: e.target.value })} />
        </label>
      </div>
      <label className="grid gap-1">
        Lệnh cài đặt (chạy trước, để trống nếu không cần)
        <input className={`${inputCls} font-mono`} maxLength={2000} value={d.setup} onChange={(e) => setD({ ...d, setup: e.target.value })} placeholder="corepack pnpm install --frozen-lockfile" />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={d.setupNetwork} onChange={(e) => setD({ ...d, setupNetwork: e.target.checked })} />
        Cho bước cài đặt dùng Internet (để tải thư viện). Các bước kiểm thử luôn không có Internet.
      </label>
      <fieldset className="grid gap-2">
        <legend className="mb-1">Các bước (chạy lần lượt, dừng ở bước lỗi đầu tiên)</legend>
        {d.steps.map((s, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
            <input className={inputCls} aria-label={`Tên bước ${i + 1}`} required maxLength={60} value={s.name} onChange={(e) => setStep(i, { name: e.target.value })} placeholder="Build" />
            <input className={`${inputCls} font-mono`} aria-label={`Lệnh bước ${i + 1}`} required maxLength={2000} value={s.command} onChange={(e) => setStep(i, { command: e.target.value })} placeholder="corepack pnpm build" />
            <button type="button" className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={d.steps.length <= 1} onClick={() => setD({ ...d, steps: d.steps.filter((_, j) => j !== i) })}>
              Bỏ
            </button>
          </div>
        ))}
        {d.steps.length < DEV_TEST_LIMITS.maxSteps && (
          <button type="button" className={`${btnGhostCls} justify-self-start px-3 py-1.5 text-sm`} onClick={() => setD({ ...d, steps: [...d.steps, { name: '', command: '' }] })}>
            Thêm bước
          </button>
        )}
      </fieldset>
      <fieldset className="grid gap-1">
        <legend className="mb-1">Dịch vụ đi kèm (chỉ các bước của lần chạy thấy được)</legend>
        {DEV_TEST_SERVICES.map((s) => (
          <label key={s} className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={d.services.includes(s)}
              onChange={(e) => setD({ ...d, services: e.target.checked ? [...d.services, s] : d.services.filter((x) => x !== s) })}
            />
            <span>
              {DEV_TEST_SERVICE_INFO[s].label} <span className="text-xs text-muted">({DEV_TEST_SERVICE_INFO[s].hint})</span>
            </span>
          </label>
        ))}
      </fieldset>
      <label className="grid gap-1">
        Biến môi trường (mỗi dòng TÊN=giá trị; không phải secret: ai xem Studio cũng thấy)
        <textarea className={`${inputCls} font-mono`} rows={3} value={d.env} onChange={(e) => setD({ ...d, env: e.target.value })} placeholder={'NODE_ENV=test\nDATABASE_URL=postgres://test:test@postgres:5432/test'} />
      </label>
      <fieldset className="grid gap-2 rounded border border-line p-3">
        <legend className="px-1">Build DEMO và bản xem trước</legend>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" checked={d.demoOn} onChange={(e) => setD({ ...d, demoOn: e.target.checked })} />
          <span>
            Sau khi các bước đạt, chạy thử ứng dụng đã build và chụp ảnh các trang, để người duyệt xem trước khi phát hành. Ứng dụng chạy trong sandbox, không có Internet;
            lần đầu máy Code Runner tải thêm trình duyệt (khoảng 2 GB).
          </span>
        </label>
        {d.demoOn && (
          <>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_9rem]">
              <label className="grid gap-1">
                Lệnh chạy ứng dụng
                <input className={`${inputCls} font-mono`} required maxLength={2000} value={d.demoCommand} onChange={(e) => setD({ ...d, demoCommand: e.target.value })} placeholder="corepack pnpm start" />
              </label>
              <label className="grid gap-1">
                Cổng
                <input className={inputCls} type="number" required min={1024} max={65535} value={d.demoPort} onChange={(e) => setD({ ...d, demoPort: e.target.value })} />
              </label>
              <label className="grid gap-1">
                Chờ tối đa (giây)
                <input className={inputCls} type="number" required min={10} max={DEV_TEST_LIMITS.demoMaxReadySeconds} value={d.demoReady} onChange={(e) => setD({ ...d, demoReady: e.target.value })} />
              </label>
            </div>
            <label className="grid gap-1">
              Các trang cần chụp (mỗi dòng một đường dẫn, tối đa {DEV_TEST_LIMITS.demoMaxPages})
              <textarea className={`${inputCls} font-mono`} rows={3} required value={d.demoPages} onChange={(e) => setD({ ...d, demoPages: e.target.value })} placeholder={'/\n/login'} />
            </label>
            <p className="text-xs text-muted">Ứng dụng nhận cổng qua biến PORT và phải nghe trên mọi địa chỉ (0.0.0.0).</p>
          </>
        )}
      </fieldset>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      <div className="flex flex-wrap gap-2">
        <button className={btnCls} disabled={busy}>
          {busy ? 'Đang lưu…' : 'Lưu cấu hình kiểm thử'}
        </button>
        {saved ? (
          <button
            type="button"
            className={`${btnGhostCls} px-3 py-2 text-sm`}
            disabled={busy}
            onClick={() => window.confirm('Xóa cấu hình kiểm thử của kho này?') && void save(null)}
          >
            Xóa cấu hình
          </button>
        ) : (
          <button type="button" className={`${btnGhostCls} px-3 py-2 text-sm`} onClick={() => setD(null)}>
            Hủy
          </button>
        )}
      </div>
    </form>
  );
}
