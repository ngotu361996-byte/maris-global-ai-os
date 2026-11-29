'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  LICENSE_LIMIT_LABEL,
  LICENSE_MODULE_LABEL,
  LICENSE_MODULES,
  LICENSE_PLANS,
  type IssuedLicense,
  type LicenseIssuer,
  type LicenseLimits,
  type LicenseModule,
} from '@maris/contracts';
import { when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

type PlanKey = keyof typeof LICENSE_PLANS;
const LIMIT_KEYS = Object.keys(LICENSE_LIMIT_LABEL) as (keyof LicenseLimits)[];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Copy({ text, label = 'Chép' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className={btnGhostCls}
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? 'Đã chép' : label}
    </button>
  );
}

function IssueForm({ onIssued }: { onIssued: (l: IssuedLicense) => void }) {
  const [customer, setCustomer] = useState('');
  const [plan, setPlan] = useState<PlanKey>('starter');
  const [limits, setLimits] = useState<Record<keyof LicenseLimits, string>>(() => toText(LICENSE_PLANS.starter.limits));
  const [modules, setModules] = useState<LicenseModule[]>([...LICENSE_PLANS.starter.modules]);
  const [months, setMonths] = useState('12');
  const [installationId, setInstallationId] = useState('');
  const [online, setOnline] = useState(true);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toText(l: LicenseLimits): Record<keyof LicenseLimits, string> {
    return Object.fromEntries(LIMIT_KEYS.map((k) => [k, l[k] === null ? '' : String(l[k])])) as Record<keyof LicenseLimits, string>;
  }
  const pick = (p: PlanKey) => {
    setPlan(p);
    setLimits(toText(LICENSE_PLANS[p].limits));
    setModules([...LICENSE_PLANS[p].modules]);
  };
  const submit = () => {
    const id = installationId.trim();
    if (id && !UUID.test(id)) return setError('Mã bản cài không đúng định dạng');
    const m = Number(months);
    setBusy(true);
    setError(null);
    api<IssuedLicense>('/license/issued', {
      method: 'POST',
      body: JSON.stringify({
        customer,
        plan,
        expiresAt: months.trim() && m > 0 ? new Date(Date.now() + m * 30.4375 * 86_400_000).toISOString() : null,
        installationId: id || null,
        limits: Object.fromEntries(LIMIT_KEYS.map((k) => [k, limits[k].trim() === '' ? null : Number(limits[k])])),
        modules,
        online,
        note,
      }),
    })
      .then((l) => {
        onIssued(l);
        setCustomer('');
        setInstallationId('');
        setNote('');
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
      .finally(() => setBusy(false));
  };

  return (
    <div className="grid gap-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">
          Khách hàng
          <input className={inputCls} maxLength={200} value={customer} onChange={(e) => setCustomer(e.target.value)} />
        </label>
        <label className="grid gap-1">
          Gói
          <select className={inputCls} value={plan} onChange={(e) => pick(e.target.value as PlanKey)}>
            {(Object.keys(LICENSE_PLANS) as PlanKey[]).map((p) => (
              <option key={p} value={p}>
                {LICENSE_PLANS[p].label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Thời hạn (tháng, để trống là không thời hạn)
          <input className={inputCls} inputMode="numeric" value={months} onChange={(e) => setMonths(e.target.value)} />
        </label>
        <label className="grid gap-1">
          Mã bản cài của khách (để trống: gắn với bản cài kích hoạt đầu tiên)
          <input className={`${inputCls} font-mono`} value={installationId} onChange={(e) => setInstallationId(e.target.value)} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" />
        </label>
      </div>
      <fieldset className="grid gap-2 rounded border border-line p-3">
        <legend className="px-1 text-xs text-muted">Giới hạn (để trống là không giới hạn)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {LIMIT_KEYS.map((k) => (
            <label key={k} className="grid gap-1">
              {LICENSE_LIMIT_LABEL[k]}
              <input className={inputCls} inputMode="decimal" value={limits[k]} onChange={(e) => setLimits({ ...limits, [k]: e.target.value })} />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="grid gap-1 rounded border border-line p-3">
        <legend className="px-1 text-xs text-muted">Module</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {LICENSE_MODULES.map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="checkbox" checked={modules.includes(m)} onChange={(e) => setModules(e.target.checked ? [...modules, m] : modules.filter((x) => x !== m))} />
              {LICENSE_MODULE_LABEL[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} />
        Kiểm tra trực tuyến mỗi ngày (cho phép thu hồi và xem mức dùng của khách)
      </label>
      <label className="grid gap-1">
        Ghi chú nội bộ
        <input className={inputCls} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      {error && <Notice kind="error">{error}</Notice>}
      <div>
        <button className={btnCls} disabled={busy || !customer.trim() || !modules.length} onClick={submit}>
          {busy ? 'Đang cấp…' : 'Cấp và ký bản quyền'}
        </button>
      </div>
    </div>
  );
}

function IssuedRow({ l, onChanged }: { l: IssuedLicense; onChanged: (l: IssuedLicense) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = l.payload;
  return (
    <li className="grid gap-2 py-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{l.customer}</span>
        <span className="text-xs text-muted">{LICENSE_PLANS[l.plan as PlanKey]?.label ?? l.plan}</span>
        <span
          className="rounded px-1.5 py-0.5 text-xs font-medium"
          style={{ color: l.status === 'revoked' ? 'var(--danger)' : 'var(--series-3)', border: `1px solid ${l.status === 'revoked' ? 'var(--danger)' : 'var(--series-3)'}` }}
        >
          {l.status === 'revoked' ? 'Đã thu hồi' : 'Đang cấp'}
        </span>
        <span className="text-xs text-muted">
          {when(p.startsAt)} → {p.expiresAt ? when(p.expiresAt) : 'không thời hạn'} · {p.checkUrl ? 'trực tuyến' : 'ngoại tuyến'} · {l.createdByName}
        </span>
      </div>
      <p className="text-xs text-muted [overflow-wrap:anywhere]">
        Bản cài: {p.installationId ? <code>{p.installationId}</code> : 'bản cài kích hoạt đầu tiên'}
        {l.installations.length > 0 && <> · đã thấy {l.installations.map((i) => <code key={i.id} className="mr-1">{i.id.slice(0, 8)}</code>)}</>}
        {l.lastCheckAt && <> · kiểm tra gần nhất {when(l.lastCheckAt)}</>}
        {l.lastUsage && (
          <>
            {' '}
            · dùng {l.lastUsage.users} người, {l.lastUsage.devices} thiết bị, {l.lastUsage.aiUsdThisMonth} USD AI, {l.lastUsage.storageGb} GB
          </>
        )}
      </p>
      {l.status === 'revoked' && (
        <p className="text-xs text-danger">
          Thu hồi {l.revokedAt ? when(l.revokedAt) : ''}: {l.revokeReason}
          {!p.checkUrl && ' (bản quyền ngoại tuyến: bản cài của khách chỉ biết khi được kích hoạt lại)'}
        </p>
      )}
      <details className="rounded border border-line">
        <summary className="cursor-pointer px-2 py-1 text-xs">Nội dung bản quyền để gửi khách</summary>
        <div className="grid gap-2 border-t border-line p-2">
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all bg-bg p-2 text-xs">{l.text}</pre>
          <div>
            <Copy text={l.text} label="Chép bản quyền" />
          </div>
        </div>
      </details>
      {l.status === 'issued' && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-0 flex-1 gap-1 text-xs">
            Lý do thu hồi
            <input className={inputCls} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <button
            className={`${btnGhostCls} px-3 py-2 text-sm text-danger`}
            disabled={busy || !reason.trim()}
            onClick={() => {
              if (!window.confirm(`Thu hồi bản quyền của ${l.customer}? Bản cài của khách bị khóa ở lần kiểm tra kế tiếp.`)) return;
              setBusy(true);
              api<IssuedLicense>(`/license/issued/${l.id}/revoke`, { method: 'POST', body: JSON.stringify({ reason }) })
                .then((r) => {
                  setError(null);
                  onChanged(r);
                })
                .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
                .finally(() => setBusy(false));
            }}
          >
            {busy ? 'Đang thu hồi…' : 'Thu hồi'}
          </button>
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </li>
  );
}

/** Cấp bản quyền (spec Part 35): the system owner signs licenses for the installs of customers. */
export default function LicenseIssuePage() {
  const me = useMe();
  const [issuer, setIssuer] = useState<LicenseIssuer | null>(null);
  const [list, setList] = useState<IssuedLicense[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<IssuedLicense | null>(null);
  const load = useCallback(() => {
    api<LicenseIssuer>('/license/issuer')
      .then((k) => {
        setIssuer(k);
        return api<IssuedLicense[]>('/license/issued').then(setList);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  if (!me) return null;
  const replace = (l: IssuedLicense) => setList((xs) => (xs ? [l, ...xs.filter((x) => x.id !== l.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [l]));

  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/license" className="text-muted underline">
          Bản quyền
        </Link>
      </p>
      <h1 className="mb-1 text-xl font-semibold">Cấp bản quyền</h1>
      <p className="mb-4 text-sm text-muted">
        Bản quyền là một văn bản được ký bằng khóa riêng của bản cài này. Bản cài của khách chỉ tin khóa công khai được khai báo lúc cài đặt, nên không ai sửa được giới hạn hay thời hạn.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {issuer && (
        <>
          <Panel title="Khóa ký bản quyền">
            <div className="grid gap-2 text-sm [overflow-wrap:anywhere]">
              <p>
                Ed25519, dấu vân tay <code>{issuer.fingerprint}</code>, tạo {when(issuer.createdAt)}. Khóa riêng được mã hóa trong kho bí mật và không rời máy chủ.
              </p>
              <p>Khi cài MARIS cho khách, đặt dòng sau vào tệp .env của bản cài đó:</p>
              <pre className="overflow-auto whitespace-pre-wrap break-all rounded bg-bg p-2 text-xs">MARIS_LICENSE_PUBLIC_KEYS={issuer.publicKey}</pre>
              <div>
                <Copy text={`MARIS_LICENSE_PUBLIC_KEYS=${issuer.publicKey}`} label="Chép dòng cấu hình" />
              </div>
            </div>
          </Panel>
          <Panel title="Cấp bản quyền mới">
            <IssueForm
              onIssued={(l) => {
                setFresh(l);
                replace(l);
              }}
            />
            {fresh && (
              <div className="mt-3">
                <Notice kind="ok">Đã cấp bản quyền cho {fresh.customer}. Mở mục của khách bên dưới để chép nội dung và gửi cho họ.</Notice>
              </div>
            )}
          </Panel>
          <Panel title="Đã cấp">
            {!list ? (
              <p className="text-sm text-muted">Đang tải…</p>
            ) : !list.length ? (
              <p className="text-sm text-muted">Chưa cấp bản quyền nào.</p>
            ) : (
              <ul className="divide-y divide-line">
                {list.map((l) => (
                  <IssuedRow key={l.id} l={l} onChanged={replace} />
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </Shell>
  );
}
