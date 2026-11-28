'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Shell } from '@/components/Shell';
import { Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';

/** TikTok for Business sends the person back here; the auth code and state go on to the API once. */
function Callback() {
  const me = useMe();
  const params = useSearchParams();
  const router = useRouter();
  const sent = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me || sent.current) return;
    sent.current = true;
    const authCode = params.get('auth_code') ?? params.get('code');
    const state = params.get('state') ?? '';
    // Take the code out of the address bar and browser history.
    window.history.replaceState(null, '', '/ads/tiktok/callback');
    if (!authCode) {
      setError('TikTok không trả về mã đăng nhập. Có thể bạn đã bấm Hủy hoặc không cho phép.');
      return;
    }
    api('/ads-multi/tiktok/oauth/callback', { method: 'POST', body: JSON.stringify({ authCode, state }) })
      .then(() => router.replace('/ads/all'))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lỗi không xác định'));
  }, [me, params, router]);

  if (!me) return <div className="p-8 text-sm text-muted">Đang tải…</div>;

  return (
    <Shell me={me}>
      <h1 className="mb-4 text-xl font-semibold">Kết nối TikTok Ads</h1>
      {error ? (
        <>
          <Notice kind="error">{error}</Notice>
          <Link href="/ads/all" className="text-accent underline">
            Quay lại Quảng cáo đa nền tảng
          </Link>
        </>
      ) : (
        <p className="text-sm text-muted">Đang hoàn tất kết nối TikTok for Business…</p>
      )}
    </Shell>
  );
}

export default function TiktokAdsCallbackPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-muted">Đang tải…</div>}>
      <Callback />
    </Suspense>
  );
}
