import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Point of Sale',
};

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
