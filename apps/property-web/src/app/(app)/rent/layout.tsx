import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Rent & Arrears',
};

export default function RentLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
