'use client';

import React, { useEffect, useState } from 'react';
import { Globe, Save } from 'lucide-react';
import {
  fetchOrganizationLocale,
  formatMoney,
  formatTimestamp,
  updateOrganizationLocale,
} from '@nexestate/api-client';
import { useAuth, isOwnerProfile } from '@nexestate/auth';
import {
  Button,
  Card,
  Field,
  Input,
  Select,
  Skeleton,
  useToast,
} from '@nexestate/ui';

const COMMON_CURRENCIES = [
  { code: 'INR', label: 'INR — Indian Rupee (₹)' },
  { code: 'USD', label: 'USD — US Dollar ($)' },
  { code: 'EUR', label: 'EUR — Euro (€)' },
  { code: 'GBP', label: 'GBP — British Pound (£)' },
  { code: 'AED', label: 'AED — UAE Dirham' },
  { code: 'SGD', label: 'SGD — Singapore Dollar' },
  { code: 'AUD', label: 'AUD — Australian Dollar' },
  { code: 'CAD', label: 'CAD — Canadian Dollar' },
];

const COMMON_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
];

const COMMON_LOCALES = [
  { value: 'en-IN', label: 'English (India) — en-IN' },
  { value: 'en-US', label: 'English (US) — en-US' },
  { value: 'en-GB', label: 'English (UK) — en-GB' },
  { value: 'hi-IN', label: 'Hindi (India) — hi-IN' },
  { value: 'ar-AE', label: 'Arabic (UAE) — ar-AE' },
  { value: 'de-DE', label: 'German — de-DE' },
];

export function LocalizationSettingsSection() {
  const { profile } = useAuth();
  const toast = useToast();
  const canEdit = isOwnerProfile(profile);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [defaultCurrency, setDefaultCurrency] = useState('INR');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [locale, setLocale] = useState('en-IN');

  useEffect(() => {
    let active = true;
    fetchOrganizationLocale()
      .then((data) => {
        if (!active) return;
        setDefaultCurrency(data.defaultCurrency || 'INR');
        setTimezone(data.timezone || 'Asia/Kolkata');
        setLocale(data.locale || 'en-IN');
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await updateOrganizationLocale({
        defaultCurrency: defaultCurrency.trim().toUpperCase(),
        timezone: timezone.trim(),
        locale: locale.trim(),
      });
      setDefaultCurrency(updated.defaultCurrency);
      setTimezone(updated.timezone);
      setLocale(updated.locale);
      toast.success('Regional settings saved');
    } catch (err) {
      toast.error(
        'Could not update regional settings',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Card padding="lg" className="space-y-3">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-16 w-full" />
      </Card>
    );
  }

  return (
    <Card padding="lg" className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Globe className="w-4 h-4 text-emerald-400 mt-1 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-zinc-100">
              Currency, Locale &amp; Timezone
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Default currency, number formatting, and display timezone for reports, digests, and self-service portals.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Default currency">
            <Select
              value={defaultCurrency}
              onChange={(e) => setDefaultCurrency(e.target.value)}
              disabled={!canEdit}
            >
              {COMMON_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Display locale">
            <Select
              value={locale}
              onChange={(e) => setLocale(e.target.value)}
              disabled={!canEdit}
            >
              {COMMON_LOCALES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Timezone (IANA)">
            <Input
              list="nexestate-timezones"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              disabled={!canEdit}
              placeholder="Asia/Kolkata"
            />
          </Field>
        </div>

        <datalist id="nexestate-timezones">
          {COMMON_TIMEZONES.map((tz) => (
            <option key={tz} value={tz} />
          ))}
        </datalist>

        <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-300">
          <span>
            Money preview:{' '}
            <strong className="text-zinc-100">
              {formatMoney(125_050, { currency: defaultCurrency, locale })}
            </strong>
          </span>
          <span>
            Date preview:{' '}
            <strong className="text-zinc-100">
              {formatTimestamp(new Date().toISOString(), {
                timeZone: timezone,
                locale,
                includeTime: true,
              })}
            </strong>
          </span>
        </div>

        {canEdit ? (
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={saving}>
              <Save className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
              Save regional settings
            </Button>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">
            Only organization owners can update currency, locale, and timezone settings.
          </p>
        )}
      </form>
    </Card>
  );
}
