import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import PropertyHierarchyClient from './PropertyHierarchyClient';
import { Skeleton } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Property Hierarchy',
};

export const instant = false;

export default async function PropertyHierarchyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <Suspense
      fallback={
        <main id="main-content" className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6">
          <Skeleton className="h-16 rounded-2xl" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-64 rounded-2xl" />
        </main>
      }
    >
      <PropertyHierarchyClient propertyId={id} />
    </Suspense>
  );
}
