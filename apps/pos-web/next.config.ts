import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { buildContentSecurityPolicy } from "./src/lib/csp";
import { publicEnv } from "./src/lib/env";

const apiOrigin = (
  process.env.WEB_API_PROXY_URL ||
  publicEnv.NEXT_PUBLIC_API_URL ||
  "http://localhost:4000"
)
  .trim()
  .replace(/\/+$/, "");
const proxyApi = publicEnv.NEXT_PUBLIC_API_PROXY !== "false";

const contentSecurityPolicy = buildContentSecurityPolicy({
  apiUrl: apiOrigin,
  supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
  sentryDsn: publicEnv.NEXT_PUBLIC_SENTRY_DSN,
  proxyApi,
  isDevelopment: process.env.NODE_ENV !== "production",
});

export const PERMISSIONS_POLICY = "camera=(self), microphone=(), geolocation=()";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  transpilePackages: [
    "@nexestate/types",
    "@nexestate/supabase",
    "@nexestate/api-client",
    "@nexestate/auth",
    "@nexestate/pos-ui",
    "@nexestate/ui",
  ],
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            // Keep camera=(self) for POS barcode scanning via @zxing/browser.
            value: PERMISSIONS_POLICY,
          },
          { key: "X-DNS-Prefetch-Control", value: "off" },
        ],
      },
    ];
  },
  rewrites: async () =>
    proxyApi
      ? [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }]
      : [],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
});
