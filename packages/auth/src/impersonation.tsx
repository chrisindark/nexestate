'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  clearApiCache,
  endImpersonation,
  fetchActiveImpersonation,
  setImpersonationProvider,
  startImpersonation,
  type ActiveImpersonation,
} from '@nexestate/api-client';
import { useAuth } from './auth-context';

const STORAGE_KEY = 'nexestate.impersonation-id';

interface ImpersonationContextValue {
  impersonation: ActiveImpersonation | null;
  start: (subjectUserId: string, reason: string) => Promise<void>;
  end: () => Promise<void>;
}

const ImpersonationContext = createContext<ImpersonationContextValue | null>(null);

export function useImpersonation(): ImpersonationContextValue {
  const value = useContext(ImpersonationContext);
  if (!value) {
    throw new Error('useImpersonation must be used inside ImpersonationProvider.');
  }
  return value;
}

/**
 * Scoped view-as state. The admin keeps their own Supabase session; this only
 * controls the x-impersonation-id header the API uses to resolve the customer
 * workspace. A single-use id is kept in sessionStorage so a refresh survives.
 */
export function ImpersonationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { refreshProfile } = useAuth();
  const idRef = useRef<string | null>(null);
  const [impersonation, setImpersonation] = useState<ActiveImpersonation | null>(null);

  useEffect(() => {
    const stored =
      typeof window === 'undefined' ? null : window.sessionStorage.getItem(STORAGE_KEY);
    idRef.current = stored;
    setImpersonationProvider(() => idRef.current);
  }, []);

  const sync = useCallback(async () => {
    const active = await fetchActiveImpersonation().catch(() => null);
    if (!active) {
      idRef.current = null;
      setImpersonationProvider(() => null);
      if (typeof window !== 'undefined') window.sessionStorage.removeItem(STORAGE_KEY);
      setImpersonation(null);
      return;
    }
    idRef.current = active.id;
    setImpersonationProvider(() => active.id);
    if (typeof window !== 'undefined') window.sessionStorage.setItem(STORAGE_KEY, active.id);
    setImpersonation(active);
  }, []);

  useEffect(() => {
    void sync();
  }, [sync]);

  const start = useCallback(
    async (subjectUserId: string, reason: string) => {
      const active = await startImpersonation(subjectUserId, reason);
      idRef.current = active.id;
      setImpersonationProvider(() => active.id);
      if (typeof window !== 'undefined') window.sessionStorage.setItem(STORAGE_KEY, active.id);
      clearApiCache();
      setImpersonation(active);
      await refreshProfile();
      router.refresh();
    },
    [refreshProfile, router],
  );

  const end = useCallback(async () => {
    const current = idRef.current;
    // Clear the header before revoking: the revoke endpoint is admin-only.
    idRef.current = null;
    setImpersonationProvider(() => null);
    if (current) {
      await endImpersonation(current).catch(() => undefined);
    }
    if (typeof window !== 'undefined') window.sessionStorage.removeItem(STORAGE_KEY);
    clearApiCache();
    setImpersonation(null);
    await refreshProfile();
    router.refresh();
  }, [refreshProfile, router]);

  return (
    <ImpersonationContext.Provider value={{ impersonation, start, end }}>
      {children}
      {impersonation && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 top-0 z-[70] flex items-center justify-center gap-3 bg-amber-500 px-4 py-2 text-center text-xs font-semibold text-amber-950 shadow-lg print:hidden"
        >
          <span>
            Viewing as {impersonation.subjectEmail || impersonation.subjectUserId}. All actions
            are audited to your admin account.
          </span>
          <button
            type="button"
            onClick={() => void end()}
            className="rounded-md bg-amber-950 px-2.5 py-1 font-bold text-amber-50 hover:bg-amber-900"
          >
            Exit impersonation
          </button>
        </div>
      )}
    </ImpersonationContext.Provider>
  );
}
