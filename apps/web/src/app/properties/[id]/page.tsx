import React, { Suspense } from 'react';
import PropertyHierarchyClient from './PropertyHierarchyClient';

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
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1">
          <div className="h-64 rounded-3xl bg-zinc-900/40 border border-zinc-800 animate-pulse" />
        </div>
      }
    >
      <PropertyHierarchyClient propertyId={id} />
    </Suspense>
  );
}
