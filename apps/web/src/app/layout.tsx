import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { AppNavigation } from '../components/AppNavigation';
import { Suspense } from 'react';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Nexestate - Property & Multi-Business Management System',
  description: "Owner's private property and multi-business management system",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100 selection:bg-indigo-500 selection:text-white">
        <Suspense fallback={<div className="h-16 bg-zinc-950 border-b border-zinc-800" />}>
          <AppNavigation />
        </Suspense>
        <div className="flex-1 flex flex-col">{children}</div>
        <footer className="border-t border-zinc-900 bg-zinc-950/60 px-6 py-4 text-center text-xs text-zinc-600 print:hidden">
          Nexestate • Property Foundation & System of Record • India (INR ₹, Asia/Kolkata)
        </footer>
      </body>
    </html>
  );
}
