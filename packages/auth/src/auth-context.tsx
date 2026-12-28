'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Session, User } from '@supabase/supabase-js';
import {
  configuredOAuthProviders,
  getSupabaseClient,
  isSupabaseConfigured,
  logWebEvent,
} from '@nexestate/supabase';
import {
  ACCOUNT_PENDING_APPROVAL,
  ACCOUNT_REVOKED,
  ApiError,
  TWO_FACTOR_REQUIRED,
  setActiveOrgIdProvider,
  setAuthTokenProvider,
} from '@nexestate/api-client';
import { clearApiCache } from '@nexestate/api-client';
import type { WorkspaceMembership } from '@nexestate/types';
import { getUserProfile, type UserProfile } from '@nexestate/api-client';
import { formatAuthError } from '@nexestate/api-client';
import {
  getTwoFactorStatus,
  type TwoFactorStatus,
} from '@nexestate/api-client';
import {
  TWO_FACTOR_GRANT_STORAGE_KEY,
  clearTwoFactorGrant,
  getTwoFactorGrant,
  setTwoFactorGrant,
} from '@nexestate/api-client';
import {
  TWO_FACTOR_CHALLENGE_PATH,
  shouldRedirectOnTwoFactorRequired,
  shouldRedirectToTwoFactor,
} from './two-factor-routing';

const ACTIVE_ORG_STORAGE_KEY = 'nexestate.active-org-id';

function readStoredOrgId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(ACTIVE_ORG_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

function writeStoredOrgId(orgId: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (orgId) window.localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, orgId);
    else window.localStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

interface SignUpResult {
  error: Error | null;
  needsEmailConfirmation: boolean;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  accessToken: string | null;
  organizationId: string | null;
  workspaces: WorkspaceMembership[];
  profile: UserProfile | null;
  profileError: boolean;
  isLoading: boolean;
  isConfigured: boolean;
  accountStatus: 'pending' | 'revoked' | null;
  twoFactor: TwoFactorStatus | null;
  refreshTwoFactor: () => Promise<TwoFactorStatus | null>;
  completeTwoFactorChallenge: (token: string) => Promise<void>;
  oauthProviders: ('github' | 'google')[];
  signInWithEmail: (
    email: string,
    password: string,
  ) => Promise<{ error: Error | null }>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string,
    nextPath?: string,
  ) => Promise<SignUpResult>;
  signInWithOAuth: (
    provider: 'github' | 'google',
    nextPath?: string,
  ) => Promise<{ error: Error | null }>;
  resendSignupConfirmation: (email: string) => Promise<{ error: Error | null }>;
  resetPasswordForEmail: (email: string) => Promise<{ error: Error | null }>;
  updatePassword: (password: string) => Promise<{ error: Error | null }>;
  updateFullName: (fullName: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: (overrideOrgId?: string | null) => Promise<void>;
  switchOrganization: (orgId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function getOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') || '';
}

const PUBLIC_OR_AUTH_PATHS = ['/', '/login', '/signup', '/forgot-password', '/reset-password', '/invite', '/pending-approval', '/two-factor'];

function isPublicOrAuthPath(pathname: string): boolean {
  if (pathname === '/') return true;
  return PUBLIC_OR_AUTH_PATHS.some(
    (prefix) => prefix !== '/' && (pathname === prefix || pathname.startsWith(`${prefix}/`)),
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(() => readStoredOrgId());
  const [profileError, setProfileError] = useState(false);
  const [accountStatus, setAccountStatus] = useState<'pending' | 'revoked' | null>(null);
  const [twoFactor, setTwoFactor] = useState<TwoFactorStatus | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => isSupabaseConfigured);
  const handlingUnauthorizedRef = useRef(false);
  const signingOutRef = useRef(false);
  const authGenerationRef = useRef(0);
  const sessionRef = useRef<Session | null>(null);

  const supabase = getSupabaseClient();

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const refreshTwoFactor = useCallback(async () => {
    if (signingOutRef.current || !sessionRef.current) return null;
    const generation = authGenerationRef.current;
    try {
      const status = await getTwoFactorStatus();
      if (generation !== authGenerationRef.current || signingOutRef.current) {
        return null;
      }
      setTwoFactor(status);
      return status;
    } catch {
      if (generation === authGenerationRef.current && !signingOutRef.current) {
        setTwoFactor(null);
      }
      return null;
    }
  }, []);

  const fetchProfile = useCallback(async (token: string, requestedOrgId?: string | null) => {
    const generation = authGenerationRef.current;
    const isCurrent = () =>
      generation === authGenerationRef.current && !signingOutRef.current;
    const targetOrg = requestedOrgId !== undefined ? requestedOrgId : readStoredOrgId();
    try {
      const p = await getUserProfile(token, targetOrg);
      if (!isCurrent()) return;
      setProfile(p);
      setSelectedOrgId(p.organizationId);
      writeStoredOrgId(p.organizationId);
      setProfileError(false);
      setAccountStatus(null);
      void refreshTwoFactor();
    } catch (err: unknown) {
      if (!isCurrent()) return;
      const code = err instanceof ApiError ? err.message : '';
      if (code === ACCOUNT_PENDING_APPROVAL || code === ACCOUNT_REVOKED) {
        setProfile(null);
        setProfileError(false);
        setAccountStatus(code === ACCOUNT_REVOKED ? 'revoked' : 'pending');
        if (
          typeof window !== 'undefined' &&
          window.location.pathname !== '/pending-approval'
        ) {
          router.replace('/pending-approval');
        }
        return;
      }
      if (targetOrg) {
        // Fallback cleanly if stored workspace is no longer accessible
        writeStoredOrgId(null);
        setSelectedOrgId(null);
        try {
          const fallback = await getUserProfile(token, null);
          if (!isCurrent()) return;
          setProfile(fallback);
          setSelectedOrgId(fallback.organizationId);
          writeStoredOrgId(fallback.organizationId);
          setProfileError(false);
          return;
        } catch {
          if (!isCurrent()) return;
          // ignore
        }
      }
      setProfile(null);
      setProfileError(true);
      setTwoFactor(null);
    }
  }, [router, refreshTwoFactor]);

  useEffect(() => {
    setAuthTokenProvider(() => session?.access_token ?? null);
  }, [session?.access_token]);

  useEffect(() => {
    setActiveOrgIdProvider(() => profile?.organizationId ?? selectedOrgId ?? null);
  }, [profile?.organizationId, selectedOrgId]);

  useEffect(() => {
    const handleUnauthorized = async () => {
      if (handlingUnauthorizedRef.current) return;
      handlingUnauthorizedRef.current = true;
      const wasSigningOut = signingOutRef.current;
      authGenerationRef.current += 1;
      sessionRef.current = null;

      try {
        const currentPathname =
          typeof window !== 'undefined' ? window.location.pathname : '/';
        const currentSearch =
          typeof window !== 'undefined' ? window.location.search : '';

        setUser(null);
        setSession(null);
        setProfile(null);
        setTwoFactor(null);
        clearTwoFactorGrant();

        if (supabase && !wasSigningOut) {
          await supabase.auth.signOut().catch(() => {});
        }

        if (!wasSigningOut && !isPublicOrAuthPath(currentPathname)) {
          const nextPath = `${currentPathname}${currentSearch}`;
          router.replace(
            `/login?next=${encodeURIComponent(nextPath)}&reason=session-expired`,
          );
        }
      } finally {
        window.setTimeout(() => {
          handlingUnauthorizedRef.current = false;
        }, 1000);
      }
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, [router, supabase]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      !shouldRedirectToTwoFactor({
        pathname: window.location.pathname,
        twoFactor,
        hasSession: Boolean(user && session),
        isSigningOut: signingOutRef.current,
      })
    ) {
      return;
    }
    router.replace(TWO_FACTOR_CHALLENGE_PATH);
  }, [twoFactor, user, session, router]);

  useEffect(() => {
    const handleRequired = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== TWO_FACTOR_REQUIRED) {
        return;
      }
      if (typeof window === 'undefined') return;
      if (
        !shouldRedirectOnTwoFactorRequired({
          pathname: window.location.pathname,
          hasSession: Boolean(sessionRef.current),
          isSigningOut: signingOutRef.current,
        })
      ) {
        return;
      }
      router.replace(TWO_FACTOR_CHALLENGE_PATH);
    };
    window.addEventListener('two-factor:required', handleRequired);
    return () =>
      window.removeEventListener('two-factor:required', handleRequired);
  }, [router]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (
        event.key !== null &&
        event.key !== TWO_FACTOR_GRANT_STORAGE_KEY
      ) {
        return;
      }
      if (!getTwoFactorGrant()) {
        if (!sessionRef.current) setTwoFactor(null);
        return;
      }
      if (sessionRef.current) {
        void refreshTwoFactor();
      } else {
        setTwoFactor(null);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [refreshTwoFactor]);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let isMounted = true;

    supabase.auth
      .getSession()
      .then(({ data: { session: initialSession } }) => {
        if (!isMounted) return;
        sessionRef.current = initialSession;
        setSession(initialSession);
        setUser(initialSession?.user ?? null);
        if (initialSession?.access_token) {
          fetchProfile(initialSession.access_token).finally(() => {
            if (isMounted) setIsLoading(false);
          });
        } else {
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (isMounted) setIsLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, currentSession) => {
      logWebEvent({
        kind: 'supabase',
        runtime: 'browser',
        level: 'info',
        operation: `auth.stateChange.${event}`,
        method: 'EVENT',
        url: typeof window !== 'undefined' ? window.location.pathname : '/',
        ok: true,
        userId: currentSession?.user?.id ?? null,
        responseSummary: {
          event,
          hasSession: Boolean(currentSession),
        },
      });
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        authGenerationRef.current += 1;
      }
      sessionRef.current = currentSession;
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
      if (event === 'SIGNED_OUT') {
        clearTwoFactorGrant();
        setTwoFactor(null);
      }
      if (currentSession?.access_token) {
        fetchProfile(currentSession.access_token);
      } else {
        setProfile(null);
      }
      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [supabase, fetchProfile]);

  const signInWithEmail = async (email: string, password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const startedAt = Date.now();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.signInWithPassword',
      method: 'AUTH',
      url: '/login',
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { email },
      responseSummary: { hasSession: Boolean(data.session) },
      errorMessage: error?.message,
      userId: data.user?.id ?? null,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const signUpWithEmail = async (
    email: string,
    password: string,
    fullName?: string,
    nextPath = '/dashboard',
  ): Promise<SignUpResult> => {
    if (!supabase) {
      return {
        error: new Error('Supabase is not configured.'),
        needsEmailConfirmation: false,
      };
    }
    const origin = getOrigin();
    const safeNext =
      nextPath.startsWith('/') && !nextPath.startsWith('//')
        ? nextPath
        : '/dashboard';
    const startedAt = Date.now();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: origin
          ? `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`
          : undefined,
        data: fullName?.trim() ? { full_name: fullName.trim() } : undefined,
      },
    });
    const needsEmailConfirmation = Boolean(data.user && !data.session);
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.signUp',
      method: 'AUTH',
      url: '/signup',
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { email, nextPath: safeNext },
      responseSummary: {
        hasSession: Boolean(data.session),
        needsEmailConfirmation,
      },
      errorMessage: error?.message,
      userId: data.user?.id ?? null,
    });
    if (error) {
      return {
        error: new Error(formatAuthError(error)),
        needsEmailConfirmation: false,
      };
    }
    return {
      error: null,
      needsEmailConfirmation,
    };
  };

  const signInWithOAuth = async (
    provider: 'github' | 'google',
    nextPath = '/dashboard',
  ) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const origin = getOrigin();
    const safeNext =
      nextPath.startsWith('/') && !nextPath.startsWith('//')
        ? nextPath
        : '/dashboard';
    const startedAt = Date.now();
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: origin
          ? `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`
          : undefined,
      },
    });
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.signInWithOAuth',
      method: 'AUTH',
      url: '/login',
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { provider, nextPath: safeNext },
      errorMessage: error?.message,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const resendSignupConfirmation = async (email: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const origin = getOrigin();
    const startedAt = Date.now();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: origin
          ? `${origin}/auth/callback?next=/dashboard`
          : undefined,
      },
    });
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.resend',
      method: 'AUTH',
      url: '/login',
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { email, type: 'signup' },
      errorMessage: error?.message,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const resetPasswordForEmail = async (email: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const origin = getOrigin();
    const startedAt = Date.now();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: origin
        ? `${origin}/auth/callback?next=/reset-password`
        : undefined,
    });
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.resetPasswordForEmail',
      method: 'AUTH',
      url: '/forgot-password',
      ok: !error,
      durationMs: Date.now() - startedAt,
      requestSummary: { email },
      errorMessage: error?.message,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const updatePassword = async (password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const startedAt = Date.now();
    const { error } = await supabase.auth.updateUser({ password });
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.updatePassword',
      method: 'AUTH',
      url: '/settings',
      ok: !error,
      durationMs: Date.now() - startedAt,
      errorMessage: error?.message,
      userId: user?.id ?? null,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const updateFullName = async (fullName: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const startedAt = Date.now();
    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: fullName.trim() },
    });
    logWebEvent({
      kind: 'supabase',
      runtime: 'browser',
      level: error ? 'warn' : 'info',
      operation: 'auth.updateFullName',
      method: 'AUTH',
      url: '/settings',
      ok: !error,
      durationMs: Date.now() - startedAt,
      errorMessage: error?.message,
      userId: data.user?.id ?? user?.id ?? null,
    });
    if (error) {
      return { error: new Error(formatAuthError(error)) };
    }
    if (data.user) {
      setUser(data.user);
    }
    if (session?.access_token) {
      await fetchProfile(session.access_token);
    }
    return { error: null };
  };

  const completeTwoFactorChallenge = async (token: string) => {
    setTwoFactorGrant(token);
    await refreshTwoFactor();
    await refreshProfile();
  };

  const signOut = async () => {
    signingOutRef.current = true;
    authGenerationRef.current += 1;
    clearApiCache();
    setTwoFactor(null);
    sessionRef.current = null;
    try {
      if (supabase) {
        await supabase.auth.signOut().catch(() => {});
      }
    } finally {
      clearTwoFactorGrant();
      writeStoredOrgId(null);
      setSelectedOrgId(null);
      setUser(null);
      setSession(null);
      setProfile(null);
      setAccountStatus(null);
      signingOutRef.current = false;
    }
  };

  const refreshProfile = async (overrideOrgId?: string | null) => {
    if (session?.access_token) {
      await fetchProfile(session.access_token, overrideOrgId);
    }
  };

  const switchOrganization = async (orgId: string) => {
    clearApiCache();
    writeStoredOrgId(orgId);
    setSelectedOrgId(orgId);
    if (session?.access_token) {
      await fetchProfile(session.access_token, orgId);
    }
  };

  const organizationId = profile?.organizationId || selectedOrgId || user?.id || null;
  const workspaces = profile?.workspaces ?? [];

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        accessToken: session?.access_token ?? null,
        organizationId,
        workspaces,
        profile,
        profileError,
        isLoading,
        isConfigured: isSupabaseConfigured,
        accountStatus,
        twoFactor,
        refreshTwoFactor,
        completeTwoFactorChallenge,
        oauthProviders: configuredOAuthProviders,
        signInWithEmail,
        signUpWithEmail,
        signInWithOAuth,
        resendSignupConfirmation,
        resetPasswordForEmail,
        updatePassword,
        updateFullName,
        signOut,
        refreshProfile,
        switchOrganization,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
