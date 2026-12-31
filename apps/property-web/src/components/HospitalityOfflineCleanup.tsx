'use client';

import { useEffect, useRef } from 'react';
import { clearOfflineHospitalityCache } from '@nexestate/pos-ui';
import { useAuth } from '@/context/auth-context';

export function HospitalityOfflineCleanup() {
  const { user, organizationId } = useAuth();
  const identityRef = useRef<{ userId: string | null; orgId: string | null }>({
    userId: null,
    orgId: null,
  });

  useEffect(() => {
    const next = {
      userId: user?.id ?? null,
      orgId: organizationId ?? null,
    };
    const previous = identityRef.current;
    const userChanged = Boolean(
      previous.userId && previous.userId !== next.userId,
    );
    const orgChanged = Boolean(
      previous.orgId && next.orgId && previous.orgId !== next.orgId,
    );
    if (userChanged || orgChanged) {
      void clearOfflineHospitalityCache();
    }
    identityRef.current = next;
  }, [user?.id, organizationId]);

  useEffect(() => {
    const clear = () => {
      void clearOfflineHospitalityCache();
    };
    window.addEventListener('auth:unauthorized', clear);
    return () => window.removeEventListener('auth:unauthorized', clear);
  }, []);

  return null;
}
