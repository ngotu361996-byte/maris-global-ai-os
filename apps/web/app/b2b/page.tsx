'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  B2B_DOCUMENT_LABEL,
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
  type B2bTierResponse,
  type PortalSettingsResponse,
} from '@maris/contracts';
import { Shell } from '@/components/Shell';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api, apiDownload, ApiRequestError } from '@/lib/api';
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

const money = (n: number, cur?: string) => `${n.toLocaleString('vi-VN')} ${cur ?? ''}`.trim();

/**
 * B2B partners, staff side: registration link, list, paper checks and approval (Sprint B1);
 * partners' papers, dealer tiers and each partner's tier (Sprint B2).
 */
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
  const [tiers, setTiers] = useState<B2bTierResponse[]>([]);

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
      setTiers(await api<B2bTierResponse[]>('/b2b/tiers'));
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
      { kind: f.kind, result: f.result, note: f.note ?? '', documentId: f.documentId || undefined },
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

  const tierCall = async (path: string, method: string, body?: unknown, done?: string) => {
    setError(null);
    setOk(null);
    try {
      setTiers(
        await api<B2bTierResponse[]>(path, {
          method,
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
      if (done) setOk(done);
    } catch (e) {
      fail(e);
    }
  };

  const addTier = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const rules: Record<string, unknown> = {};
    if (f.minAnnualRevenue) rules.minAnnualRevenue = Number(f.minAnnualRevenue);
    if (f.minAnnualRevenue) rules.currency = f.currency;
    void tierCall(
      '/b2b/tiers',
      'POST',
      { key: f.key, name: f.name, rank: Number(f.rank || 0), rules },
      'Đã thêm hạng',
    );
    e.currentTarget.reset();
  };

  const download = async (docId: string) => {
    if (!open) return;
    setError(null);
    try {
      await apiDownload(`/b2b/companies/${open.id}/documents/${docId}`);
    } catch (e) {
      fail(e);
    }
  };

  if (!me) return null;
  const activeTiers = tiers.filter((t) => !t.archived);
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
                        {B2B_ENTITY_LABEL[c.entityType]} · {c.country}
                        {c.tierName ? ` · ${c.tierName}` : ''} · {time(c.createdAt)}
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

                <div className="mb-4 rounded border border-line p-3">
                  <h3 className="mb-2 text-sm font-semibold">Hạng đại lý</h3>
                  <p className="mb-2 text-sm">
                    Hiện tại: {open.tierName ?? <span className="text-muted">chưa xếp hạng</span>}
                  </p>
                  {open.status === 'approved' || open.status === 'suspended' ? (
                    <form
                      className="flex flex-wrap gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = String(new FormData(e.currentTarget).get('tierId') ?? '');
                        void act(
                          'tier',
                          { tierId: v || null, version: open.version, note: note || undefined },
                          'Đã đổi hạng đại lý',
                        );
                      }}
                    >
                      <select
                        name="tierId"
                        className={`${inputCls} w-auto`}
                        defaultValue={open.tierId ?? ''}
                        key={open.tierId ?? 'none'}
                      >
                        <option value="">Không xếp hạng</option>
                        {activeTiers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      <button className={btnGhostCls}>Lưu hạng</button>
                    </form>
                  ) : (
                    <p className="text-xs text-muted">Xếp hạng sau khi đối tác được duyệt.</p>
                  )}
                </div>

                <h3 className="mb-2 text-sm font-semibold">Giấy tờ đối tác gửi</h3>
                <ul className="mb-4 space-y-1 text-sm">
                  {open.documents.map((d) => (
                    <li key={d.id} className="flex flex-wrap items-center gap-2">
                      <span>
                        {B2B_DOCUMENT_LABEL[d.kind]}: {d.name}{' '}
                        <span className="text-xs text-muted">
                          · {d.uploadedByName} · {time(d.createdAt)}
                        </span>
                      </span>
                      <button className={btnGhostCls} onClick={() => void download(d.id)}>
                        Tải về
                      </button>
                    </li>
                  ))}
                  {!open.documents.length && (
                    <li className="text-muted">Đối tác chưa gửi giấy tờ nào.</li>
                  )}
                </ul>

                <h3 className="mb-2 text-sm font-semibold">Xác minh giấy tờ</h3>
                <ul className="mb-2 space-y-1 text-sm">
                  {open.verifications.map((v) => (
                    <li key={v.id}>
                      <span className={v.result === 'passed' ? 'text-green-500' : 'text-danger'}>
                        {v.result === 'passed' ? '✓' : '✕'}
                      </span>{' '}
                      {B2B_VERIFICATION_LABEL[v.kind]}{' '}
                      <span className="text-xs text-muted">{time(v.checkedAt)}</span>{' '}
                      {v.note && <span className="text-muted">· {v.note}</span>}{' '}
                      {v.documentId && (
                        <span className="text-xs text-muted">
                          · theo tệp {open.documents.find((d) => d.id === v.documentId)?.name ?? ''}
                        </span>
                      )}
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
                    {open.documents.length > 0 && (
                      <select name="documentId" className={`${inputCls} w-auto`} defaultValue="">
                        <option value="">Không gắn tệp</option>
                        {open.documents.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    )}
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

          <Panel title={`Hạng đại lý (${activeTiers.length})`}>
            <p className="mb-2 text-xs text-muted">
              Hạng chỉ là tên, thứ bậc và điều kiện tham khảo. Chưa gắn bảng giá (giai đoạn sau,
              không LIVE). Đổi hạng một đối tác cần quyền duyệt.
            </p>
            {!tiers.length && (
              <button
                className={`${btnCls} mb-3`}
                onClick={() =>
                  void tierCall(
                    '/b2b/tiers/defaults',
                    'POST',
                    undefined,
                    'Đã thêm các hạng mặc định',
                  )
                }
              >
                Thêm hạng mặc định (Bạc, Vàng, Kim cương…)
              </button>
            )}
            <table className="mb-3 w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1">Hạng</th>
                  <th>Mã</th>
                  <th>Bậc</th>
                  <th>Doanh số năm tối thiểu</th>
                  <th>Đối tác</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {tiers.map((t) => (
                  <tr key={t.id} className={t.archived ? 'text-muted' : ''}>
                    <td className="py-1">
                      {t.name} {t.archived && <span className="text-xs">(ngừng dùng)</span>}
                    </td>
                    <td className="font-mono text-xs">{t.key}</td>
                    <td>{t.rank}</td>
                    <td>
                      {t.rules.minAnnualRevenue !== undefined
                        ? money(t.rules.minAnnualRevenue, t.rules.currency)
                        : '—'}
                    </td>
                    <td>{t.companies}</td>
                    <td className="text-right">
                      <button
                        className={btnGhostCls}
                        onClick={() =>
                          void tierCall(
                            `/b2b/tiers/${t.id}`,
                            'PATCH',
                            { archived: !t.archived },
                            t.archived ? 'Đã dùng lại hạng' : 'Đã ngừng dùng hạng',
                          )
                        }
                      >
                        {t.archived ? 'Dùng lại' : 'Ngừng dùng'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <form onSubmit={addTier} className="grid gap-2 sm:grid-cols-6">
              <input
                name="name"
                required
                maxLength={80}
                className={`${inputCls} sm:col-span-2`}
                placeholder="Tên hạng"
              />
              <input
                name="key"
                required
                pattern="[a-z][a-z0-9_]{1,39}"
                className={inputCls}
                placeholder="Mã (vd us_pro)"
              />
              <input
                name="rank"
                type="number"
                min={0}
                max={1000}
                className={inputCls}
                placeholder="Bậc"
              />
              <input
                name="minAnnualRevenue"
                type="number"
                min={0}
                className={inputCls}
                placeholder="Doanh số năm"
              />
              <div className="flex gap-2">
                <select name="currency" className={`${inputCls} w-auto`} defaultValue="VND">
                  <option>VND</option>
                  <option>USD</option>
                </select>
                <button className={btnGhostCls}>Thêm</button>
              </div>
            </form>
          </Panel>
        </>
      )}
    </Shell>
  );
}
