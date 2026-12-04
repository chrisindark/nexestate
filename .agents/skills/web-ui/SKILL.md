---
name: web-ui
description: Guidelines for Next.js 16 App Router, Supabase SSR session proxy, security headers, and POS camera features in apps/property-web.
---

# Next.js 16 Frontend (`apps/property-web`)

`apps/property-web` is a Next.js 16 App Router app (React 19, Tailwind CSS v4, `@supabase/ssr`, `@zxing/browser`, Vitest).

## 1. Layout & Key Files
- `apps/property-web/src/proxy.ts` — Next.js 16 `proxy` refreshing Supabase SSR cookies and redirecting unauthenticated users from protected prefixes (`/dashboard`, `/properties`, `/businesses`, `/tenants`, `/leases`, `/rent`, `/finance`, `/lodge`, `/dormitory`, `/pos`, `/settings`, `/help`) to `/login`.
- `apps/property-web/next.config.ts` — Enables `output: "standalone"`, `poweredByHeader: false`, `/api/:path*` rewrites, and global security headers.
- `apps/property-web/src/components/CameraBarcodeModal.tsx` — Uses `navigator.mediaDevices.getUserMedia` + `@zxing/browser`. Keep `Permissions-Policy` at `camera=(self)` (never `camera=()`) or POS scanning breaks.
- `packages/{types,supabase,api-client,auth,ui}` — Shared code consumed by this app and future apps. App `src/types.ts`, `src/lib/{api,user-api,api-cache,auth-errors,two-factor-api,two-factor-grant,supabase,supabase-server,theme}.ts`, `src/context/auth-context.tsx`, and `src/components/ui/index.ts` are thin re-export barrels; edit the package sources instead.
- `apps/property-web/src/tests/` — All `*.spec.ts` files live here, not next to the code they test.

## 2. Rules
- Only public values (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_APP_URL`) may use `NEXT_PUBLIC_`. Never expose `SUPABASE_SECRET_KEY` or DB credentials.
- Pin dependencies to exact versions (no `^` or `~`).

## 3. Verification
```bash
pnpm --filter property-web run lint
pnpm --filter property-web run test
pnpm --filter property-web run build
```
