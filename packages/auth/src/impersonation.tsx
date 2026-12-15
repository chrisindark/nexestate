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

export const IMPERSONATION_STORAGE_KEY = 'nexestate.impersonation-id';

export function readStoredImpersonationId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let id = window.localStorage.getItem(IMPERSONATION_STORAGE_KEY);
    if (!id) {
      const legacy = window.sessionStorage.getItem(IMPERSONATION_STORAGE_KEY);
      if (legacy) {
        window.sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
        window.localStorage.setItem(IMPERSONATION_STORAGE_KEY, legacy);
        id = legacy;
      }
    }
    return id || null;
  } catch {
    return null;
  }
}

export function writeStoredImpersonationId(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(IMPERSONATION_STORAGE_KEY, id);
    window.sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function clearStoredImpersonationId(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(IMPERSONATION_STORAGE_KEY);
    window.sessionStorage.removeItem(IMPERSONATION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface ImpersonationContextValue {
  impersonation: ActiveImpersonation | null;
  start: (subjectUserId: string, reason: string, supportTicketId?: string) => Promise<void>;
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
 * workspace. Persisted in localStorage across reloads and tabs until ended,
 * expired on the server, or the user signs out.
 */
export function ImpersonationProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, isLoading: authLoading, refreshProfile } = useAuth();
  const idRef = useRef<string | null>(null);
  const [impersonation, setImpersonation] = useState<ActiveImpersonation | null>(null);

  useEffect(() => {
    const stored = readStoredImpersonationId();
    idRef.current = stored;
    setImpersonationProvider(() => idRef.current);
  }, []);

  const sync = useCallback(async () => {
    const active = await fetchActiveImpersonation().catch(() => null);
    if (!active) {
      idRef.current = null;
      setImpersonationProvider(() => null);
      clearStoredImpersonationId();
      setImpersonation(null);
      return;
    }
    idRef.current = active.id;
    setImpersonationProvider(() => active.id);
    writeStoredImpersonationId(active.id);
    setImpersonation(active);
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      idRef.current = null;
      setImpersonationProvider(() => null);
      clearStoredImpersonationId();
      setImpersonation(null);
      return;
    }
    void sync();
  }, [authLoading, user, sync]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== IMPERSONATION_STORAGE_KEY) {
        return;
      }
      const next = readStoredImpersonationId();
      idRef.current = next;
      setImpersonationProvider(() => idRef.current);
      if (user) {
        void sync();
      } else {
        setImpersonation(null);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [user, sync]);

  const start = useCallback(
    async (subjectUserId: string, reason: string, supportTicketId?: string) => {
      const active = await startImpersonation(subjectUserId, reason, supportTicketId);
      idRef.current = active.id;
      setImpersonationProvider(() => active.id);
      writeStoredImpersonationId(active.id);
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
    clearStoredImpersonationId();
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
            Viewing as {impersonation.subjectEmail || impersonation.subjectUserId}
            {impersonation.supportTicketId
              ? ` (Ticket #${impersonation.supportTicketId.slice(0, 8)})`
              : ''}
            . All actions are audited to your admin account.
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
