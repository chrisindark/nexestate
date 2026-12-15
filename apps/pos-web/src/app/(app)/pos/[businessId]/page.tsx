import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PosWorkspaceClient } from '@nexestate/pos-ui';
import { Skeleton } from '@/components/ui';

export const metadata: Metadata = {
  title: 'POS Counter',
};

export const instant = false;

export default async function BusinessPosCounterPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;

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
      <PosWorkspaceClient
        routeBusinessId={decodeURIComponent(businessId)}
        basePath="/pos"
        checkoutPath="/checkout"
        businessesHref="/shops"
        helpHref="/settings"
      />
    </Suspense>
  );
}
