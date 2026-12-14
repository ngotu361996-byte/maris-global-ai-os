'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  B2B_DOCUMENT_KINDS,
  B2B_DOCUMENT_LABEL,
  B2B_DOCUMENT_MAX_MB,
  B2B_ENTITY_LABEL,
  B2B_INVITE_ROLES,
  B2B_PARTNER_ROLE_LABEL,
  B2B_STATUS_LABEL,
  type B2bInviteCreated,
  type B2bInviteStatus,
  type PartnerCompanyResponse,
  type PartnerMembershipResponse,
} from '@maris/contracts';
import { btnCls, btnGhostCls, inputCls, Notice, Panel } from '@/components/ui';
import { api, ApiRequestError, session, uploadTo } from '@/lib/api';

const COMPANY_KEY = 'maris.partner.company';
const STATUS_TEXT: Record<string, string> = {
  submitted: 'MARIS đã nhận hồ sơ và sẽ xác minh giấy tờ.',
  verifying: 'MARIS đang xác minh giấy tờ của doanh nghiệp.',
  approved: 'Doanh nghiệp đã được duyệt. Bảng giá và đặt hàng sẽ mở ở giai đoạn tiếp theo.',
  rejected: 'Hồ sơ không được duyệt.',
  suspended: 'Quyền đối tác đang tạm ngưng.',
};

const INVITE_STATUS: Record<B2bInviteStatus, string> = {
  pending: 'Đang chờ',
  accepted: 'Đã nhận',
  revoked: 'Đã hủy',
  expired: 'Hết hạn',
};
const kb = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;

/**
 * The partner portal: the companies of the signed-in person and their status (Sprint B1); papers,
 * and for the Owner the people and invitations of the company (Sprint B2).
 */
export default function PartnerPage() {
  const router = useRouter();
  const [list, setList] = useState<PartnerMembershipResponse[] | null>(null);
  const [company, setCompany] = useState<PartnerCompanyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    api<PartnerMembershipResponse[]>('/partner/memberships')
      .then((l) => {
        setList(l);
        const saved = sessionStorage.getItem(COMPANY_KEY);
        const pick = l.find((m) => m.companyId === saved) ?? l[0];
        if (pick) void open(pick.companyId);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiRequestError && e.status === 401) router.replace('/login');
        else setError(e instanceof Error ? e.message : 'Lỗi không xác định');
      });
  }, [router]);

  const companyHeader = () => ({ 'X-Partner-Company-Id': company!.id });
  const run = async (fn: () => Promise<unknown>, done?: string) => {
    setError(null);
    setOk(null);
    setBusy(true);
    try {
      await fn();
      if (done) setOk(done);
      await open(company!.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định');
    } finally {
      setBusy(false);
    }
  };

  async function sendPaper(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const file = f.get('file');
    if (!(file instanceof File) || !file.size) return setError('Chọn tệp giấy tờ');
    await run(async () => {
      await uploadTo('/partner/documents', file, {
        ...companyHeader(),
        'X-Document-Kind': String(f.get('kind')),
      });
      form.reset();
    }, 'Đã gửi giấy tờ. MARIS sẽ xác minh.');
  }

  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    await run(async () => {
      const r = await api<B2bInviteCreated>('/partner/invites', {
        method: 'POST',
        headers: companyHeader(),
        body: JSON.stringify({ email: f.get('email'), role: f.get('role') }),
      });
      setLink(`${window.location.origin}/partner/join#${r.token}`);
      form.reset();
    });
  }

  async function open(companyId: string) {
    setError(null);
    sessionStorage.setItem(COMPANY_KEY, companyId);
    try {
      setCompany(
        await api<PartnerCompanyResponse>('/partner/company', {
          headers: { 'X-Partner-Company-Id': companyId },
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lỗi không xác định');
    }
  }

  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    session.clear();
    sessionStorage.removeItem(COMPANY_KEY);
    router.replace('/login');
  };

  return (
    <main className="mx-auto max-w-3xl p-4">
      <header className="mb-4 flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold text-accent">Cổng đối tác MARIS LURE</h1>
        <button className={btnGhostCls} onClick={() => void logout()}>
          Đăng xuất
        </button>
      </header>
      {error && <Notice kind="error">{error}</Notice>}
      {ok && <Notice kind="ok">{ok}</Notice>}
      {list && !list.length && (
        <Notice kind="info">Tài khoản này chưa thuộc doanh nghiệp đối tác nào.</Notice>
      )}
      {list && list.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {list.map((m) => (
            <button
              key={m.companyId}
              className={`${btnGhostCls} ${company?.id === m.companyId ? 'border-accent text-accent' : ''}`}
              onClick={() => void open(m.companyId)}
            >
              {m.tradeName ?? m.legalName}
            </button>
          ))}
        </div>
      )}
      {company && (
        <>
          <Panel title={company.tradeName ?? company.legalName}>
            <p className="mb-2 text-sm">
              <span className="rounded border border-line px-1.5 py-0.5 text-xs">
                {B2B_STATUS_LABEL[company.status]}
              </span>{' '}
              {STATUS_TEXT[company.status]}
            </p>
            {company.statusNote && (
              <p className="mb-2 text-sm text-muted">Lời nhắn của MARIS: {company.statusNote}</p>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted">Tên pháp lý</dt>
              <dd>{company.legalName}</dd>
              <dt className="text-muted">Loại đối tác</dt>
              <dd>{B2B_ENTITY_LABEL[company.entityType]}</dd>
              <dt className="text-muted">Quốc gia</dt>
              <dd>{company.country}</dd>
              {company.taxId && (
                <>
                  <dt className="text-muted">Mã số thuế</dt>
                  <dd>{company.taxId}</dd>
                </>
              )}
              <dt className="text-muted">Vai trò của bạn</dt>
              <dd>{B2B_PARTNER_ROLE_LABEL[company.role]}</dd>
              <dt className="text-muted">Hạng đại lý</dt>
              <dd>{company.tierName ?? <span className="text-muted">Chưa xếp hạng</span>}</dd>
            </dl>
          </Panel>
          <Panel title="Chi nhánh">
            <ul className="space-y-1 text-sm">
              {company.locations.map((l) => (
                <li key={l.id}>
                  {l.name} {l.isDefault && <span className="text-xs text-muted">(mặc định)</span>}{' '}
                  <span className="text-muted">
                    · {[l.address, l.region, l.country].filter(Boolean).join(', ')}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Giấy tờ doanh nghiệp">
            {company.documents.length ? (
              <ul className="mb-3 space-y-1 text-sm">
                {company.documents.map((d) => (
                  <li key={d.id}>
                    {B2B_DOCUMENT_LABEL[d.kind]}: {d.name}{' '}
                    <span className="text-muted">
                      · {kb(d.sizeBytes)} · {d.uploadedByName} ·{' '}
                      {new Date(d.createdAt).toLocaleDateString('vi-VN')}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm text-muted">
                Chưa có giấy tờ. MARIS cần Giấy phép kinh doanh và Giấy chứng nhận mã số thuế để
                duyệt.
              </p>
            )}
            {company.canUpload ? (
              <form
                onSubmit={(e) => void sendPaper(e)}
                className="flex flex-wrap items-center gap-2"
              >
                <select
                  name="kind"
                  className={`${inputCls} w-auto`}
                  defaultValue="business_license"
                >
                  {B2B_DOCUMENT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {B2B_DOCUMENT_LABEL[k]}
                    </option>
                  ))}
                </select>
                <input
                  name="file"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  className="text-sm"
                />
                <button className={btnCls} disabled={busy}>
                  Gửi giấy tờ
                </button>
                <p className="w-full text-xs text-muted">
                  PDF hoặc ảnh (PNG, JPG, WEBP), tối đa {B2B_DOCUMENT_MAX_MB} MB. Giấy tờ đã gửi
                  không xóa được; gửi bản mới nếu cần thay.
                </p>
              </form>
            ) : (
              <p className="text-xs text-muted">Chủ doanh nghiệp hoặc Kế toán gửi giấy tờ.</p>
            )}
          </Panel>
          {company.members && (
            <Panel title="Người trong doanh nghiệp">
              <ul className="space-y-1 text-sm">
                {company.members.map((m) => (
                  <li key={m.userId} className="flex flex-wrap items-center gap-2">
                    <span>
                      {m.displayName}{' '}
                      <span className="text-muted">
                        · {m.email} · {B2B_PARTNER_ROLE_LABEL[m.role]}
                      </span>
                    </span>
                    {m.role !== 'owner' && (
                      <button
                        className={btnGhostCls}
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`Gỡ ${m.displayName} khỏi doanh nghiệp?`) &&
                          void run(
                            () =>
                              api(`/partner/members/${m.userId}/remove`, {
                                method: 'POST',
                                headers: companyHeader(),
                              }),
                            'Đã gỡ người này khỏi doanh nghiệp.',
                          )
                        }
                      >
                        Gỡ
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {company.invites && (
            <Panel title="Mời người vào doanh nghiệp">
              {company.status === 'approved' ? (
                <form
                  onSubmit={(e) => void invite(e)}
                  className="mb-3 flex flex-wrap items-center gap-2"
                >
                  <input
                    name="email"
                    type="email"
                    required
                    placeholder="Email người được mời"
                    className={`${inputCls} w-64`}
                  />
                  <select name="role" className={`${inputCls} w-auto`} defaultValue="buyer">
                    {B2B_INVITE_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {B2B_PARTNER_ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                  <button className={btnCls} disabled={busy}>
                    Tạo lời mời
                  </button>
                </form>
              ) : (
                <p className="mb-3 text-sm text-muted">
                  Mời thêm người được sau khi doanh nghiệp được duyệt.
                </p>
              )}
              {link && (
                <div className="mb-3 rounded border border-accent p-2 text-sm">
                  <p className="mb-1">Gửi đường dẫn này cho người được mời (chỉ hiện một lần):</p>
                  <code className="block break-all text-xs">{link}</code>
                  <button
                    className={`${btnGhostCls} mt-2`}
                    onClick={() => void navigator.clipboard.writeText(link)}
                  >
                    Sao chép
                  </button>
                </div>
              )}
              {company.invites.length > 0 && (
                <ul className="space-y-1 text-sm">
                  {company.invites.map((i) => (
                    <li key={i.id} className="flex flex-wrap items-center gap-2">
                      <span>
                        {i.email}{' '}
                        <span className="text-muted">
                          · {B2B_PARTNER_ROLE_LABEL[i.role]} · {INVITE_STATUS[i.status]}
                        </span>
                      </span>
                      {i.status === 'pending' && (
                        <button
                          className={btnGhostCls}
                          disabled={busy}
                          onClick={() =>
                            void run(
                              () =>
                                api(`/partner/invites/${i.id}/revoke`, {
                                  method: 'POST',
                                  headers: companyHeader(),
                                }),
                              'Đã hủy lời mời.',
                            )
                          }
                        >
                          Hủy
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </>
      )}
    </main>
  );
}
