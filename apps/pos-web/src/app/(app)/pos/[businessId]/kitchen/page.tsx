import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { KitchenDisplayBoard } from '@nexestate/pos-ui';
import { Skeleton } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Kitchen Display (KDS)',
};

export const instant = false;

export default async function PosKitchenPage({
  params,
}: {
  params: Promise<{ businessId: string }>;
}) {
  const { businessId } = await params;
  return (
    <Suspense fallback={<Skeleton className="h-48 w-full m-6" />}>
      <KitchenDisplayBoard businessId={decodeURIComponent(businessId)} />
    </Suspense>
  );
}
