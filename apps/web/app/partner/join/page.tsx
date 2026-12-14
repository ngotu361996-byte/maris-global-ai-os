'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { B2B_PARTNER_ROLE_LABEL, type PartnerInvitePreview } from '@maris/contracts';
import { btnCls, inputCls, Notice } from '@/components/ui';
import { api, ApiRequestError, session } from '@/lib/api';

/**
 * Accepting an invitation into a partner company (B2B Sprint B2). The token travels in the URL
 * fragment, which browsers never send to any server or put in logs.
 */
export default function PartnerJoinPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [invite, setInvite] = useState<PartnerInvitePreview | null>(null);
  const [needSignIn, setNeedSignIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const t = window.location.hash.slice(1);
    setToken(t);
    if (!t) return;
    api<PartnerInvitePreview>('/partner/invites/preview', {
      method: 'POST',
      body: JSON.stringify({ token: t }),
    })
      .then(setInvite)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setError(null);
    try {
      await api('/partner/invites/accept', {
        method: 'POST',
        body: JSON.stringify({
          token,
          displayName: f.get('displayName') || undefined,
          password: f.get('password') || undefined,
        }),
      });
      session.clear();
      setDone(true);
      setTimeout(() => router.replace('/partner'), 800);
    } catch (err) {
      if (err instanceof ApiRequestError && err.code === 'SIGN_IN_REQUIRED') setNeedSignIn(true);
      setError(err instanceof Error ? err.message : 'Lỗi không xác định');
    }
  }

  const askAccount = invite && !invite.hasAccount;
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-3 rounded-xl border border-line bg-panel p-6"
      >
        <h1 className="text-lg font-semibold text-accent">Tham gia cổng đối tác MARIS LURE</h1>
        {!token && <Notice kind="error">Đường dẫn thiếu mã lời mời.</Notice>}
        {invite && (
          <p className="text-sm">
            <b>{invite.companyName}</b> mời <b>{invite.email}</b> với vai trò{' '}
            <b>{B2B_PARTNER_ROLE_LABEL[invite.role]}</b>.
          </p>
        )}
        {done && <Notice kind="ok">Đã tham gia doanh nghiệp. Đang chuyển trang…</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
        {askAccount && (
          <>
            <p className="text-sm text-muted">Tạo tài khoản: đặt tên và mật khẩu (từ 12 ký tự).</p>
            <input name="displayName" placeholder="Tên hiển thị" className={inputCls} required />
            <input
              name="password"
              type="password"
              minLength={12}
              placeholder="Mật khẩu"
              className={inputCls}
              autoComplete="new-password"
              required
            />
          </>
        )}
        {(needSignIn || (invite && invite.hasAccount)) && (
          <p className="text-sm">
            Email này đã có tài khoản.{' '}
            <a href="/login" className="text-accent underline">
              Đăng nhập
            </a>{' '}
            bằng email đó (nếu chưa), rồi mở lại đường dẫn này và bấm Tham gia.
          </p>
        )}
        <button disabled={!invite || done} className={`${btnCls} w-full`}>
          Tham gia
        </button>
      </form>
    </main>
  );
}
