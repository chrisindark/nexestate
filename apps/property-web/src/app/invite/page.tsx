'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  MailCheck,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { acceptInvitation, previewInvitation } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/workspace-access';
import type { InvitationPreview } from '@/types';
import { Badge, Button, Card, LinkButton, Skeleton, useToast } from '@/components/ui';
import { ThemeToggle } from '@/components/ThemeToggle';

function InviteContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { user, isLoading: authLoading, switchOrganization, signOut } = useAuth();

  const token = searchParams.get('token')?.trim() || '';
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(Boolean(token));
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!token) {
      setLoadingPreview(false);
      setPreviewError('No invitation token was found in this URL.');
      return;
    }

    setLoadingPreview(true);
    setPreviewError(null);
    previewInvitation(token)
      .then((data) => {
        if (active) setPreview(data);
      })
      .catch((err: unknown) => {
        if (active) {
          setPreviewError(
            err instanceof Error
              ? err.message
              : 'This invitation link is invalid or has expired.',
          );
        }
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const inviteReturnPath = token ? `/invite?token=${encodeURIComponent(token)}` : '/invite';

  const handleAccept = async () => {
    if (!token) return;
    setAccepting(true);
    setAcceptError(null);
    try {
      const result = await acceptInvitation({ token });
      await switchOrganization(result.organizationId);
      toast.success(
        'Welcome aboard!',
        `Joined ${preview?.organizationName ?? 'workspace'} as ${ROLE_LABELS[result.role] ?? result.role}.`,
      );
      router.push('/dashboard');
      router.refresh();
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unable to accept this invitation.';
      setAcceptError(msg);
      toast.error('Could not accept invitation', msg);
    } finally {
      setAccepting(false);
    }
  };

  const handleSwitchAccount = async () => {
    await signOut();
    router.push(`/login?next=${encodeURIComponent(inviteReturnPath)}&reauth=1`);
  };

  return (
    <div className="min-h-full flex-1 flex flex-col bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-900 bg-zinc-950/95 px-4 sm:px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5 group">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-600 text-sm font-bold text-white">
            N
          </span>
          <span className="text-base font-bold tracking-tight text-zinc-100 group-hover:text-emerald-400 transition-colors">
            Nexestate
          </span>
        </Link>
        <ThemeToggle />
      </header>

      <main id="main-content" className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-lg">
          {loadingPreview || authLoading ? (
            <Card padding="lg" className="space-y-4">
              <Skeleton className="h-7 w-2/3 rounded-lg" />
              <Skeleton className="h-24 rounded-xl" />
              <Skeleton className="h-11 rounded-xl" />
            </Card>
          ) : previewError ? (
            <Card padding="lg" className="space-y-4 border-rose-500/30">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h1 className="text-lg font-semibold text-zinc-100">
                    Invitation unavailable
                  </h1>
                  <p className="mt-1 text-sm text-zinc-400">{previewError}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <LinkButton href={user ? '/dashboard' : '/login'} variant="primary">
                  {user ? 'Go to dashboard' : 'Sign in'}
                </LinkButton>
                <LinkButton href="/" variant="secondary">
                  Home
                </LinkButton>
              </div>
            </Card>
          ) : preview ? (
            <Card padding="lg" className="space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
                    <MailCheck className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h1 className="text-lg sm:text-xl font-bold text-zinc-100">
                      Workspace Invitation
                    </h1>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      You have been invited to collaborate on Nexestate.
                    </p>
                  </div>
                </div>
                <Badge
                  variant={
                    preview.status === 'pending'
                      ? 'accent'
                      : preview.status === 'accepted'
                        ? 'success'
                        : 'danger'
                  }
                >
                  {preview.status}
                </Badge>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Workspace</span>
                  <span className="font-semibold text-zinc-100">{preview.organizationName}</span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Role</span>
                  <span className="font-semibold text-emerald-300">
                    {ROLE_LABELS[preview.invitedRole] ?? preview.invitedRole}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-zinc-400">Issued to</span>
                  <span className="font-mono text-xs text-zinc-200">{preview.maskedEmail}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-zinc-400 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Expires</span>
                  </span>
                  <span className="text-zinc-300">
                    {new Date(preview.expiresAt).toLocaleDateString()}
                  </span>
                </div>
              </div>

              {preview.status !== 'pending' ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs text-amber-200">
                    This invitation is <strong>{preview.status}</strong> and can no longer be redeemed.
                  </div>
                  <LinkButton href={user ? '/dashboard' : '/login'} variant="primary" className="w-full">
                    {user ? 'Open Dashboard' : 'Sign in'}
                  </LinkButton>
                </div>
              ) : !user ? (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-400">
                    Sign in or create an account with <strong>{preview.maskedEmail}</strong> to accept this invitation.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <LinkButton
                      href={`/login?next=${encodeURIComponent(inviteReturnPath)}`}
                      variant="primary"
                      size="md"
                    >
                      <LogIn className="w-4 h-4" aria-hidden="true" />
                      <span>Sign in to accept</span>
                    </LinkButton>
                    <LinkButton
                      href={`/signup?next=${encodeURIComponent(inviteReturnPath)}`}
                      variant="secondary"
                      size="md"
                    >
                      <UserPlus className="w-4 h-4" aria-hidden="true" />
                      <span>Create account</span>
                    </LinkButton>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs text-zinc-300 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        Signed in as <strong>{user.email ?? user.id}</strong>
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={handleSwitchAccount}
                      className="text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Switch</span>
                    </button>
                  </div>

                  {acceptError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-start gap-2"
                    >
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{acceptError}</span>
                    </div>
                  )}

                  <Button
                    variant="primary"
                    size="lg"
                    className="w-full"
                    loading={accepting}
                    onClick={handleAccept}
                  >
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Accept &amp; Open Workspace</span>
                  </Button>
                </div>
              )}
            </Card>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-full flex-1 flex items-center justify-center p-6 bg-zinc-950">
          <Skeleton className="h-64 w-full max-w-lg rounded-2xl" />
        </div>
      }
    >
      <InviteContent />
    </Suspense>
  );
}
