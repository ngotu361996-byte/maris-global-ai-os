'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { B2B_ENTITY_LABEL, B2B_ENTITY_TYPES, type PartnerRegisterResponse } from '@maris/contracts';
import { btnCls, inputCls, Notice } from '@/components/ui';
import { api } from '@/lib/api';

/**
 * Public partner registration (B2B M04). The link key travels in the URL fragment, which browsers
 * never send to a server or put in logs.
 */
export default function PartnerRegisterPage() {
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<PartnerRegisterResponse | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setKey(window.location.hash.slice(1)), []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (f.password !== f.password2) return setError('Hai lần nhập mật khẩu không giống nhau');
    setError(null);
    setBusy(true);
    const opt = (v?: string) => (v && v.trim() ? v.trim() : undefined);
    try {
      setDone(
        await api<PartnerRegisterResponse>('/partner/register', {
          method: 'POST',
          body: JSON.stringify({
            portalKey: key,
            company: {
              legalName: f.legalName,
              tradeName: opt(f.tradeName),
              country: f.country,
              taxId: opt(f.taxId),
              entityType: f.entityType,
              website: opt(f.website),
              phone: opt(f.phone),
              email: opt(f.companyEmail),
              address: opt(f.address),
            },
            firstLocation: {
              name: f.locationName,
              country: f.country,
              region: opt(f.region),
              address: opt(f.address),
            },
            owner: { displayName: f.displayName, email: f.email, password: f.password },
          }),
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi không xác định');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-start justify-center p-4 sm:items-center">
      <div className="w-full max-w-2xl rounded-xl border border-line bg-panel p-4 sm:p-6">
        <h1 className="text-lg font-semibold text-accent">Đăng ký đối tác MARIS LURE</h1>
        <p className="mb-4 text-sm text-muted">
          Đại lý, nhà phân phối và khách OEM ngành câu lure nước mặn. Hồ sơ được MARIS xác minh
          trước khi mở quyền.
        </p>
        {!key && (
          <Notice kind="error">
            Đường dẫn thiếu mã đăng ký. Hãy dùng đúng đường dẫn MARIS gửi cho bạn.
          </Notice>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        {done ? (
          <div className="space-y-3 text-sm">
            <Notice kind="ok">Đã gửi hồ sơ tới {done.tenantName}. Trạng thái: chờ xác minh.</Notice>
            <p>
              Bạn có thể{' '}
              <a href="/login" className="text-accent underline">
                đăng nhập
              </a>{' '}
              bằng email vừa đăng ký để xem trạng thái hồ sơ.
            </p>
          </div>
        ) : (
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            <h2 className="text-sm font-semibold sm:col-span-2">Doanh nghiệp</h2>
            <input
              name="legalName"
              required
              maxLength={200}
              placeholder="Tên pháp lý *"
              className={inputCls}
            />
            <input
              name="tradeName"
              maxLength={200}
              placeholder="Tên cửa hàng / thương hiệu"
              className={inputCls}
            />
            <select name="entityType" className={inputCls} defaultValue="dealer">
              {B2B_ENTITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {B2B_ENTITY_LABEL[t]}
                </option>
              ))}
            </select>
            <select name="country" className={inputCls} defaultValue="VN">
              <option value="VN">Việt Nam</option>
              <option value="US">Hoa Kỳ</option>
            </select>
            <input
              name="taxId"
              maxLength={50}
              placeholder="Mã số thuế / EIN"
              className={inputCls}
            />
            <input name="website" maxLength={300} placeholder="Website" className={inputCls} />
            <input name="phone" maxLength={40} placeholder="Điện thoại" className={inputCls} />
            <input
              name="companyEmail"
              type="email"
              maxLength={254}
              placeholder="Email doanh nghiệp"
              className={inputCls}
            />
            <h2 className="text-sm font-semibold sm:col-span-2">Cửa hàng / chi nhánh đầu tiên</h2>
            <input
              name="locationName"
              required
              maxLength={200}
              placeholder="Tên chi nhánh *"
              className={inputCls}
            />
            <input
              name="region"
              maxLength={200}
              placeholder="Tỉnh / thành phố / bang"
              className={inputCls}
            />
            <input
              name="address"
              maxLength={500}
              placeholder="Địa chỉ"
              className={`${inputCls} sm:col-span-2`}
            />
            <h2 className="text-sm font-semibold sm:col-span-2">Người đại diện (chủ tài khoản)</h2>
            <input
              name="displayName"
              required
              maxLength={120}
              placeholder="Họ tên *"
              className={inputCls}
            />
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              placeholder="Email đăng nhập *"
              className={inputCls}
              autoComplete="username"
            />
            <input
              name="password"
              type="password"
              required
              minLength={12}
              placeholder="Mật khẩu (từ 12 ký tự) *"
              className={inputCls}
              autoComplete="new-password"
            />
            <input
              name="password2"
              type="password"
              required
              minLength={12}
              placeholder="Nhập lại mật khẩu *"
              className={inputCls}
              autoComplete="new-password"
            />
            <button disabled={!key || busy} className={`${btnCls} sm:col-span-2`}>
              {busy ? 'Đang gửi…' : 'Gửi hồ sơ đăng ký'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
