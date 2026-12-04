import type { NextConfig } from "next";

const apiOrigin = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000")
  .trim()
  .replace(/\/+$/, "");
const proxyApi = process.env.NEXT_PUBLIC_API_PROXY !== "false";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  poweredByHeader: false,
  transpilePackages: [
    "@nexestate/types",
    "@nexestate/supabase",
    "@nexestate/api-client",
    "@nexestate/auth",
    "@nexestate/ui",
  ],
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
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
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
