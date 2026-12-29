'use client';

import React, { useId, useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, LogOut } from 'lucide-react';
import { useAuth } from '@nexestate/auth';
import { Button, Card, Field, Input, useToast } from '@nexestate/ui';

export interface PasswordSettingsSectionProps {
  onSignOut?: () => void | Promise<void>;
}

export function PasswordSettingsSection({ onSignOut }: PasswordSettingsSectionProps) {
  const toast = useToast();
  const { isConfigured, updatePassword } = useAuth();

  const newPwId = useId();
  const toggleWarningId = useId();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSubmitting, setPwSubmitting] = useState(false);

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

  return (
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

          {onSignOut && (
            <Button
              variant="ghost"
              size="md"
              onClick={() => void onSignOut()}
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Sign out of this device</span>
            </Button>
          )}
        </div>
      </form>
    </Card>
  );
}
