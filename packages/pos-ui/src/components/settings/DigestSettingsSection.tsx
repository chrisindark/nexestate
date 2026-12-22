'use client';

import React, { useEffect, useState } from 'react';
import { Mail, Save, Send } from 'lucide-react';
import {
  fetchDigestLogs,
  fetchDigestPreview,
  fetchDigestSettings,
  formatMoney,
  sendDigestNow,
  updateDigestSettings,
} from '@nexestate/api-client';
import { useAuth, isOwnerProfile } from '@nexestate/auth';
import type {
  OwnerDigestFrequency,
  OwnerDigestLog,
  OwnerDigestSummary,
} from '@nexestate/types';
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
  Skeleton,
  useToast,
} from '@nexestate/ui';

export function DigestSettingsSection() {
  const { profile } = useAuth();
  const toast = useToast();
  const canEdit = isOwnerProfile(profile);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [frequency, setFrequency] = useState<OwnerDigestFrequency>('weekly');
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [recipientsRaw, setRecipientsRaw] = useState('');
  const [includePosRevenue, setIncludePosRevenue] = useState(true);
  const [includeMaintenance, setIncludeMaintenance] = useState(true);
  const [includeExpenses, setIncludeExpenses] = useState(true);
  const [preview, setPreview] = useState<OwnerDigestSummary | null>(null);
  const [logs, setLogs] = useState<OwnerDigestLog[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchDigestSettings(),
      fetchDigestPreview().catch(() => null),
      fetchDigestLogs().catch(() => []),
    ])
      .then(([settings, sum, logRows]) => {
        if (!active) return;
        setEnabled(settings.enabled);
        setFrequency(settings.frequency);
        setDayOfWeek(settings.dayOfWeek);
        setDayOfMonth(settings.dayOfMonth);
        setRecipientsRaw(settings.recipientEmails.join(', '));
        setIncludePosRevenue(settings.includePosRevenue);
        setIncludeMaintenance(settings.includeMaintenance);
        setIncludeExpenses(settings.includeExpenses);
        setPreview(sum);
        setLogs(logRows);
      })
      .catch(() => {
        if (!active) return;
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const parseRecipients = () =>
    recipientsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateDigestSettings({
        enabled,
        frequency,
        dayOfWeek,
        dayOfMonth,
        recipientEmails: parseRecipients(),
        includePosRevenue,
        includeMaintenance,
        includeExpenses,
      });
      setRecipientsRaw(updated.recipientEmails.join(', '));
      toast.success('Owner digest settings saved');
    } catch (err) {
      toast.error(
        'Could not save digest settings',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSendNow = async () => {
    setSending(true);
    try {
      const log = await sendDigestNow();
      setLogs((prev) => [log, ...prev]);
      if (log.status === 'sent') {
        toast.success('Owner digest sent');
      } else if (log.status === 'skipped') {
        toast.info('Digest skipped', log.errorMessage ?? 'Mail provider not configured');
      } else {
        toast.error('Digest failed', log.errorMessage ?? undefined);
      }
    } catch (err) {
      toast.error(
        'Could not send digest',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return (
      <Card padding="lg" className="space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-24 w-full" />
      </Card>
    );
  }

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Mail className="w-4 h-4 text-emerald-400 mt-1 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Automated Owner Digests
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Weekly or monthly email summary covering collections, pending dues, occupancy, POS revenue, maintenance tickets, and expenses.
            </p>
          </div>
        </div>
        {canEdit && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={sending}
            onClick={handleSendNow}
          >
            <Send className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            Send now
          </Button>
        )}
      </div>

      {preview && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">Collected (7d)</p>
            <p className="text-sm font-semibold text-emerald-400 mt-1">
              {formatMoney(preview.totalCollectedPaise, { currency: preview.currency })}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">Pending Dues</p>
            <p className="text-sm font-semibold text-amber-400 mt-1">
              {formatMoney(preview.pendingDuesPaise, { currency: preview.currency })}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">Occupancy</p>
            <p className="text-sm font-semibold text-zinc-100 mt-1">
              {preview.occupancyPercent}% ({preview.occupiedSpaces}/{preview.totalSpaces})
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500">Open Tickets</p>
            <p className="text-sm font-semibold text-zinc-100 mt-1">
              {preview.openMaintenanceTickets}
            </p>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Schedule status">
            <Select
              value={enabled ? 'enabled' : 'disabled'}
              onChange={(e) => setEnabled(e.target.value === 'enabled')}
              disabled={!canEdit}
            >
              <option value="disabled">Paused</option>
              <option value="enabled">Enabled</option>
            </Select>
          </Field>

          <Field label="Frequency">
            <Select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as OwnerDigestFrequency)}
              disabled={!canEdit}
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </Select>
          </Field>

          {frequency === 'weekly' ? (
            <Field label="Day of week">
              <Select
                value={String(dayOfWeek)}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
                disabled={!canEdit}
              >
                <option value="0">Sunday</option>
                <option value="1">Monday</option>
                <option value="2">Tuesday</option>
                <option value="3">Wednesday</option>
                <option value="4">Thursday</option>
                <option value="5">Friday</option>
                <option value="6">Saturday</option>
              </Select>
            </Field>
          ) : (
            <Field label="Day of month (1-28)">
              <Input
                type="number"
                min={1}
                max={28}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Number(e.target.value))}
                disabled={!canEdit}
              />
            </Field>
          )}
        </div>

        <Field
          label="Recipient emails (comma-separated)"
          hint="Leave blank to send to active workspace owners."
        >
          <Input
            value={recipientsRaw}
            onChange={(e) => setRecipientsRaw(e.target.value)}
            placeholder="owner@example.com, partner@example.com"
            disabled={!canEdit}
          />
        </Field>

        <div className="flex flex-wrap gap-5 text-xs text-zinc-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includePosRevenue}
              onChange={(e) => setIncludePosRevenue(e.target.checked)}
              disabled={!canEdit}
            />
            Include POS / Cafe revenue
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeMaintenance}
              onChange={(e) => setIncludeMaintenance(e.target.checked)}
              disabled={!canEdit}
            />
            Include maintenance summary
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={includeExpenses}
              onChange={(e) => setIncludeExpenses(e.target.checked)}
              disabled={!canEdit}
            />
            Include top expenses
          </label>
        </div>

        {canEdit && (
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={saving}>
              <Save className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Save digest settings
            </Button>
          </div>
        )}
      </form>

      {logs.length > 0 && (
        <div className="border-t border-zinc-800/80 pt-3 space-y-2">
          <p className="text-xs font-medium text-zinc-400">Recent deliveries</p>
          <div className="space-y-1.5">
            {logs.slice(0, 5).map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/60 bg-zinc-950/50 px-3 py-2 text-xs"
              >
                <span className="text-zinc-200">{log.subject}</span>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      log.status === 'sent'
                        ? 'success'
                        : log.status === 'failed'
                          ? 'danger'
                          : 'neutral'
                    }
                  >
                    {log.status}
                  </Badge>
                  <span className="text-zinc-500">
                    {log.periodStart} → {log.periodEnd}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
