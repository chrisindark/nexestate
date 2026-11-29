import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Businesses',
};

export default function BusinessesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
