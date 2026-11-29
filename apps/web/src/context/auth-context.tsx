'use client';

import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Session, User } from '@supabase/supabase-js';
import {
  configuredOAuthProviders,
  getSupabaseClient,
  isSupabaseConfigured,
} from '../lib/supabase';
import { setAuthTokenProvider } from '../lib/api';
import { getUserProfile, type UserProfile } from '../lib/user-api';
import { formatAuthError } from '../lib/auth-errors';

interface SignUpResult {
  error: Error | null;
  needsEmailConfirmation: boolean;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  accessToken: string | null;
  organizationId: string | null;
  profile: UserProfile | null;
  profileError: boolean;
  isLoading: boolean;
  isConfigured: boolean;
  oauthProviders: ('github' | 'google')[];
  signInWithEmail: (
    email: string,
    password: string,
  ) => Promise<{ error: Error | null }>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string,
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
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function getOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') || '';
}

const PUBLIC_OR_AUTH_PATHS = ['/', '/login', '/signup', '/forgot-password', '/reset-password'];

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
  const [profileError, setProfileError] = useState(false);
  const [isLoading, setIsLoading] = useState<boolean>(() => isSupabaseConfigured);
  const handlingUnauthorizedRef = useRef(false);

  const supabase = getSupabaseClient();

  const fetchProfile = async (token: string) => {
    try {
      const p = await getUserProfile(token);
      setProfile(p);
      setProfileError(false);
    } catch {
      // Backend may be offline or unconfigured; fall back to user id
      setProfile(null);
      setProfileError(true);
    }
  };

  useEffect(() => {
    setAuthTokenProvider(() => session?.access_token ?? null);
  }, [session?.access_token]);

  useEffect(() => {
    const handleUnauthorized = async () => {
      if (handlingUnauthorizedRef.current) return;
      handlingUnauthorizedRef.current = true;

      try {
        const currentPathname =
          typeof window !== 'undefined' ? window.location.pathname : '/';
        const currentSearch =
          typeof window !== 'undefined' ? window.location.search : '';

        setUser(null);
        setSession(null);
        setProfile(null);

        if (supabase) {
          await supabase.auth.signOut().catch(() => {});
        }

        if (!isPublicOrAuthPath(currentPathname)) {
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
    if (!supabase) {
      return;
    }

    let isMounted = true;

    supabase.auth
      .getSession()
      .then(({ data: { session: initialSession } }) => {
        if (!isMounted) return;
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
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSession(currentSession);
      setUser(currentSession?.user ?? null);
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
  }, [supabase]);

  const signInWithEmail = async (email: string, password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const signUpWithEmail = async (
    email: string,
    password: string,
    fullName?: string,
  ): Promise<SignUpResult> => {
    if (!supabase) {
      return {
        error: new Error('Supabase is not configured.'),
        needsEmailConfirmation: false,
      };
    }
    const origin = getOrigin();
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: origin
          ? `${origin}/auth/callback?next=/dashboard`
          : undefined,
        data: fullName?.trim() ? { full_name: fullName.trim() } : undefined,
      },
    });
    if (error) {
      return {
        error: new Error(formatAuthError(error)),
        needsEmailConfirmation: false,
      };
    }
    return {
      error: null,
      needsEmailConfirmation: Boolean(data.user && !data.session),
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
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: origin
          ? `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`
          : undefined,
      },
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const resendSignupConfirmation = async (email: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const origin = getOrigin();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email,
      options: {
        emailRedirectTo: origin
          ? `${origin}/auth/callback?next=/dashboard`
          : undefined,
      },
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const resetPasswordForEmail = async (email: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const origin = getOrigin();
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: origin
        ? `${origin}/auth/callback?next=/reset-password`
        : undefined,
    });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const updatePassword = async (password: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const { error } = await supabase.auth.updateUser({ password });
    return { error: error ? new Error(formatAuthError(error)) : null };
  };

  const updateFullName = async (fullName: string) => {
    if (!supabase) {
      return { error: new Error('Supabase is not configured.') };
    }
    const { data, error } = await supabase.auth.updateUser({
      data: { full_name: fullName.trim() },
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

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setSession(null);
    setProfile(null);
  };

  const refreshProfile = async () => {
    if (session?.access_token) {
      await fetchProfile(session.access_token);
    }
  };

  const organizationId = profile?.organizationId || user?.id || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        accessToken: session?.access_token ?? null,
        organizationId,
        profile,
        profileError,
        isLoading,
        isConfigured: isSupabaseConfigured,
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
