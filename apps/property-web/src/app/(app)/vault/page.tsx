'use client';

import React from 'react';
import { FolderLock } from 'lucide-react';
import { DocumentVaultPanel } from '@nexestate/pos-ui';
import { Card, PageHeader } from '@/components/ui';

export default function DocumentVaultPage() {
  return (
    <main
      id="main-content"
      className="max-w-5xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6"
    >
      <PageHeader
        title="Document Vault"
        description="Private workspace storage for tenant KYC docs, signed agreements, lodge guest IDs, supplier bills, and support screenshots—scoped strictly to your organization and metered under plan storage limits."
        actions={
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
            <FolderLock className="w-4 h-4" aria-hidden="true" />
            <span>Private Bucket · RLS Isolated</span>
          </div>
        }
      />

      <Card padding="lg">
        <DocumentVaultPanel allowEntityFilter />
      </Card>
    </main>
  );
}
