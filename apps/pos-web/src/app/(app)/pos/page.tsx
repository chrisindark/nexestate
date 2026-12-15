'use client';

import React, { Suspense } from 'react';
import { PosWorkspaceClient } from '@nexestate/pos-ui';
import { PosOnboardingGate } from '@/components/PosOnboardingGate';
import { Skeleton } from '@/components/ui';

export default function PosCounterPage() {
  return (
    <Suspense
      fallback={
        <main
          id="main-content"
          className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 flex-1 space-y-4"
        >
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </main>
      }
    >
      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-4 print:hidden">
        <PosOnboardingGate />
      </div>
      <PosWorkspaceClient
        basePath="/pos"
        checkoutPath="/checkout"
        businessesHref="/shops"
        helpHref="/settings"
      />
    </Suspense>
  );
}
