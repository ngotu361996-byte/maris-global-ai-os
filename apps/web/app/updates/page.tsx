'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  UPDATE_CHANNEL_LABEL,
  UPDATE_CHANNELS,
  UPDATE_DOWNLOAD_STATUS_LABEL,
  type UpdateChannel,
  type UpdateDownload,
  type UpdateStatus,
} from '@maris/contracts';
import { when } from '@/components/finance';
import { Badge, label, ManifestDetails, size } from '@/components/Updates';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api, apiDownload } from '@/lib/api';
import { useMe } from '@/lib/useMe';

function DownloadRow({ d, onChanged }: { d: UpdateDownload; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = d.manifest;
  const act = (path: string) => {
    setBusy(true);
    setError(null);
    api(path, { method: 'POST' })
      .then(onChanged)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
      .finally(() => setBusy(false));
  };
  return (
    <li className="grid gap-2 py-3 text-sm [&>*]:min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{label(m.component, m.name)}</span>
        <span className="font-mono">{m.version}</span>
        <Badge ok={d.status !== 'failed'}>{UPDATE_DOWNLOAD_STATUS_LABEL[d.status]}</Badge>
        {d.rollback && <span className="text-xs text-danger">Quay về bản trước</span>}
        <span className="text-xs text-muted">
          tải {when(d.downloadedAt)}
          {d.previousVersion && ` · đang dùng ${d.previousVersion}`}
          {d.readyAt && ` · chuẩn bị bởi ${d.readyByName}, ${when(d.readyAt)}`}
          {d.installedAt && ` · cài ${when(d.installedAt)}`}
        </span>
      </div>
      {d.error && <p className="text-xs text-danger">{d.error}</p>}
      {d.status !== 'failed' && (
        <div className="flex flex-wrap gap-2">
          {d.status === 'verified' && (
            <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy} onClick={() => act(`/updates/downloads/${d.id}/ready`)}>
              {busy ? 'Đang kiểm tra…' : 'Chuẩn bị cài'}
            </button>
          )}
          <button className={`${btnGhostCls} px-3 py-2 text-sm`} onClick={() => void apiDownload(`/updates/downloads/${d.id}/file`).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))}>
            Tải tệp đã xác minh
          </button>
          {d.status === 'ready' && m.component !== 'server' && (
            <button className={`${btnGhostCls} px-3 py-2 text-sm`} disabled={busy} onClick={() => act(`/updates/downloads/${d.id}/installed`)}>
              Đã cài xong
            </button>
          )}
        </div>
      )}
      {d.status === 'ready' && m.component === 'server' && (
        <p className="text-xs text-muted">
          Trên máy chủ cài bằng gói Docker, chạy <code>maris.sh update</code>: lệnh kiểm lại checksum, sao lưu, cài bản này và tự quay về bản cũ nếu lỗi. MARIS tự nhận ra khi máy chủ chạy {m.version}.
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </li>
  );
}

/** Cập nhật phần mềm (spec Part 37): what this install runs and what its Release Server offers. */
export default function UpdatesPage() {
  const me = useMe();
  const [s, setS] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<UpdateStatus>('/updates')
      .then(setS)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);
  if (!me) return null;
  const run = (what: string, p: Promise<unknown>) => {
    setBusy(what);
    setError(null);
    p.then(load)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi'))
      .finally(() => setBusy(null));
  };
  const save = (channel: UpdateChannel, autoDownload: boolean) =>
    run('settings', api<UpdateStatus>('/updates/settings', { method: 'PUT', body: JSON.stringify({ channel, autoDownload }) }));
  const working = s ? s.busy.aiTasks + s.busy.workflowRuns + s.busy.workerJobs + s.busy.devTasks : 0;

  return (
    <Shell me={me}>
      <h1 className="mb-1 text-xl font-semibold">Cập nhật phần mềm</h1>
      <p className="mb-4 text-sm text-muted">
        Bản cài chỉ nhận gói cập nhật có chữ ký của bên cấp bản quyền và đúng checksum. Cài đặt luôn là bước của người quản trị, và không làm khi đang có công việc quan trọng chạy.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {!s ? (
        <p className="text-sm text-muted">Đang tải…</p>
      ) : (
        <>
          <Panel title="Bản cài này">
            <div className="grid gap-2 text-sm">
              <ul className="grid gap-1">
                {Object.entries(s.installed).map(([k, v]) => {
                  const [c, n] = k.split(':');
                  return (
                    <li key={k}>
                      {label(c!, n!)}: <span className="font-mono">{v}</span>
                    </li>
                  );
                })}
              </ul>
              {s.mode === 'unmanaged' && (
                <p className="text-muted">
                  Đây là bản cài của chủ hệ thống: nơi phát hành cập nhật cho các bản cài khác. Bản cài này cập nhật bằng mã nguồn (git pull), hoặc <code>maris.sh update</code> nếu cài bằng gói Docker.{' '}
                  <Link href="/updates/publish" className="text-accent underline">
                    Mở Release Server
                  </Link>
                </p>
              )}
              {s.mode === 'none' && <p className="text-muted">Cần một bản quyền trực tuyến còn hiệu lực: máy chủ cập nhật là bên đã cấp bản quyền.</p>}
              {s.mode === 'client' && (
                <p className="text-muted [overflow-wrap:anywhere]">
                  Máy chủ cập nhật: <code>{s.feedUrl}</code>
                </p>
              )}
              {working > 0 && (
                <p className="text-danger">
                  Đang chạy: {s.busy.aiTasks} việc AI, {s.busy.workflowRuns} workflow, {s.busy.workerJobs} việc của Worker, {s.busy.devTasks} việc lập trình. Chờ xong rồi mới chuẩn bị cài.
                </p>
              )}
            </div>
          </Panel>

          {s.mode === 'client' && (
            <Panel title="Kênh và kiểm tra">
              <div className="grid gap-3 text-sm">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="grid gap-1">
                    Kênh
                    <select className={inputCls} value={s.channel} disabled={!!busy} onChange={(e) => save(e.target.value as UpdateChannel, s.autoDownload)}>
                      {UPDATE_CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {UPDATE_CHANNEL_LABEL[c]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 pb-2">
                    <input type="checkbox" checked={s.autoDownload} disabled={!!busy} onChange={(e) => save(s.channel, e.target.checked)} />
                    Tự tải và xác minh bản mới (không tự cài)
                  </label>
                  <button className={btnCls} disabled={!!busy} onClick={() => run('check', api('/updates/check', { method: 'POST' }))}>
                    {busy === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra cập nhật'}
                  </button>
                </div>
                {s.lastCheck && (
                  <p className={s.lastCheck.ok ? 'text-muted' : 'text-danger'}>
                    Kiểm tra lúc {when(s.lastCheck.at)}: {s.lastCheck.ok ? 'thành công' : s.lastCheck.message}
                  </p>
                )}
              </div>
            </Panel>
          )}

          {s.mode === 'client' && (
            <Panel title="Bản cập nhật có sẵn">
              {!s.offers.length ? (
                <p className="text-sm text-muted">Không có bản mới cho kênh này.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {s.offers.map((o) => {
                    const have = s.downloads.find((d) => d.packageId === o.manifest.id && d.status !== 'failed');
                    return (
                      <li key={o.manifest.id} className="grid gap-2 py-3 text-sm [&>*]:min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold">{label(o.manifest.component, o.manifest.name)}</span>
                          <span className="font-mono">{o.manifest.version}</span>
                          <span className="text-xs text-muted">{UPDATE_CHANNEL_LABEL[o.manifest.channel]}</span>
                          <Badge ok={o.verified}>{o.verified ? 'Chữ ký hợp lệ' : 'Chữ ký KHÔNG hợp lệ'}</Badge>
                          {o.rollback && <span className="text-xs text-danger">Bản đang dùng đã bị rút: quay về bản này</span>}
                          <span className="text-xs text-muted">
                            {o.manifest.publisherName} · {when(o.manifest.publishedAt)} · {size(o.manifest.size)}
                          </span>
                        </div>
                        <ManifestDetails m={o.manifest} sbom={o.sbom} />
                        <div>
                          {have ? (
                            <span className="text-xs text-muted">Đã tải ({UPDATE_DOWNLOAD_STATUS_LABEL[have.status]})</span>
                          ) : (
                            <button
                              className={`${btnGhostCls} px-3 py-2 text-sm`}
                              disabled={!!busy || !o.verified}
                              onClick={() => run(o.manifest.id, api(`/updates/offers/${o.manifest.id}/download`, { method: 'POST' }))}
                            >
                              {busy === o.manifest.id ? 'Đang tải…' : 'Tải và xác minh'}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>
          )}

          {s.downloads.length > 0 && (
            <Panel title="Gói đã tải">
              <ul className="divide-y divide-line">
                {s.downloads.map((d) => (
                  <DownloadRow key={d.id} d={d} onChanged={load} />
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </Shell>
  );
}
