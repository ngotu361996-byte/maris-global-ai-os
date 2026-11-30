'use client';

import { useCallback, useEffect, useState } from 'react';
import type { AuditLogResponse, AuditVerifyResponse } from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, Notice, Panel } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const PAGE = 50;

/** M40: the tenant's audit log (newest first) and a check that its hash chain is unbroken. */
export default function AuditPage() {
  const me = useMe();
  const [rows, setRows] = useState<AuditLogResponse[]>([]);
  const [more, setMore] = useState(false);
  const [verify, setVerify] = useState<AuditVerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((beforeSeq?: number) => {
    api<AuditLogResponse[]>(`/audit-logs?limit=${PAGE}${beforeSeq ? `&beforeSeq=${beforeSeq}` : ''}`)
      .then((r) => {
        setRows((prev) => (beforeSeq ? [...prev, ...r] : r));
        setMore(r.length === PAGE);
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);

  async function check() {
    setError(null);
    try {
      setVerify(await api<AuditVerifyResponse>('/audit-logs/verify'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không kiểm tra được');
    }
  }

  if (!me) return <div className="p-8 text-sm text-muted">Đang tải…</div>;
  return (
    <Shell me={me}>
      <h1 className="mb-6 text-xl font-semibold">Nhật ký kiểm toán</h1>
      {error && <Notice kind="error">{error}</Notice>}
      <Panel title="Kiểm tra chuỗi nhật ký">
        <p className="mb-2 text-sm text-muted">Mỗi dòng nhật ký nối với dòng trước bằng mã băm; sửa hay xóa một dòng sẽ làm đứt chuỗi.</p>
        <button className={btnCls} onClick={check}>
          Kiểm tra
        </button>
        {verify && (
          <div className="mt-3">
            {verify.valid ? (
              <Notice kind="ok">Chuỗi nguyên vẹn: đã kiểm tra {verify.checked} dòng.</Notice>
            ) : (
              <Notice kind="error">Chuỗi bị đứt ở dòng số {verify.brokenAtSeq}. Báo ngay cho quản trị hệ thống.</Notice>
            )}
          </div>
        )}
      </Panel>
      <Panel title="Hoạt động gần đây">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted">
            <tr>
              <th className="py-1">#</th>
              <th>Thời gian</th>
              <th>Hành động</th>
              <th>Đối tượng</th>
              <th>Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-line align-top">
                <td className="py-1 pr-2 font-mono text-xs text-muted">{r.seq}</td>
                <td className="whitespace-nowrap pr-2">{new Date(r.createdAt).toLocaleString('vi-VN')}</td>
                <td className="pr-2 font-mono text-xs">{r.action}</td>
                <td className="pr-2 text-xs text-muted">{r.targetType ?? ''}</td>
                <td className="w-full max-w-0 font-mono text-xs text-muted">
                  <div className="truncate" title={JSON.stringify(r.metadata)}>
                    {JSON.stringify(r.metadata)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <div className="text-sm text-muted">Chưa có nhật ký.</div>}
        {more && (
          <button className={`${btnGhostCls} mt-3`} onClick={() => load(rows[rows.length - 1]?.seq)}>
            Xem thêm
          </button>
        )}
      </Panel>
    </Shell>
  );
}
