import type { Metadata, Viewport } from 'next';
import { publicEnv } from '../lib/env';
import './globals.css';
import { AuthProvider } from '../context/auth-context';
import { ImpersonationProvider } from '@nexestate/auth';
import { ConfirmProvider, ToastProvider } from '../components/ui';
import { THEME_BOOTSTRAP_SCRIPT } from '../lib/theme';

export const metadata: Metadata = {
  metadataBase: new URL(
    publicEnv.NEXT_PUBLIC_SITE_URL ??
      publicEnv.NEXT_PUBLIC_APP_URL ??
      'http://localhost:3001',
  ),
  title: {
    default: 'Nexestate POS — Billing, Inventory & GST Invoices',
    template: '%s | Nexestate POS',
  },
  description:
    'Fast retail, store, and cafe point-of-sale counter with barcode scanning, tax invoices, and daily cash reconciliation.',
  applicationName: 'Nexestate POS',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'dark',
  themeColor: '#09090b',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="h-full antialiased"
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100 font-sans antialiased selection:bg-emerald-500/30 selection:text-emerald-100">
        <AuthProvider>
          <ImpersonationProvider>
            <ToastProvider>
              <ConfirmProvider>{children}</ConfirmProvider>
            </ToastProvider>
          </ImpersonationProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
