'use client';

import React, { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import { getDefaultLandingRoute, isRouteEnabled } from '@/lib/workspace-access';
import { GuidedImporter } from '@/components/imports/GuidedImporter';
import { LinkButton, PageHeader, Skeleton } from '@/components/ui';
import type { ImportEntityType } from '@/types';

const VALID_ENTITIES = new Set<ImportEntityType>([
  'properties',
  'buildings',
  'spaces',
  'tenants',
  'leases',
  'products',
]);

function ImportPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, isLoading: authLoading } = useAuth();

  const rawEntity = searchParams.get('entity') as ImportEntityType | null;
  const initialEntity =
    rawEntity && VALID_ENTITIES.has(rawEntity) ? rawEntity : undefined;

  useEffect(() => {
    if (!authLoading && profile && !isRouteEnabled(profile, '/import')) {
      router.replace(getDefaultLandingRoute(profile));
    }
  }, [authLoading, profile, router]);

  if (authLoading) {
    return (
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="p-4 sm:p-6 max-w-4xl mx-auto">
        <PageHeader
          title="Bulk CSV & Excel Import"
          description="Sign in to upload properties, tenants, leases, or POS products."
        />
        <LinkButton href="/login?next=/import" variant="primary" size="md">
          Sign in to continue
        </LinkButton>
      </div>
    );
  }

  const handleEntityChange = (entity: ImportEntityType) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('entity', entity);
    router.replace(`/import?${params.toString()}`, { scroll: false });
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
      <PageHeader
        title="Bulk CSV & Excel Import"
        description="Migrate spreadsheets or Tally registers with dry-run validation and row-level error reporting."
        breadcrumbs={[
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Bulk Import' },
        ]}
      />
      <GuidedImporter
        initialEntityType={initialEntity}
        onEntityChange={handleEntityChange}
      />
    </div>
  );
}

export default function ImportPage() {
  return (
    <Suspense
      fallback={
        <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-72 w-full" />
        </div>
      }
    >
      <ImportPageInner />
    </Suspense>
  );
}
