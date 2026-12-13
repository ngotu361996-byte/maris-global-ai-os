'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  B2B_ENTITY_LABEL,
  B2B_PARTNER_ROLE_LABEL,
  B2B_STATUS_LABEL,
  type PartnerCompanyResponse,
  type PartnerMembershipResponse,
} from '@maris/contracts';
import { btnGhostCls, Notice, Panel } from '@/components/ui';
import { api, ApiRequestError, session } from '@/lib/api';

const COMPANY_KEY = 'maris.partner.company';
const STATUS_TEXT: Record<string, string> = {
  submitted: 'MARIS đã nhận hồ sơ và sẽ xác minh giấy tờ.',
  verifying: 'MARIS đang xác minh giấy tờ của doanh nghiệp.',
  approved: 'Doanh nghiệp đã được duyệt. Bảng giá và đặt hàng sẽ mở ở giai đoạn tiếp theo.',
  rejected: 'Hồ sơ không được duyệt.',
  suspended: 'Quyền đối tác đang tạm ngưng.',
};

/** The partner portal (B2B Sprint B1): the companies of the signed-in person and their status. */
export default function PartnerPage() {
  const router = useRouter();
  const [list, setList] = useState<PartnerMembershipResponse[] | null>(null);
  const [company, setCompany] = useState<PartnerCompanyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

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
          {company.members && (
            <Panel title="Người trong doanh nghiệp">
              <ul className="space-y-1 text-sm">
                {company.members.map((m) => (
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
        </>
      )}
    </main>
  );
}
