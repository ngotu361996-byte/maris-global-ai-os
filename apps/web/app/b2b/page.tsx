'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  B2B_ENTITY_LABEL,
  B2B_PARTNER_ROLE_LABEL,
  B2B_STATUS_LABEL,
  B2B_STATUSES,
  B2B_VERIFICATION_KINDS,
  B2B_VERIFICATION_LABEL,
  type B2bCompanyDetail,
  type B2bCompanyResponse,
  type B2bCompanyStatus,
  type B2bDecision,
  type PortalSettingsResponse,
} from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api, ApiRequestError } from '@/lib/api';
import { useMe } from '@/lib/useMe';

const time = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });

const STATUS_CLS: Record<B2bCompanyStatus, string> = {
  submitted: 'border-sky-500 text-sky-400',
  verifying: 'border-amber-500 text-amber-400',
  approved: 'border-green-600 text-green-500',
  rejected: 'border-line text-muted',
  suspended: 'border-danger text-danger',
};

function StatusBadge({ s }: { s: B2bCompanyStatus }) {
  return (
    <span className={`whitespace-nowrap rounded border px-1.5 py-0.5 text-xs ${STATUS_CLS[s]}`}>
      {B2B_STATUS_LABEL[s]}
    </span>
  );
}

const DECISIONS: Record<B2bCompanyStatus, { action: B2bDecision; label: string }[]> = {
  submitted: [{ action: 'reject', label: 'Từ chối' }],
  verifying: [
    { action: 'approve', label: 'Duyệt' },
    { action: 'reject', label: 'Từ chối' },
  ],
  approved: [{ action: 'suspend', label: 'Tạm ngưng' }],
  suspended: [{ action: 'reinstate', label: 'Mở lại' }],
  rejected: [],
};

/** B2B partners, staff side (Sprint B1): registration link, list, paper checks and approval. */
export default function B2bPage() {
  const me = useMe();
  const [portal, setPortal] = useState<PortalSettingsResponse | null>(null);
  const [list, setList] = useState<B2bCompanyResponse[]>([]);
  const [status, setStatus] = useState<B2bCompanyStatus | ''>('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<B2bCompanyDetail | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định');

  const load = useCallback(async () => {
    try {
      const p = await api<PortalSettingsResponse>('/b2b/portal');
      setPortal(p);
      if (!p.enabled) return;
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (q.trim()) params.set('q', q.trim());
      setList(await api<B2bCompanyResponse[]>(`/b2b/companies?${params}`));
    } catch (e) {
      fail(e);
    }
  }, [status, q]);

  useEffect(() => {
    if (me) void load();
  }, [me, load]);

  const show = async (id: string) => {
    setError(null);
    setNote('');
    try {
      setOpen(await api<B2bCompanyDetail>(`/b2b/companies/${id}`));
    } catch (e) {
      fail(e);
    }
  };

  const act = async (path: string, body: unknown, done: string) => {
    if (!open) return;
    setError(null);
    setOk(null);
    try {
      setOpen(
        await api<B2bCompanyDetail>(`/b2b/companies/${open.id}/${path}`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      );
      setOk(done);
      void load();
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === 'B2B_CONFLICT') void show(open.id);
      fail(e);
    }
  };

  const setOpenReg = async (registrationOpen: boolean, rotate = false) => {
    setError(null);
    try {
      setPortal(
        await api<PortalSettingsResponse>(rotate ? '/b2b/portal/rotate-key' : '/b2b/portal', {
          method: rotate ? 'POST' : 'PUT',
          body: JSON.stringify({ registrationOpen }),
        }),
      );
    } catch (e) {
      fail(e);
    }
  };

  const addCheck = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void act(
      'verifications',
      { kind: f.kind, result: f.result, note: f.note ?? '' },
      'Đã ghi kết quả xác minh',
    );
    e.currentTarget.reset();
  };

  const addLocation = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    void act(
      'locations',
      {
        name: f.name,
        country: f.country,
        region: f.region || undefined,
        address: f.address || undefined,
      },
      'Đã thêm chi nhánh',
    );
    e.currentTarget.reset();
  };

  if (!me) return null;
  const link =
    portal?.portalKey && typeof window !== 'undefined'
      ? `${window.location.origin}/partner/register#${portal.portalKey}`
      : null;

  return (
    <Shell me={me}>
      <h1 className="mb-1 text-lg font-semibold">Đối tác B2B</h1>
      <p className="mb-4 text-sm text-muted">
        Đại lý, nhà phân phối, đối tác độc quyền, affiliate và khách OEM của MARIS LURE. Bản DEMO:
        chưa có bảng giá, đơn hàng hay công nợ thật.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      {portal && !portal.enabled && (
        <Notice kind="info">
          Chức năng B2B chưa bật trên bản cài này. Đặt B2B_ENABLED=true trong .env (chỉ trên bản
          DEMO) rồi khởi động lại API.
        </Notice>
      )}

      {portal?.enabled && (
        <>
          <Panel title="Đường dẫn đăng ký đối tác">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>{portal.registrationOpen ? 'Đang mở' : 'Đang đóng'}</span>
              <button
                className={btnGhostCls}
                onClick={() => void setOpenReg(!portal.registrationOpen)}
              >
                {portal.registrationOpen ? 'Đóng đăng ký' : 'Mở đăng ký'}
              </button>
              {portal.portalKey && (
                <button
                  className={btnGhostCls}
                  onClick={() => void setOpenReg(portal.registrationOpen, true)}
                >
                  Đổi đường dẫn (đường dẫn cũ hết dùng được)
                </button>
              )}
            </div>
            {link && portal.registrationOpen && (
              <p className="mt-2 break-all rounded border border-line bg-bg p-2 font-mono text-xs">
                {link}
              </p>
            )}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <Panel title={`Danh sách đối tác (${list.length})`}>
              <div className="mb-3 flex flex-wrap gap-2">
                <select
                  className={`${inputCls} w-auto`}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as B2bCompanyStatus | '')}
                >
                  <option value="">Mọi trạng thái</option>
                  {B2B_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {B2B_STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
                <input
                  className={`${inputCls} min-w-0 flex-1`}
                  placeholder="Tìm tên, mã số thuế"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <ul className="divide-y divide-line">
                {list.map((c) => (
                  <li key={c.id}>
                    <button
                      className={`w-full py-2 text-left text-sm ${open?.id === c.id ? 'text-accent' : ''}`}
                      onClick={() => void show(c.id)}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{c.tradeName ?? c.legalName}</span>
                        <StatusBadge s={c.status} />
                      </span>
                      <span className="text-xs text-muted">
                        {B2B_ENTITY_LABEL[c.entityType]} · {c.country} · {time(c.createdAt)}
                      </span>
                    </button>
                  </li>
                ))}
                {!list.length && <li className="py-2 text-sm text-muted">Chưa có đối tác nào.</li>}
              </ul>
            </Panel>

            {open && (
              <Panel title={open.tradeName ?? open.legalName}>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                  <StatusBadge s={open.status} />
                  <span>{B2B_ENTITY_LABEL[open.entityType]}</span>
                  <span className="text-muted">
                    {open.legalName} · {open.country} {open.taxId ? `· MST ${open.taxId}` : ''}
                  </span>
                </div>
                {open.statusNote && (
                  <p className="mb-3 text-sm text-muted">Ghi chú gửi đối tác: {open.statusNote}</p>
                )}

                <div className="mb-4 rounded border border-line p-3">
                  <h3 className="mb-2 text-sm font-semibold">Xét duyệt</h3>
                  {open.missingVerifications.length > 0 && (
                    <p className="mb-2 text-xs text-amber-400">
                      Cần xác minh đạt trước khi duyệt:{' '}
                      {open.missingVerifications.map((k) => B2B_VERIFICATION_LABEL[k]).join(', ')}
                    </p>
                  )}
                  <input
                    className={`${inputCls} mb-2`}
                    placeholder="Ghi chú gửi đối tác (tùy chọn)"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={1000}
                  />
                  <div className="flex flex-wrap gap-2">
                    {open.status === 'submitted' && (
                      <button
                        className={btnCls}
                        onClick={() =>
                          void act('review', { version: open.version }, 'Đã chuyển sang xác minh')
                        }
                      >
                        Chuyển sang xác minh
                      </button>
                    )}
                    {DECISIONS[open.status].map((d) => (
                      <button
                        key={d.action}
                        className={
                          d.action === 'approve' || d.action === 'reinstate' ? btnCls : btnGhostCls
                        }
                        disabled={d.action === 'approve' && open.missingVerifications.length > 0}
                        onClick={() =>
                          void act(
                            'decision',
                            { action: d.action, version: open.version, note: note || undefined },
                            `Đã ${d.label.toLowerCase()}`,
                          )
                        }
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <h3 className="mb-2 text-sm font-semibold">Xác minh giấy tờ</h3>
                <ul className="mb-2 space-y-1 text-sm">
                  {open.verifications.map((v) => (
                    <li key={v.id}>
                      <span className={v.result === 'passed' ? 'text-green-500' : 'text-danger'}>
                        {v.result === 'passed' ? '✓' : '✕'}
                      </span>{' '}
                      {B2B_VERIFICATION_LABEL[v.kind]}{' '}
                      <span className="text-xs text-muted">{time(v.checkedAt)}</span>{' '}
                      {v.note && <span className="text-muted">· {v.note}</span>}
                    </li>
                  ))}
                  {!open.verifications.length && (
                    <li className="text-muted">Chưa có lần xác minh nào.</li>
                  )}
                </ul>
                {open.status !== 'rejected' && (
                  <form onSubmit={addCheck} className="mb-4 flex flex-wrap gap-2">
                    <select name="kind" className={`${inputCls} w-auto`}>
                      {B2B_VERIFICATION_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {B2B_VERIFICATION_LABEL[k]}
                        </option>
                      ))}
                    </select>
                    <select name="result" className={`${inputCls} w-auto`}>
                      <option value="passed">Đạt</option>
                      <option value="failed">Không đạt</option>
                    </select>
                    <input
                      name="note"
                      className={`${inputCls} min-w-0 flex-1`}
                      placeholder="Ghi chú (số giấy phép, nơi kiểm tra…)"
                      maxLength={1000}
                    />
                    <button className={btnGhostCls}>Ghi</button>
                  </form>
                )}

                <h3 className="mb-2 text-sm font-semibold">Chi nhánh</h3>
                <ul className="mb-2 space-y-1 text-sm">
                  {open.locations.map((l) => (
                    <li key={l.id}>
                      {l.name}{' '}
                      {l.isDefault && <span className="text-xs text-muted">(mặc định)</span>}{' '}
                      <span className="text-muted">
                        · {[l.region, l.country].filter(Boolean).join(', ')}{' '}
                        {l.address ? `· ${l.address}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                {open.status !== 'rejected' && (
                  <form onSubmit={addLocation} className="mb-4 grid gap-2 sm:grid-cols-4">
                    <input
                      name="name"
                      required
                      className={inputCls}
                      placeholder="Tên chi nhánh"
                      maxLength={200}
                    />
                    <input
                      name="country"
                      required
                      className={inputCls}
                      placeholder="Quốc gia (VN, US)"
                      maxLength={2}
                    />
                    <input
                      name="region"
                      className={inputCls}
                      placeholder="Tỉnh / bang"
                      maxLength={200}
                    />
                    <button className={btnGhostCls}>Thêm chi nhánh</button>
                  </form>
                )}

                <h3 className="mb-2 text-sm font-semibold">Người của đối tác</h3>
                <ul className="space-y-1 text-sm">
                  {open.members.map((m) => (
                    <li key={m.userId}>
                      {m.displayName}{' '}
                      <span className="text-muted">
                        · {m.email} · {B2B_PARTNER_ROLE_LABEL[m.role]}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </>
      )}
    </Shell>
  );
}
