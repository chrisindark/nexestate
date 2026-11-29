import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Tenants',
};

export default function TenantsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
