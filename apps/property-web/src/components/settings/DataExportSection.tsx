'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, FileArchive, Trash2 } from 'lucide-react';
import { useImpersonation } from '@nexestate/auth';
import { useAuth } from '@/context/auth-context';
import {
  fetchOrganizationExport,
  fetchOrganizationExports,
  processOrganizationExport,
  requestOrganizationExport,
  selfPurgeCurrentOrganization,
} from '@/lib/api';
import type { OrganizationExport } from '@/types';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Field,
  Input,
  Modal,
  Skeleton,
  useToast,
} from '@/components/ui';

function formatSize(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '—';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function DataExportSection() {
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { impersonation } = useImpersonation();
  const isImpersonating = Boolean(impersonation);
  const toast = useToast();

  const canExport =
    profile?.role === 'owner' ||
    Boolean(profile?.isPrimaryOwner) ||
    Boolean(profile?.isPlatformAdmin);
  const canSelfDelete =
    profile?.role === 'owner' &&
    Boolean(profile?.isPrimaryOwner) &&
    !isImpersonating;
  const orgName = profile?.organizationName?.trim() || '';

  const [latest, setLatest] = useState<OrganizationExport | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kickedIdsRef = useRef<Set<string>>(new Set());

  // Danger zone self-serve workspace deletion modal state
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [ackBackup, setAckBackup] = useState(false);
  const [deleteAuthAccount, setDeleteAuthAccount] = useState(false);
  const [reason, setReason] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadLatest = useCallback(async () => {
    if (!canExport) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await fetchOrganizationExports();
      if (list[0]) {
        const detail =
          list[0].status === 'succeeded'
            ? await fetchOrganizationExport(list[0].id)
            : list[0];
        setLatest(detail);
      } else {
        setLatest(null);
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Could not load export history.',
      );
    } finally {
      setLoading(false);
    }
  }, [canExport]);

  useEffect(() => {
    void loadLatest();
  }, [loadLatest]);

  useEffect(() => {
    if (!latest || (latest.status !== 'pending' && latest.status !== 'running')) {
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        if (latest.status === 'pending' && !kickedIdsRef.current.has(latest.id)) {
          kickedIdsRef.current.add(latest.id);
          const processed = await processOrganizationExport(latest.id);
          setLatest(processed);
          if (processed.status === 'succeeded') {
            toast.success('Workspace export is ready to download');
          } else if (processed.status === 'failed') {
            toast.error(processed.error || 'Export failed');
          }
          return;
        }
        const updated = await fetchOrganizationExport(latest.id);
        setLatest(updated);
        if (updated.status === 'succeeded') {
          toast.success('Workspace export is ready to download');
        } else if (updated.status === 'failed') {
          toast.error(updated.error || 'Export failed');
        }
      } catch {
        // ignore transient poll errors
      }
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [latest, toast]);

  if (!canExport) {
    return null;
  }

  const handleRequestExport = async (force = false) => {
    setRequesting(true);
    setError(null);
    try {
      const result = await requestOrganizationExport({
        force,
        mode: 'async',
      });
      setLatest(result);
      if (result.status === 'succeeded') {
        toast.success('Workspace export is ready to download');
      } else if (result.status === 'failed') {
        toast.error(result.error || 'Export failed');
      } else {
        toast.success('Preparing workspace backup in the background');
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Could not start data export.';
      setError(message);
      toast.error(message);
    } finally {
      setRequesting(false);
    }
  };

  const handleDownloadBackup = async () => {
    if (!latest || latest.status !== 'succeeded') return;
    setDownloading(true);
    try {
      const updated = await fetchOrganizationExport(latest.id, {
        download: true,
      });
      setLatest(updated);
      if (updated.downloadUrl) {
        const anchor = document.createElement('a');
        anchor.href = updated.downloadUrl;
        anchor.download = `nexestate-export-${updated.id.slice(0, 8)}.zip`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } else {
        toast.error('Could not generate download link for this backup.');
      }
    } catch (err: unknown) {
      toast.error(
        err instanceof Error ? err.message : 'Could not download backup.',
      );
    } finally {
      setDownloading(false);
    }
  };

  const resetDeleteModal = () => {
    setConfirmName('');
    setAckBackup(false);
    setDeleteAuthAccount(false);
    setReason('');
    setTotpCode('');
    setRecoveryCode('');
    setDeleteError(null);
  };

  const handleSelfDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);

    if (!ackBackup) {
      setDeleteError(
        'Please confirm that you have downloaded and saved your workspace backup.',
      );
      return;
    }
    if (!orgName || confirmName.trim() !== orgName) {
      setDeleteError('Type the exact workspace name to confirm deletion.');
      return;
    }
    if (!totpCode.trim() && !recoveryCode.trim()) {
      setDeleteError(
        'Enter a fresh 6-digit authenticator code or backup recovery code.',
      );
      return;
    }

    setDeleting(true);
    try {
      const res = await selfPurgeCurrentOrganization({
        confirmOrganizationName: confirmName.trim(),
        acknowledgeBackupDownloaded: true,
        backupExportId:
          latest?.status === 'succeeded' ? latest.id : undefined,
        reason: reason.trim() || undefined,
        totpCode: totpCode.trim() || undefined,
        recoveryCode: recoveryCode.trim() || undefined,
        deleteAuthUserIfOrphan: deleteAuthAccount,
      });
      setDeleteOpen(false);
      resetDeleteModal();
      toast.success(`Workspace "${res.purgedOrganizationName}" deleted`);
      await signOut();
      router.push('/');
      router.refresh();
    } catch (err: unknown) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Could not permanently delete workspace.',
      );
    } finally {
      setDeleting(false);
    }
  };

  const isPreparing =
    latest?.status === 'pending' || latest?.status === 'running';
  const progressPct =
    latest?.totalTables && latest.totalTables > 0
      ? Math.min(
          100,
          Math.round(((latest.progressTables ?? 0) / latest.totalTables) * 100),
        )
      : 0;

  return (
    <Card padding="lg" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <FileArchive
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Export my data
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Generate an asynchronous point-in-time snapshot of your workspace
              (JSON and CSV tables in a single .zip archive). Snapshot only —
              does not modify any records.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {latest?.status === 'succeeded' && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={requesting}
              disabled={isPreparing}
              onClick={() => void handleRequestExport(true)}
            >
              Generate fresh snapshot
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={requesting || isPreparing}
            onClick={() => void handleRequestExport(false)}
          >
            <FileArchive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export workspace data</span>
          </Button>
        </div>
      </div>

      {loading && <Skeleton className="h-16 w-full" />}

      {!loading && error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}

      {!loading && latest && (
        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-zinc-200">
                Latest snapshot
              </span>
              <Badge
                variant={
                  latest.status === 'succeeded'
                    ? 'success'
                    : latest.status === 'failed'
                      ? 'danger'
                      : 'warning'
                }
              >
                {latest.status === 'succeeded'
                  ? 'Ready'
                  : latest.status === 'failed'
                    ? 'Failed'
                    : 'Preparing'}
              </Badge>
            </div>
            {latest.status === 'succeeded' && latest.downloadUrl && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={downloading}
                onClick={() => void handleDownloadBackup()}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .zip ({formatSize(latest.byteSize)})</span>
              </Button>
            )}
          </div>

          {isPreparing && (
            <div className="space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.max(10, progressPct)}%` }}
                />
              </div>
              <p className="text-[11px] text-zinc-400">
                Building archive in background
                {latest.totalTables
                  ? ` (${latest.progressTables ?? 0}/${latest.totalTables} tables)`
                  : '...'}
              </p>
            </div>
          )}

          {latest.status === 'failed' && latest.error && (
            <p className="text-xs text-rose-300">{latest.error}</p>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-zinc-500">
            <span>#{latest.id.slice(0, 8)}</span>
            <span>
              {new Date(latest.createdAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
            {latest.downloadedAt && (
              <span className="text-emerald-400">
                Downloaded{' '}
                {new Date(latest.downloadedAt).toLocaleString('en-IN', {
                  timeZone: 'Asia/Kolkata',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </span>
            )}
            {latest.status === 'succeeded' && (
              <span>Download link expires in 1 hour</span>
            )}
          </div>
        </div>
      )}

      {canSelfDelete && (
        <div className="border-t border-rose-500/20 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-rose-300">
              Delete workspace permanently
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Irreversibly removes all properties, tenants, finances, POS
              history, documents, and exports for this workspace. Requires TOTP
              2FA and backup acknowledgement.
            </p>
          </div>
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={() => {
              resetDeleteModal();
              setDeleteOpen(true);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Delete workspace</span>
          </Button>
        </div>
      )}

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        title="Permanently delete workspace?"
        description="This action cannot be undone. All database records and uploaded files belonging to this workspace will be permanently purged."
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={deleting}
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="self-purge-workspace-form"
              variant="danger"
              size="md"
              loading={deleting}
            >
              Permanently delete
            </Button>
          </>
        }
      >
        <form
          id="self-purge-workspace-form"
          onSubmit={handleSelfDelete}
          className="space-y-4"
        >
          {deleteError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {deleteError}
            </div>
          )}

          <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 text-xs text-zinc-300 space-y-1">
            <p>
              Target workspace:{' '}
              <strong className="text-zinc-100">{orgName || '—'}</strong>
            </p>
            <p className="text-zinc-400">
              {latest?.status === 'succeeded'
                ? `Latest ready snapshot: #${latest.id.slice(0, 8)}${latest.downloadedAt ? ' (downloaded)' : ' (not yet downloaded)'}`
                : 'No completed snapshot on file yet — we strongly recommend exporting first.'}
            </p>
          </div>

          <Checkbox
            id="ack-backup-downloaded"
            checked={ackBackup}
            onChange={(e) => setAckBackup(e.target.checked)}
            label="I have downloaded and saved my workspace backup archive."
            description="Minimal audit logs are retained without workspace details for security traceability."
          />

          <Field
            label={`Type "${orgName}" to confirm`}
            required
          >
            <Input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              placeholder={orgName}
              autoComplete="off"
            />
          </Field>

          <Field label="Reason (optional)">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Moving off Nexestate"
              maxLength={500}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="6-digit Authenticator Code">
              <Input
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                inputMode="numeric"
                maxLength={16}
                autoComplete="one-time-code"
              />
            </Field>
            <Field label="Or Recovery Code">
              <Input
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                placeholder="Optional backup code"
                maxLength={32}
                autoComplete="off"
              />
            </Field>
          </div>

          <Checkbox
            id="delete-auth-if-orphan"
            checked={deleteAuthAccount}
            onChange={(e) => setDeleteAuthAccount(e.target.checked)}
            label="Also delete my login account if I have no other workspaces."
            description="Leave unchecked if you plan to join or create another workspace later."
          />
        </form>
      </Modal>
    </Card>
  );
}
