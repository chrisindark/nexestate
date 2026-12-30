import type { Metadata, Viewport } from 'next';
import { publicEnv } from '../lib/env';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import { AuthProvider } from '../context/auth-context';
import { ImpersonationProvider } from '@nexestate/auth';
import { ConfirmProvider, ToastProvider } from '../components/ui';
import { HospitalityOfflineCleanup } from '../components/HospitalityOfflineCleanup';
import { THEME_BOOTSTRAP_SCRIPT } from '../lib/theme';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL(publicEnv.NEXT_PUBLIC_SITE_URL ?? publicEnv.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'),
  title: {
    default: 'Nexestate — Property & Business Operations',
    template: '%s | Nexestate',
  },
  description:
    'Organize properties, buildings, floors, and spaces alongside daily shop billing, inventory, and cash registers.',
  applicationName: 'Nexestate',
  openGraph: {
    type: 'website',
    siteName: 'Nexestate',
    title: 'Nexestate — Property & Business Operations',
    description:
      'Private workspace for managing commercial and residential portfolios, business occupancy, and daily point-of-sale operations.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Nexestate — Property & Business Operations',
    description:
      'Manage your properties, spaces, business occupancy, and daily shop billing from one calm workspace.',
  },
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
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100 font-sans antialiased selection:bg-emerald-500/30 selection:text-emerald-100">
        <AuthProvider>
          <HospitalityOfflineCleanup />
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
