import type { NextConfig } from "next";

const apiOrigin = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000")
  .trim()
  .replace(/\/+$/, "");
const proxyApi = process.env.NEXT_PUBLIC_API_PROXY !== "false";

const nextConfig: NextConfig = {
  /* config options here */
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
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
