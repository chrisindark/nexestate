import React from 'react';
import { Skeleton } from '@/components/ui';

export default function AppLoading() {
  return (
    <main
      id="main-content"
      className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 flex-1 space-y-6"
    >
      <Skeleton className="h-14 w-72 rounded-2xl" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-2xl" />
    </main>
  );
}
