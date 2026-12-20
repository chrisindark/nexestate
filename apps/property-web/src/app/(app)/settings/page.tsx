'use client';

import React, { useEffect, useId, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Lock,
  LogIn,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import {
  applyTheme,
  getCurrentTheme,
  THEME_CHANGE_EVENT,
  type ThemeChoice,
} from '@/lib/theme';
import { WorkspaceSettingsSection } from '@/components/settings/WorkspaceSettingsSection';
import { TeamAndInvitesSection } from '@/components/settings/TeamAndInvitesSection';
import { TwoFactorSection } from '@/components/settings/TwoFactorSection';
import { ActiveSessionsSection } from '@/components/settings/ActiveSessionsSection';
import { AuditLogSection } from '@/components/settings/AuditLogSection';
import { NotificationSettingsSection } from '@/components/settings/NotificationSettingsSection';
import { DigestSettingsSection } from '@/components/settings/DigestSettingsSection';
import { LocalizationSettingsSection } from '@/components/settings/LocalizationSettingsSection';
import { TaxProfileSection } from '@/components/settings/TaxProfileSection';
import { AccountantPackSection } from '@/components/settings/AccountantPackSection';
import { WebDiagnosticsSection } from '@/components/settings/WebDiagnosticsSection';
import { UsageQuotasSection } from '@/components/settings/UsageQuotasSection';
import { DataExportSection } from '@/components/settings/DataExportSection';
import { DemoDataSection } from '@/components/settings/DemoDataSection';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  LinkButton,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui';

function CopyIdRow({ label, value }: { label: string; value: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} copied`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <span className="block text-xs text-zinc-400">{label}</span>
        <span className="block font-mono text-xs text-zinc-200 break-all mt-0.5">
          {value}
        </span>
      </div>
      <IconButton
        aria-label={`Copy ${label}`}
        variant="secondary"
        onClick={handleCopy}
        className="shrink-0"
      >
        {copied ? (
          <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        ) : (
          <Copy className="w-4 h-4" aria-hidden="true" />
        )}
      </IconButton>
    </div>
  );
}

export default function SettingsPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    user,
    profile,
    organizationId,
    isLoading,
    isConfigured,
    updatePassword,
    updateFullName,
    signOut,
  } = useAuth();

  const newPwId = useId();
  const toggleWarningId = useId();
  const advancedId = useId();

  const [fullName, setFullName] = useState('');
  const [nameSaving, setNameSaving] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [theme, setTheme] = useState<ThemeChoice>('dark');

  useEffect(() => {
    setMounted(true);
    setTheme(getCurrentTheme());
  }, []);

  useEffect(() => {
    const handleThemeChange = () => setTheme(getCurrentTheme());
    window.addEventListener(THEME_CHANGE_EVENT, handleThemeChange);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handleThemeChange);
  }, []);

  const currentUser = mounted ? user : null;

  useEffect(() => {
    const initialName =
      profile?.fullName?.trim() ||
      (currentUser?.user_metadata?.full_name as string | undefined)?.trim() ||
      '';
    setFullName(initialName);
  }, [profile?.fullName, currentUser]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured) {
      toast.error('Authentication is not configured');
      return;
    }
    setNameSaving(true);
    try {
      const { error } = await updateFullName(fullName);
      if (error) {
        toast.error('Could not update profile', error.message);
      } else {
        toast.success('Profile updated');
      }
    } finally {
      setNameSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfigured) {
      setPwError('Authentication is not configured in this environment.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Passwords do not match.');
      return;
    }

    setPwError(null);
    setPwSubmitting(true);
    try {
      const { error } = await updatePassword(newPassword);
      if (error) {
        setPwError(error.message);
        toast.error('Could not update password', error.message);
      } else {
        setNewPassword('');
        setConfirmPassword('');
        toast.success('Password updated');
      }
    } finally {
      setPwSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.push('/');
    router.refresh();
  };

  const orgName =
    profile?.organizationName?.trim() || 'My Property Portfolio';
  const roleLabel = profile?.role?.trim() || 'Owner';

  return (
    <main id="main-content" className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your profile, appearance, workspace, and account security."
      />

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-52 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      ) : !currentUser ? (
        <EmptyState
          icon={ShieldCheck}
          title="Sign in required"
          description="Sign in to view your profile, organization details, and security settings."
          primaryAction={
            <LinkButton href="/login?next=/settings" variant="primary" size="md">
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Sign in</span>
            </LinkButton>
          }
          secondaryAction={
            <LinkButton href="/signup" variant="secondary" size="md">
              Create account
            </LinkButton>
          }
        />
      ) : (
        <div className="space-y-6">
          {/* Profile */}
          <Card padding="lg" className="space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <User className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-zinc-100">Profile</h2>
              </div>
              <Badge variant="accent">{roleLabel}</Badge>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field
                  label="Email address"
                  hint="This is your sign-in email. Contact support to change it."
                >
                  <Input
                    type="email"
                    value={currentUser.email || ''}
                    disabled
                    readOnly
                  />
                </Field>

                <Field label="Full name">
                  <Input
                    name="fullName"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Your name"
                    autoComplete="name"
                  />
                </Field>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="secondary"
                  size="md"
                  loading={nameSaving}
                >
                  Save profile
                </Button>
              </div>
            </form>
          </Card>

          {/* Appearance */}
          <Card padding="lg" className="space-y-4">
            <div className="flex items-center gap-2.5">
              {theme === 'light' ? (
                <Sun className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              )}
              <h2 className="text-base font-semibold text-zinc-100">Appearance</h2>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  { choice: 'light' as const, label: 'Light', icon: Sun },
                  { choice: 'dark' as const, label: 'Dark', icon: Moon },
                ]
              ).map((option) => {
                const Icon = option.icon;
                const active = theme === option.choice;
                return (
                  <button
                    key={option.choice}
                    type="button"
                    onClick={() => {
                      applyTheme(option.choice);
                      setTheme(option.choice);
                    }}
                    aria-pressed={active}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                      active
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                      <span className="text-sm font-medium text-zinc-100">{option.label}</span>
                    </span>
                    {active && <Badge variant="success">Selected</Badge>}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-zinc-500">
              Your choice stays saved on this browser, even after reload or sign-in.
            </p>
          </Card>

          {/* Help & learning */}
          <Card padding="lg" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
                <CircleHelp className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <h2 className="text-base font-semibold text-zinc-100">Help &amp; learning</h2>
                <p className="text-sm text-zinc-400">
                  Plain-language glossary and a short guided tour of the app.
                </p>
              </div>
            </div>
            <LinkButton href="/help" variant="secondary" size="md">
              Open guide
            </LinkButton>
          </Card>

          {/* Account security */}
          <TwoFactorSection />
          <ActiveSessionsSection />

          {/* Workspace Modules */}
          <WorkspaceSettingsSection />

          {/* Team, Partners, Co-owners & Invitations */}
          <TeamAndInvitesSection />

          {/* Plan & Usage Quotas */}
          <UsageQuotasSection />

          {/* Sample Workspace Data (owner-only) */}
          <DemoDataSection />

          {/* Bulk CSV & Excel Onboarding Importer */}
          <Card padding="lg" className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h2 className="text-base font-semibold text-zinc-100">
                  Bulk CSV &amp; Excel Import
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Download CSV or .xlsx templates, dry-run validate rows, and import properties, spaces, tenants, leases, or POS products.
                </p>
              </div>
            </div>
            <LinkButton href="/import" variant="secondary" size="sm">
              Open bulk importer
            </LinkButton>
          </Card>

          {/* Workspace Tax Profile & Accountant Pack */}
          <TaxProfileSection />
          <AccountantPackSection />

          {/* Self-Serve Workspace Data Export (owner-only) */}
          <DataExportSection />

          {/* Tenant & Guest Notifications (owner-only) */}
          <NotificationSettingsSection />

          {/* Automated Owner Digests (owner-only) */}
          <DigestSettingsSection />

          {/* Workspace Currency, Locale & Timezone (owner-only) */}
          <LocalizationSettingsSection />

          {/* User-Facing Activity & Audit Log Viewer (owner-only) */}
          <AuditLogSection />

          {/* Web & Supabase Request Activity */}
          <WebDiagnosticsSection />

          {/* Organization */}
          <Card padding="lg" className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Building2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-zinc-100">Organization</h2>
            </div>

            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs text-zinc-400">Workspace name</p>
                <p className="text-sm font-semibold text-zinc-100 mt-0.5">
                  {orgName}
                </p>
              </div>
              <Badge variant="success">Active</Badge>
            </div>

            <div>
              <button
                type="button"
                aria-expanded={showAdvanced}
                aria-controls={advancedId}
                onClick={() => setShowAdvanced((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-9 text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
                <span>Advanced details — organization ID, user ID, and workspace settings</span>
              </button>

              {showAdvanced && (
                <div id={advancedId} className="mt-3 space-y-2.5">
                  <CopyIdRow
                    label="User ID"
                    value={profile?.userId || currentUser.id}
                  />
                  {organizationId && (
                    <CopyIdRow label="Organization ID" value={organizationId} />
                  )}
                </div>
              )}
            </div>
          </Card>

          {/* Security */}
          <Card padding="lg" className="space-y-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <Lock className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-zinc-100">Security</h2>
              </div>
              <p className="text-xs text-zinc-400">
                Change the password used to sign in to your account.
              </p>
            </div>

            {pwError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-200 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{pwError}</span>
              </div>
            )}

            <form onSubmit={handleChangePassword} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor={newPwId} className="block text-xs font-medium text-zinc-300">
                    New password <span className="text-rose-400" aria-hidden="true">*</span>
                  </label>
                  <div className="relative">
                    <Input
                      id={newPwId}
                      type={showNewPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (pwError) setPwError(null);
                      }}
                      placeholder="Minimum 8 characters"
                      autoComplete="new-password"
                      className="pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-pressed={showNewPassword}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      aria-describedby={toggleWarningId}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      {showNewPassword ? (
                        <EyeOff className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Eye className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                    <span id={toggleWarningId} className="sr-only">
                      Warning: toggling this will display your password on the screen.
                    </span>
                  </div>
                </div>

                <Field label="Confirm new password" required>
                  <Input
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (pwError) setPwError(null);
                    }}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                  />
                </Field>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={pwSubmitting}
                >
                  {pwSubmitting ? 'Updating password...' : 'Update password'}
                </Button>

                <Button
                  variant="ghost"
                  size="md"
                  onClick={handleSignOut}
                >
                  <LogOut className="w-4 h-4" aria-hidden="true" />
                  <span>Sign out of this device</span>
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </main>
  );
}
