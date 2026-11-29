'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LICENSE_STATE_LABEL, type LicenseState, type LicenseStatus } from '@maris/contracts';
import { api } from '@/lib/api';

export function licenseStateColor(s: LicenseState): string {
  if (s === 'active' || s === 'unmanaged') return 'var(--series-3)';
  if (s === 'expiring' || s === 'grace') return 'var(--series-2)';
  return 'var(--danger)';
}

/** A line above every page when the license needs attention (spec Part 35). */
export function LicenseBanner({ enabled }: { enabled: boolean }) {
  const [s, setS] = useState<LicenseStatus | null>(null);
  useEffect(() => {
    if (!enabled) return;
    api<LicenseStatus>('/license')
      .then(setS)
      .catch(() => undefined);
  }, [enabled]);
  if (!s || s.state === 'unmanaged' || s.state === 'active') return null;
  const color = licenseStateColor(s.state);
  const detail =
    s.state === 'expiring'
      ? `còn ${s.daysLeft} ngày.`
      : s.state === 'grace'
        ? `còn ${7 + (s.daysLeft ?? 0)} ngày trước khi các module bị khóa.`
        : 'Chỉ các chức năng quản lý bản cài còn dùng được.';
  return (
    <div role="status" className="mb-4 rounded-md p-3 text-sm" style={{ border: `1px solid ${color}`, color }}>
      Bản quyền: {LICENSE_STATE_LABEL[s.state]}, {detail}{' '}
      <Link href="/license" className="underline">
        Xem bản quyền
      </Link>
    </div>
  );
}
