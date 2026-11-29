'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  LICENSE_LIMIT_LABEL,
  LICENSE_MODULE_LABEL,
  LICENSE_MODULES,
  LICENSE_STATE_LABEL,
  type LicenseLimits,
  type LicenseStatus,
  type LicenseUsage,
} from '@maris/contracts';
import { when } from '@/components/finance';
import { licenseStateColor } from '@/components/License';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const USAGE_KEY: Record<keyof LicenseLimits, keyof LicenseUsage> = { users: 'users', devices: 'devices', aiUsdPerMonth: 'aiUsdThisMonth', storageGb: 'storageGb' };

function LimitRow({ k, limit, used }: { k: keyof LicenseLimits; limit: number | null; used: number }) {
  const pct = limit === null ? 0 : limit === 0 ? 100 : Math.min(100, (used / limit) * 100);
  const over = limit !== null && used >= limit;
  return (
    <li className="grid gap-1 py-2 text-sm">
      <div className="flex flex-wrap justify-between gap-2">
        <span>{LICENSE_LIMIT_LABEL[k]}</span>
        <span className={over ? 'text-danger' : 'text-muted'}>
          {used} / {limit === null ? 'không giới hạn' : limit}
        </span>
      </div>
      {limit !== null && (
        <div className="h-1.5 overflow-hidden rounded bg-bg" aria-hidden>
          <div className="h-full" style={{ width: `${pct}%`, background: over ? 'var(--danger)' : 'var(--accent)' }} />
        </div>
      )}
    </li>
  );
}

/**
 * Bản quyền (spec Part 35): the install's license, what it opens, and its use against the limits.
 * The system owner's own install has no trusted key and needs none.
 */
export default function LicensePage() {
  const me = useMe();
  const [s, setS] = useState<LicenseStatus | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const load = useCallback(() => {
    api<LicenseStatus>('/license')
      .then(setS)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  if (!me) return null;

  const run = (what: string, p: Promise<LicenseStatus>, done: string) => {
    setBusy(what);
    setError(null);
    setOk(null);
    p.then((r) => {
      setS(r);
      setOk(done);
      setText('');
    })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
      .finally(() => setBusy(null));
  };
  const lic = s?.license;
  const managed = s && s.state !== 'unmanaged';

  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Bản quyền</h1>
      <p className="mb-4 text-sm text-muted">
        Bản quyền quyết định module nào mở và giới hạn người dùng, thiết bị, chi phí AI, dung lượng của bản cài này. Quản lý thành viên, vai trò, nhật ký và Secret Vault luôn dùng được.
        {' '}
        <Link href="/license/issue" className="text-accent underline">
          Cấp bản quyền cho khách hàng
        </Link>
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      {!s ? (
        <p className="text-sm text-muted">Đang tải…</p>
      ) : (
        <>
          <Panel title="Trạng thái">
            <div className="grid gap-2 text-sm [overflow-wrap:anywhere]">
              <p>
                <span className="rounded px-1.5 py-0.5 text-xs font-medium" style={{ color: licenseStateColor(s.state), border: `1px solid ${licenseStateColor(s.state)}` }}>
                  {LICENSE_STATE_LABEL[s.state]}
                </span>
                {s.daysLeft !== null && (s.state === 'active' || s.state === 'expiring') && <span className="ml-2 text-muted">còn {s.daysLeft} ngày</span>}
                {s.state === 'grace' && <span className="ml-2 text-muted">còn {7 + (s.daysLeft ?? 0)} ngày gia hạn</span>}
              </p>
              <p>
                Mã bản cài: <code>{s.installationId}</code>{' '}
                <button
                  className={btnGhostCls}
                  onClick={() => {
                    void navigator.clipboard?.writeText(s.installationId).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    });
                  }}
                >
                  {copied ? 'Đã chép' : 'Chép'}
                </button>
              </p>
              <p className="text-xs text-muted">Gửi mã này cho bên cấp bản quyền nếu họ cần gắn bản quyền với đúng bản cài của bạn.</p>
              {lic && (
                <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted">Khách hàng</dt>
                  <dd>{lic.customer}</dd>
                  <dt className="text-muted">Gói</dt>
                  <dd>{lic.plan}</dd>
                  <dt className="text-muted">Bên cấp</dt>
                  <dd>
                    {lic.issuerName} (khóa <code>{lic.keyFingerprint}</code>)
                  </dd>
                  <dt className="text-muted">Hiệu lực</dt>
                  <dd>
                    {when(lic.startsAt)} → {lic.expiresAt ? when(lic.expiresAt) : 'không thời hạn'}
                  </dd>
                  <dt className="text-muted">Kích hoạt</dt>
                  <dd>
                    {lic.activatedByName}, {when(lic.activatedAt)}
                  </dd>
                  <dt className="text-muted">Kiểm tra trực tuyến</dt>
                  <dd>
                    {!lic.checkUrl
                      ? 'Bản quyền ngoại tuyến, không kiểm tra'
                      : s.lastCheck
                        ? `${when(s.lastCheck.at)}: ${s.lastCheck.ok ? 'hợp lệ' : s.lastCheck.message ?? 'không thành công'}`
                        : 'Chưa kiểm tra'}
                  </dd>
                </dl>
              )}
              {managed && lic && (
                <div className="flex flex-wrap gap-2">
                  {lic.checkUrl && (
                    <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={!!busy} onClick={() => run('refresh', api('/license/refresh', { method: 'POST' }), 'Đã kiểm tra với bên cấp.')}>
                      {busy === 'refresh' ? 'Đang kiểm tra…' : 'Kiểm tra ngay'}
                    </button>
                  )}
                  <button
                    className={`${btnGhostCls} px-3 py-2 text-sm text-danger`}
                    disabled={!!busy}
                    onClick={() => {
                      if (!window.confirm('Gỡ bản quyền? Bản cài sẽ chỉ còn các chức năng quản lý cho tới khi kích hoạt bản quyền khác.')) return;
                      run('remove', api('/license', { method: 'DELETE' }), 'Đã gỡ bản quyền.');
                    }}
                  >
                    Gỡ bản quyền
                  </button>
                </div>
              )}
            </div>
          </Panel>

          {managed && (
            <Panel title={lic ? 'Kích hoạt bản quyền khác' : 'Kích hoạt bản quyền'}>
              <div className="grid gap-2">
                <label className="grid gap-1 text-sm">
                  Dán nội dung bản quyền (bắt đầu bằng MARIS-LICENSE-1.)
                  <textarea className={`${inputCls} h-28 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
                </label>
                <div>
                  <button
                    className={btnCls}
                    disabled={!!busy || text.trim().length < 20}
                    onClick={() => run('activate', api('/license/activate', { method: 'POST', body: JSON.stringify({ license: text }) }), 'Đã kích hoạt bản quyền.')}
                  >
                    {busy === 'activate' ? 'Đang kích hoạt…' : 'Kích hoạt'}
                  </button>
                </div>
                <p className="text-xs text-muted">
                  Bản cài chỉ chấp nhận bản quyền ký bằng khóa đã khai báo khi cài đặt ({s.trustedKeys.length ? s.trustedKeys.map((k) => <code key={k} className="mr-1">{k}</code>) : 'chưa có'}).
                </p>
              </div>
            </Panel>
          )}

          <Panel title="Giới hạn và mức dùng">
            <ul className="divide-y divide-line">
              {(Object.keys(LICENSE_LIMIT_LABEL) as (keyof LicenseLimits)[]).map((k) => (
                <LimitRow key={k} k={k} limit={s.limits[k]} used={s.usage[USAGE_KEY[k]]} />
              ))}
            </ul>
          </Panel>

          <Panel title="Module">
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {LICENSE_MODULES.map((m) => {
                const on = s.modules.includes(m);
                return (
                  <li key={m} className={on ? '' : 'text-muted line-through'}>
                    {on ? '✓' : '✕'} {LICENSE_MODULE_LABEL[m]}
                  </li>
                );
              })}
            </ul>
          </Panel>
        </>
      )}
    </Shell>
  );
}
