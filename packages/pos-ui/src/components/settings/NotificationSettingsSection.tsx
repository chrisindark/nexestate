'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, ExternalLink, RefreshCw } from 'lucide-react';
import {
  fetchNotificationLogs,
  fetchNotificationSettings,
  updateNotificationSettings,
} from '@nexestate/api-client';
import { useAuth } from '@nexestate/auth';
import type {
  NotificationLogEntry,
  NotificationSettings,
  NotificationTriggerType,
} from '@nexestate/types';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Input,
  Pagination,
  Skeleton,
  useToast,
} from '@nexestate/ui';

const TRIGGER_LABELS: Record<NotificationTriggerType, string> = {
  rent_due: 'Rent due reminder',
  rent_overdue: 'Overdue rent nudge',
  rent_receipt: 'Rent payment receipt',
  lease_expiry: 'Lease expiry alert',
  lodge_confirmation: 'Lodge booking confirmation',
  lodge_checkout_reminder: 'Lodge check-out & overstay reminder',
  dorm_fee_due: 'Dormitory fee reminder',
  dorm_stay_end_reminder: 'Dormitory stay-end reminder',
  credit_reminder: 'POS credit balance reminder',
};

function formatKolkata(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function NotificationSettingsSection() {
  const { profile } = useAuth();
  const toast = useToast();

  const canView =
    !profile?.role ||
    profile.role === 'owner' ||
    Boolean(profile?.isPrimaryOwner);

  const [settings, setSettings] = useState<NotificationSettings | null>(null);
  const [logs, setLogs] = useState<NotificationLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [cfg, logPage] = await Promise.all([
        fetchNotificationSettings(),
        fetchNotificationLogs({ page, limit }),
      ]);
      setSettings(cfg);
      setLogs(logPage.items);
      setTotal(logPage.total);
      setTotalPages(logPage.totalPages);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not load notification settings.',
      );
    } finally {
      setLoading(false);
    }
  }, [canView, page, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  const patchSettings = async (
    patch: Partial<Omit<NotificationSettings, 'organizationId' | 'updatedAt'>>,
  ) => {
    setSaving(true);
    try {
      const updated = await updateNotificationSettings(patch);
      setSettings(updated);
      toast.success('Notification preferences saved');
    } catch (err: unknown) {
      toast.error(
        'Could not update settings',
        err instanceof Error ? err.message : 'Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  if (!canView) {
    return null;
  }

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Bell
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Tenant &amp; guest notifications
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Automated email reminders and one-click pre-filled WhatsApp (
              <span className="font-mono">wa.me</span>) links for rent, leases,
              lodge stays, dormitory fees, and POS credit balances.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </Button>
      </div>

      {loading && !settings && (
        <div className="space-y-2" aria-label="Loading notification settings">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void load()}
          >
            Retry
          </Button>
        </div>
      )}

      {settings && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-start gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs text-zinc-200">
              <Checkbox
                checked={settings.emailEnabled}
                disabled={saving}
                onChange={(e) =>
                  void patchSettings({ emailEnabled: e.target.checked })
                }
              />
              <span>
                <span className="block font-semibold text-zinc-100">
                  Email notifications
                </span>
                <span className="text-zinc-400">
                  Send automated &amp; manual reminders via Brevo transactional
                  mail.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 text-xs text-zinc-200">
              <Checkbox
                checked={settings.whatsappLinksEnabled}
                disabled={saving}
                onChange={(e) =>
                  void patchSettings({ whatsappLinksEnabled: e.target.checked })
                }
              />
              <span>
                <span className="block font-semibold text-zinc-100">
                  WhatsApp share links (<span className="font-mono">wa.me</span>)
                </span>
                <span className="text-zinc-400">
                  Enable one-click pre-filled WhatsApp reminders across modules.
                </span>
              </span>
            </label>
          </div>

          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-zinc-200">
              Automated triggers &amp; lead times
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 text-xs text-zinc-300">
              <label className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Checkbox
                    checked={settings.rentDueReminderEnabled}
                    disabled={saving}
                    onChange={(e) =>
                      void patchSettings({
                        rentDueReminderEnabled: e.target.checked,
                      })
                    }
                  />
                  <span>Rent due reminder</span>
                </span>
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <Input
                    type="number"
                    min={0}
                    max={30}
                    aria-label="Rent due days before"
                    className="w-16 text-center"
                    value={settings.rentDueDaysBefore}
                    disabled={saving}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0 && val <= 30) {
                        void patchSettings({ rentDueDaysBefore: Math.trunc(val) });
                      }
                    }}
                  />
                  <span>days prior</span>
                </span>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Checkbox
                    checked={settings.leaseExpiryAlertEnabled}
                    disabled={saving}
                    onChange={(e) =>
                      void patchSettings({
                        leaseExpiryAlertEnabled: e.target.checked,
                      })
                    }
                  />
                  <span>Lease expiry alert</span>
                </span>
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <Input
                    type="number"
                    min={1}
                    max={90}
                    aria-label="Lease expiry days before"
                    className="w-16 text-center"
                    value={settings.leaseExpiryDaysBefore}
                    disabled={saving}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 1 && val <= 90) {
                        void patchSettings({
                          leaseExpiryDaysBefore: Math.trunc(val),
                        });
                      }
                    }}
                  />
                  <span>days prior</span>
                </span>
              </label>

              <label className="flex items-center gap-2">
                <Checkbox
                  checked={settings.rentOverdueReminderEnabled}
                  disabled={saving}
                  onChange={(e) =>
                    void patchSettings({
                      rentOverdueReminderEnabled: e.target.checked,
                    })
                  }
                />
                <span>Weekly overdue rent nudges</span>
              </label>

              <label className="flex items-center gap-2">
                <Checkbox
                  checked={settings.rentReceiptEmailEnabled}
                  disabled={saving}
                  onChange={(e) =>
                    void patchSettings({
                      rentReceiptEmailEnabled: e.target.checked,
                    })
                  }
                />
                <span>Rent payment receipt notifications</span>
              </label>

              <label className="flex items-center gap-2">
                <Checkbox
                  checked={settings.lodgeConfirmationEnabled}
                  disabled={saving}
                  onChange={(e) =>
                    void patchSettings({
                      lodgeConfirmationEnabled: e.target.checked,
                    })
                  }
                />
                <span>Lodge arrival &amp; confirmation reminders</span>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Checkbox
                    checked={settings.lodgeCheckoutReminderEnabled}
                    disabled={saving}
                    onChange={(e) =>
                      void patchSettings({
                        lodgeCheckoutReminderEnabled: e.target.checked,
                      })
                    }
                  />
                  <span>Lodge check-out &amp; overstay reminder</span>
                </span>
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <Input
                    type="number"
                    min={0}
                    max={30}
                    aria-label="Lodge check-out days before"
                    className="w-16 text-center"
                    value={settings.lodgeCheckoutDaysBefore}
                    disabled={saving}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0 && val <= 30) {
                        void patchSettings({
                          lodgeCheckoutDaysBefore: Math.trunc(val),
                        });
                      }
                    }}
                  />
                  <span>days prior</span>
                </span>
              </label>

              <label className="flex items-center gap-2">
                <Checkbox
                  checked={settings.dormFeeReminderEnabled}
                  disabled={saving}
                  onChange={(e) =>
                    void patchSettings({
                      dormFeeReminderEnabled: e.target.checked,
                    })
                  }
                />
                <span>Dormitory fee due reminders</span>
              </label>

              <label className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Checkbox
                    checked={settings.dormStayEndReminderEnabled}
                    disabled={saving}
                    onChange={(e) =>
                      void patchSettings({
                        dormStayEndReminderEnabled: e.target.checked,
                      })
                    }
                  />
                  <span>Dormitory stay-end &amp; overstay reminder</span>
                </span>
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <Input
                    type="number"
                    min={0}
                    max={30}
                    aria-label="Dormitory stay-end days before"
                    className="w-16 text-center"
                    value={settings.dormStayEndDaysBefore}
                    disabled={saving}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val >= 0 && val <= 30) {
                        void patchSettings({
                          dormStayEndDaysBefore: Math.trunc(val),
                        });
                      }
                    }}
                  />
                  <span>days prior</span>
                </span>
              </label>

              <label className="flex items-center gap-2">
                <Checkbox
                  checked={settings.creditReminderEnabled}
                  disabled={saving}
                  onChange={(e) =>
                    void patchSettings({
                      creditReminderEnabled: e.target.checked,
                    })
                  }
                />
                <span>POS customer credit reminders</span>
              </label>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-2 pt-1">
        <p className="text-xs font-semibold text-zinc-200">
          Recent notification log
        </p>
        {!loading && logs.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No notifications logged yet"
            description="Reminders sent via email or prepared for WhatsApp will appear here with delivery status."
          />
        ) : (
          <div className="space-y-2">
            {logs.map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 flex flex-wrap items-start justify-between gap-2 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        log.status === 'sent' || log.status === 'prepared'
                          ? 'success'
                          : log.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {log.status}
                    </Badge>
                    <Badge variant="neutral">
                      {log.channel === 'whatsapp_link' ? 'WhatsApp' : 'Email'}
                    </Badge>
                    <span className="font-medium text-zinc-100">
                      {TRIGGER_LABELS[log.triggerType] ?? log.triggerType}
                    </span>
                  </div>
                  <p className="text-zinc-300">
                    {log.recipientName}
                    {log.recipientContact ? ` · ${log.recipientContact}` : ''}
                  </p>
                  {log.errorMessage && (
                    <p className="text-rose-300">{log.errorMessage}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {log.whatsappUrl && (
                    <a
                      href={log.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2 py-1 text-[11px] text-emerald-400 hover:border-emerald-500/40"
                    >
                      <span>Open wa.me</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                  <span className="text-[11px] text-zinc-500">
                    {formatKolkata(log.createdAt)}
                  </span>
                </div>
              </div>
            ))}
            {total > 0 && (
              <Pagination
                page={page}
                totalPages={totalPages}
                total={total}
                pageSize={limit}
                onPageChange={setPage}
                onPageSizeChange={(next) => {
                  setLimit(next);
                  setPage(1);
                }}
              />
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
