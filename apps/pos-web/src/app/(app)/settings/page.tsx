'use client';

import React from 'react';
import { ActiveSessionsSection } from '@/components/settings/ActiveSessionsSection';
import { AuditLogSection } from '@/components/settings/AuditLogSection';
import { NotificationSettingsSection } from '@/components/settings/NotificationSettingsSection';
import { DigestSettingsSection } from '@/components/settings/DigestSettingsSection';
import { LocalizationSettingsSection } from '@/components/settings/LocalizationSettingsSection';
import { TaxProfileSection } from '@/components/settings/TaxProfileSection';
import { AccountantPackSection } from '@/components/settings/AccountantPackSection';
import { TwoFactorSection } from '@/components/settings/TwoFactorSection';
import { PasswordSettingsSection } from '@/components/settings/PasswordSettingsSection';
import { UsageQuotasSection } from '@/components/settings/UsageQuotasSection';
import { SupportSection } from '@/components/SupportSection';
import { PageHeader } from '@/components/ui';

export default function PosSettingsPage() {
  return (
    <main id="main-content" className="max-w-4xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 space-y-6">
      <PageHeader
        title="Account & Counter Settings"
        description="Manage workspace plan limits, password, two-factor security, active devices, audit logs, and support tickets."
        breadcrumbs={[
          { label: 'POS Counter', href: '/pos' },
          { label: 'Settings' },
        ]}
      />

      <UsageQuotasSection />
      <TwoFactorSection />
      <PasswordSettingsSection />
      <ActiveSessionsSection />
      <NotificationSettingsSection />
      <DigestSettingsSection />
      <LocalizationSettingsSection />
      <TaxProfileSection />
      <AccountantPackSection />
      <AuditLogSection />
      <SupportSection />
    </main>
  );
}
