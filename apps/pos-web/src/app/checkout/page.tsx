'use client';

import React, { Suspense } from 'react';
import { StandaloneCheckoutClient } from '@nexestate/pos-ui';
import { PosUserMenu } from '@/components/PosUserMenu';
import { Skeleton } from '@/components/ui';

export default function PosCheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 p-6">
          <Skeleton className="h-14 rounded-xl mb-6" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      }
    >
      <StandaloneCheckoutClient
        title="Nexestate POS Counter"
        getWorkspaceHref={(id) => (id ? `/pos/${encodeURIComponent(id)}` : '/pos')}
        workspaceBackLabel="Back to POS Workspace"
        businessesHref="/shops"
        headerRightSlot={<PosUserMenu />}
      />
    </Suspense>
  );
}
