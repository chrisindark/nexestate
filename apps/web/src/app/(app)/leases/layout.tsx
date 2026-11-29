import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Leases',
};

export default function LeasesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
