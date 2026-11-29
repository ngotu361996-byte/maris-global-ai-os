'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  UPDATE_CHANNEL_LABEL,
  UPDATE_CHANNELS,
  UPDATE_COMPONENT_LABEL,
  UPDATE_COMPONENTS,
  UPDATE_STATUS_LABEL,
  type DevRelease,
  type SbomComponent,
  type UpdateChannel,
  type UpdateComponent,
  type UpdateInstallation,
  type UpdatePackage,
} from '@maris/contracts';
import { when } from '@/components/finance';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { Badge, label, ManifestDetails, size } from '@/components/Updates';
import { api, uploadTo } from '@/lib/api';
import { useMe } from '@/lib/useMe';

/** "name@version licence" per line. */
function parseSbom(text: string): SbomComponent[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [spec = '', license] = l.split(/\s+/);
      const at = spec.lastIndexOf('@');
      return at > 0 ? { name: spec.slice(0, at), version: spec.slice(at + 1), license: license ?? null } : { name: spec, version: '0.0.0', license: license ?? null };
    });
}

function NewPackage({ releases, onCreated }: { releases: DevRelease[]; onCreated: (p: UpdatePackage) => void }) {
  const [source, setSource] = useState<'release' | 'file'>(releases.length ? 'release' : 'file');
  const [releaseId, setReleaseId] = useState(releases[0]?.id ?? '');
  const [component, setComponent] = useState<UpdateComponent>('server');
  const [name, setName] = useState('');
  const [version, setVersion] = useState('');
  const [channel, setChannel] = useState<UpdateChannel>('stable');
  const [changelog, setChangelog] = useState('');
  const [minServer, setMinServer] = useState('');
  const [fromVersion, setFromVersion] = useState('');
  const [migrationPlan, setMigrationPlan] = useState('');
  const [rollbackPlan, setRollbackPlan] = useState('Cài lại bản trước từ trang Cập nhật phần mềm; dữ liệu giữ nguyên.');
  const [testReport, setTestReport] = useState('');
  const [sbom, setSbom] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fromRelease = source === 'release';
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      let p = await api<UpdatePackage>('/updates/packages', {
        method: 'POST',
        body: JSON.stringify({
          component: fromRelease ? 'server' : component,
          ...(name.trim() && !fromRelease ? { name: name.trim() } : {}),
          ...(version.trim() ? { version: version.trim() } : {}),
          channel,
          changelog,
          compatibility: { minServerVersion: minServer.trim() || null, fromVersion: fromVersion.trim() || null, notes: '' },
          migrationPlan,
          rollbackPlan,
          testReport,
          sbom: parseSbom(sbom),
          ...(fromRelease ? { fromReleaseId: releaseId } : {}),
        }),
      });
      if (!fromRelease && file) p = await uploadTo<UpdatePackage>(`/updates/packages/${p.id}/file`, file);
      onCreated(p);
      setVersion('');
      setChangelog('');
      setFile(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-3 text-sm">
      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2">
          <input type="radio" checked={fromRelease} disabled={!releases.length} onChange={() => setSource('release')} />
          Gói máy chủ từ bản phát hành trong Release Manager
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={!fromRelease} onChange={() => setSource('file')} />
          Tải tệp gói lên
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {fromRelease ? (
          <label className="grid gap-1 sm:col-span-2">
            Bản phát hành
            <select className={inputCls} value={releaseId} onChange={(e) => setReleaseId(e.target.value)}>
              {releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.version} · {r.repoName} · {r.upgradeTitle}
                </option>
              ))}
            </select>
            <span className="text-xs text-muted">MARIS đóng gói mã nguồn đúng commit đó, lấy ghi chú phát hành, kết quả kiểm tra và danh mục thành phần từ package.json.</span>
          </label>
        ) : (
          <>
            <label className="grid gap-1">
              Thành phần
              <select className={inputCls} value={component} onChange={(e) => setComponent(e.target.value as UpdateComponent)}>
                {UPDATE_COMPONENTS.map((c) => (
                  <option key={c} value={c}>
                    {UPDATE_COMPONENT_LABEL[c]}
                  </option>
                ))}
              </select>
            </label>
            {(component === 'plugin' || component === 'skill') && (
              <label className="grid gap-1">
                Tên gói
                <input className={`${inputCls} font-mono`} value={name} onChange={(e) => setName(e.target.value)} placeholder="viet-bai-facebook" />
              </label>
            )}
            <label className="grid gap-1">
              Tệp gói
              <input className={inputCls} type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </label>
          </>
        )}
        <label className="grid gap-1">
          Phiên bản (X.Y.Z){fromRelease && ', để trống: theo thẻ phát hành'}
          <input className={`${inputCls} font-mono`} value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.2.0" />
        </label>
        <label className="grid gap-1">
          Kênh
          <select className={inputCls} value={channel} onChange={(e) => setChannel(e.target.value as UpdateChannel)}>
            {UPDATE_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {UPDATE_CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          Cần máy chủ từ phiên bản
          <input className={`${inputCls} font-mono`} value={minServer} onChange={(e) => setMinServer(e.target.value)} placeholder="để trống: mọi bản" />
        </label>
        <label className="grid gap-1">
          Chỉ nâng từ phiên bản
          <input className={`${inputCls} font-mono`} value={fromVersion} onChange={(e) => setFromVersion(e.target.value)} placeholder="để trống: mọi bản" />
        </label>
      </div>
      <label className="grid gap-1">
        Nhật ký thay đổi{fromRelease && ' (để trống: theo ghi chú phát hành)'}
        <textarea className={`${inputCls} h-20`} value={changelog} onChange={(e) => setChangelog(e.target.value)} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">
          Phương án migration database
          <textarea className={`${inputCls} h-16`} value={migrationPlan} onChange={(e) => setMigrationPlan(e.target.value)} placeholder="Không có migration / migration 0039 chỉ thêm bảng" />
        </label>
        <label className="grid gap-1">
          Phương án hoàn tác
          <textarea className={`${inputCls} h-16`} value={rollbackPlan} onChange={(e) => setRollbackPlan(e.target.value)} />
        </label>
        <label className="grid gap-1">
          Báo cáo kiểm thử{fromRelease && ' (để trống: theo bản phát hành)'}
          <textarea className={`${inputCls} h-16`} value={testReport} onChange={(e) => setTestReport(e.target.value)} />
        </label>
        <label className="grid gap-1">
          SBOM, mỗi dòng “tên@phiên-bản giấy-phép”{fromRelease && ' (để trống: tự lập)'}
          <textarea className={`${inputCls} h-16 font-mono text-xs`} value={sbom} onChange={(e) => setSbom(e.target.value)} placeholder="ffmpeg@7.1 LGPL-2.1" />
        </label>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      <div>
        <button className={btnCls} disabled={busy || (fromRelease && !releaseId)} onClick={() => void submit()}>
          {busy ? 'Đang tạo…' : 'Tạo bản nháp'}
        </button>
      </div>
    </div>
  );
}

function PackageRow({ p, installs, onChanged }: { p: UpdatePackage; installs: UpdateInstallation[]; onChanged: (p: UpdatePackage | null) => void }) {
  const [percent, setPercent] = useState(String(p.rolloutPercent));
  const [canary, setCanary] = useState<string[]>(p.canary);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const call = (path: string, body?: unknown, method = 'POST') => {
    setBusy(true);
    setError(null);
    api<UpdatePackage | undefined>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
      .then((r) => onChanged(r ?? null))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
      .finally(() => setBusy(false));
  };
  const rollout = { rolloutPercent: Math.max(0, Math.min(100, Number(percent) || 0)), canary };
  return (
    <li className="grid gap-2 py-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{label(p.component, p.name)}</span>
        <span className="font-mono">{p.version}</span>
        <span className="text-xs text-muted">{UPDATE_CHANNEL_LABEL[p.channel]}</span>
        <Badge ok={p.status !== 'withdrawn'}>{UPDATE_STATUS_LABEL[p.status]}</Badge>
        {p.status === 'published' && (
          <span className="text-xs text-muted">
            {p.paused ? 'tạm dừng' : `${p.rolloutPercent}% bản cài`}
            {p.canary.length > 0 && ` + ${p.canary.length} canary`} · đã cấp cho {p.offered} · đang chạy {p.installed}
          </span>
        )}
        <span className="text-xs text-muted">
          {p.releaseVersion && `từ ${p.releaseVersion} · `}
          {p.file ? `${p.file.name}, ${size(p.file.size)}` : 'chưa có tệp'} · {p.createdByName} · {when(p.createdAt)}
        </span>
      </div>
      {p.status === 'withdrawn' && (
        <p className="text-xs text-danger">
          Rút {p.withdrawnAt ? when(p.withdrawnAt) : ''}: {p.withdrawReason}. Bản cài đang dùng bản này được mời quay về bản trước.
        </p>
      )}
      {p.manifest && p.signature ? (
        <>
          <p className="text-xs text-muted [overflow-wrap:anywhere]">
            Đã ký Ed25519 bằng khóa bản quyền <code>{p.keyFingerprint}</code>
          </p>
          <ManifestDetails m={p.manifest} sbom={p.sbom} />
        </>
      ) : (
        p.blockers.length > 0 && (
          <ul className="list-inside list-disc text-xs text-danger">
            {p.blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )
      )}
      {p.status !== 'withdrawn' && (
        <div className="grid gap-2 rounded border border-line p-2">
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-xs">
              Phát hành cho (% bản cài)
              <input className={`${inputCls} w-24`} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value)} />
            </label>
            {installs.length > 0 && (
              <fieldset className="grid gap-1 text-xs">
                <legend>Canary (nhận trước)</legend>
                {installs.map((i) => (
                  <label key={i.installationId} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={canary.includes(i.installationId)}
                      onChange={(e) => setCanary(e.target.checked ? [...canary, i.installationId] : canary.filter((x) => x !== i.installationId))}
                    />
                    {i.customer || i.installationId.slice(0, 8)}
                  </label>
                ))}
              </fieldset>
            )}
            {p.status === 'draft' ? (
              <>
                <button className={btnCls} disabled={busy || p.blockers.length > 0} onClick={() => call(`/updates/packages/${p.id}/publish`, rollout)}>
                  Ký và phát hành
                </button>
                <button
                  className={`${btnGhostCls} px-3 py-2 text-sm text-danger`}
                  disabled={busy}
                  onClick={() => window.confirm('Xóa bản nháp này?') && call(`/updates/packages/${p.id}`, undefined, 'DELETE')}
                >
                  Xóa nháp
                </button>
              </>
            ) : (
              <>
                <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy} onClick={() => call(`/updates/packages/${p.id}/rollout`, { ...rollout, paused: false })}>
                  Lưu phạm vi
                </button>
                <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy} onClick={() => call(`/updates/packages/${p.id}/rollout`, { ...rollout, paused: !p.paused })}>
                  {p.paused ? 'Tiếp tục phát hành' : 'Tạm dừng'}
                </button>
              </>
            )}
          </div>
          {p.status === 'published' && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="grid min-w-0 flex-1 gap-1 text-xs">
                Lý do rút bản này
                <input className={inputCls} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <button
                className={`${btnGhostCls} px-3 py-2 text-sm text-danger`}
                disabled={busy || !reason.trim()}
                onClick={() => window.confirm(`Rút ${p.version}? Bản cài đang dùng sẽ được mời quay về bản trước.`) && call(`/updates/packages/${p.id}/withdraw`, { reason })}
              >
                Rút bản (hoàn tác)
              </button>
            </div>
          )}
        </div>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </li>
  );
}

/** Release Server (spec Part 37): signed update packages for the installs this owner licensed. */
export default function ReleaseServerPage() {
  const me = useMe();
  const [list, setList] = useState<UpdatePackage[] | null>(null);
  const [installs, setInstalls] = useState<UpdateInstallation[]>([]);
  const [releases, setReleases] = useState<DevRelease[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<UpdatePackage[]>('/updates/packages')
      .then(setList)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
    api<UpdateInstallation[]>('/updates/installations')
      .then(setInstalls)
      .catch(() => undefined);
    api<DevRelease[]>('/dev/releases')
      .then((r) => setReleases(r.filter((x) => x.status === 'released')))
      .catch(() => setReleases([]));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  if (!me) return null;
  return (
    <Shell me={me}>
      <p className="mb-1 text-sm">
        <Link href="/updates" className="text-muted underline">
          Cập nhật phần mềm
        </Link>
      </p>
      <h1 className="mb-1 text-xl font-semibold">Release Server</h1>
      <p className="mb-4 text-sm text-muted">
        Gói cập nhật được ký bằng khóa bản quyền của bản cài này, nên bản cài của khách tin được mà không cần cấu hình thêm. Phát hành cho canary trước, rồi tăng dần phần trăm; rút một bản thì các bản cài đang dùng được mời quay về bản trước.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {list && releases && (
        <>
          <Panel title="Tạo gói cập nhật">
            <NewPackage releases={releases} onCreated={() => load()} />
          </Panel>
          <Panel title="Gói cập nhật">
            {!list.length ? (
              <p className="text-sm text-muted">Chưa có gói nào.</p>
            ) : (
              <ul className="divide-y divide-line">
                {list.map((p) => (
                  <PackageRow key={`${p.id}-${p.status}-${p.rolloutPercent}-${p.paused}`} p={p} installs={installs} onChanged={() => load()} />
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Bản cài của khách">
            {!installs.length ? (
              <p className="text-sm text-muted">Chưa bản cài nào hỏi cập nhật.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {installs.map((i) => (
                  <li key={i.installationId} className="grid gap-1 py-2 [overflow-wrap:anywhere]">
                    <span>
                      <span className="font-semibold">{i.customer || 'Không rõ'}</span> · <code>{i.installationId}</code> · {UPDATE_CHANNEL_LABEL[i.channel]} · hỏi lần cuối {when(i.lastSeen)}
                    </span>
                    <span className="text-xs text-muted">
                      {Object.entries(i.versions)
                        .map(([k, v]) => `${label(k.split(':')[0]!, k.split(':')[1]!)} ${v}`)
                        .join(' · ') || 'chưa báo phiên bản'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </Shell>
  );
}
