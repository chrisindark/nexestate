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
const posAppOrigin = (
  publicEnv.NEXT_PUBLIC_POS_URL?.trim() ||
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:3001")
).replace(/\/+$/, "");
const pmsAppOrigin = (
  publicEnv.NEXT_PUBLIC_PMS_URL?.trim() ||
  (process.env.NODE_ENV === "production" ? "" : "http://localhost:3002")
).replace(/\/+$/, "");

const contentSecurityPolicy = buildContentSecurityPolicy({
  apiUrl: apiOrigin,
  supabaseUrl: publicEnv.NEXT_PUBLIC_SUPABASE_URL,
  sentryDsn: publicEnv.NEXT_PUBLIC_SENTRY_DSN,
  proxyApi,
  isDevelopment: process.env.NODE_ENV !== "production",
});

const nextConfig: NextConfig = {
  /* config options here */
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
            value: "camera=(self), microphone=(), geolocation=()",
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
  async redirects() {
    const redirects: Array<{
      source: string;
      destination: string;
      permanent: boolean;
    }> = [];
    if (posAppOrigin) {
      redirects.push(
        {
          source: "/pos/checkout",
          destination: `${posAppOrigin}/checkout`,
          permanent: false,
        },
        {
          source: "/pos",
          destination: `${posAppOrigin}/pos`,
          permanent: false,
        },
        {
          source: "/pos/:path*",
          destination: `${posAppOrigin}/pos/:path*`,
          permanent: false,
        },
      );
    }
    if (pmsAppOrigin) {
      for (const prefix of ["/lodge", "/dormitory"]) {
        redirects.push(
          {
            source: prefix,
            destination: `${pmsAppOrigin}${prefix}`,
            permanent: false,
          },
          {
            source: `${prefix}/:path*`,
            destination: `${pmsAppOrigin}${prefix}/:path*`,
            permanent: false,
          },
        );
      }
    }
    return redirects;
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Source-map upload happens only when SENTRY_ORG / SENTRY_PROJECT /
// SENTRY_AUTH_TOKEN are set (Vercel production envs); local and CI builds
// without them skip upload and still succeed. See docs/observability.md.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
});
