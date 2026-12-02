---
name: web-ui
description: Guidelines for Next.js 16 App Router, Supabase SSR session proxy, security headers, and POS camera features in apps/web.
---

# Next.js 16 Frontend (`apps/web`)

`apps/web` is a Next.js 16 App Router app (React 19, Tailwind CSS v4, `@supabase/ssr`, `@zxing/browser`, Vitest).

## 1. Layout & Key Files
- `apps/web/src/proxy.ts` — Next.js 16 `proxy` refreshing Supabase SSR cookies and redirecting unauthenticated users from protected prefixes (`/dashboard`, `/properties`, `/businesses`, `/tenants`, `/leases`, `/rent`, `/finance`, `/lodge`, `/dormitory`, `/pos`, `/settings`, `/help`) to `/login`.
- `apps/web/next.config.ts` — Enables `output: "standalone"`, `poweredByHeader: false`, `/api/:path*` rewrites, and global security headers.
- `apps/web/src/components/CameraBarcodeModal.tsx` — Uses `navigator.mediaDevices.getUserMedia` + `@zxing/browser`. Keep `Permissions-Policy` at `camera=(self)` (never `camera=()`) or POS scanning breaks.

## 2. Rules
- Only public values (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_APP_URL`) may use `NEXT_PUBLIC_`. Never expose `SUPABASE_SECRET_KEY` or DB credentials.
- Pin dependencies to exact versions (no `^` or `~`).

## 3. Verification
```bash
pnpm --filter web run lint
pnpm --filter web run test
pnpm --filter web run build
```
