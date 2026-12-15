'use client';

import React, { Suspense } from 'react';
import { StandaloneCheckoutClient } from '@nexestate/pos-ui';
import { UserMenu } from '@/components/UserMenu';
import { Skeleton } from '@/components/ui';

export default function StandaloneCheckoutPage() {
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
        businessesHref="/businesses?new=1"
        headerRightSlot={<UserMenu />}
      />
    </Suspense>
  );
}
