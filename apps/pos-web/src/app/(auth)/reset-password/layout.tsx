import type { Metadata } from 'next';
import React from 'react';

export const metadata: Metadata = {
  title: 'Set New Password',
};

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
