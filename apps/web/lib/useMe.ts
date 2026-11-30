'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { MeResponse } from '@maris/contracts';
import { api, session } from './api';

/** Loads the signed-in user; sends to /login when there is no valid session. */
export function useMe(): MeResponse | null {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  useEffect(() => {
    api<MeResponse>('/auth/me')
      .then((m) => {
        // Keep the chosen tenant while the person is still a member of it; otherwise the first one.
        const chosen = session.tenant();
        if (m.memberships[0] && !m.memberships.some((x) => x.tenantId === chosen)) session.setTenant(m.memberships[0].tenantId);
        setMe(m);
      })
      .catch(() => {
        session.clear();
        router.replace('/login');
      });
  }, [router]);
  return me;
}
