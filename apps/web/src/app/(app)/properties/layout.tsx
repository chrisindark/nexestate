import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Properties',
};

export default function PropertiesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
