import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PosOperationsHub } from '@nexestate/pos-ui';
import { Skeleton } from '@/components/ui';

export const metadata: Metadata = {
  title: 'POS Operations',
};

export const instant = false;

export default async function PosOpsPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return (
    <Suspense fallback={<Skeleton className="h-48 w-full m-6" />}>
      <PosOperationsHub businessId={decodeURIComponent(businessId)} />
    </Suspense>
  );
}
