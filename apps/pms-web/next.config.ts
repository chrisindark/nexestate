import type { NextConfig } from 'next';
import { buildContentSecurityPolicy } from './src/lib/pms';

const apiOrigin = (
  process.env.WEB_API_PROXY_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  'http://localhost:4000'
)
  .trim()
  .replace(/\/+$/, '');
const proxyApi = process.env.NEXT_PUBLIC_API_PROXY !== 'false';

const contentSecurityPolicy = buildContentSecurityPolicy({
  apiUrl: apiOrigin,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  proxyApi,
  isDevelopment: process.env.NODE_ENV !== 'production',
});

export const PERMISSIONS_POLICY = 'camera=(self), microphone=(), geolocation=()';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  transpilePackages: [
    '@nexestate/types',
    '@nexestate/supabase',
    '@nexestate/api-client',
    '@nexestate/auth',
    '@nexestate/pms-ui',
    '@nexestate/pos-ui',
    '@nexestate/ui',
  ],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: contentSecurityPolicy },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            // Preserve camera for future check-in/ID capture and POS barcode parity.
            value: PERMISSIONS_POLICY,
          },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
        ],
      },
    ];
  },
  rewrites: async () =>
    proxyApi
      ? [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }]
      : [],
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
