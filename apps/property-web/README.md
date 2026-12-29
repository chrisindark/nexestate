# Nexestate Property Web (`apps/property-web`)

Frontend workspace for Nexestate — an owner's private property, business occupancy, and daily point-of-sale management system built with Next.js App Router, React, TypeScript, and Tailwind CSS v4.

## Key Capabilities

- **Portfolio & Hierarchy (`/dashboard`, `/properties`, `/properties/[id]`):** Manage properties, buildings, floors, and rentable/operated spaces (`SHOP`, `FLAT`, `OFFICE`, `WAREHOUSE`, `PARKING`, `ROOM`, `OTHER`) with occupancy tracking.
- **Business Registry (`/businesses`):** Track owner-operated and leased businesses, search and filter by type or assignment status, and assign/release physical spaces.
- **Point of Sale (`/pos`):** Barcode/SKU billing, stock-enforced cart, thermal receipt printing, inventory stock & low-stock tracking, and daily expenses & cash drawer reconciliation.
- **Authentication & Settings (`/login`, `/signup`, `/settings`):** Supabase email/password & OAuth authentication, organization-scoped profile updates, and password management.

## Development Commands

From the repository root:

```bash
# Start web + API together
pnpm dev

# Start only the web app
pnpm --filter property-web run dev

# Lint and production build
pnpm --filter property-web run lint
pnpm --filter property-web run build
```

## Environment Variables

Configure `apps/property-web/.env.local` (or deployment environment):

- `NEXT_PUBLIC_API_URL` — Backend API origin, e.g. `https://api.example.com` (defaults to `http://localhost:4000`). Requests are made same-origin to `/api/*` and proxied by `next.config.ts` to `WEB_API_PROXY_URL` when set (Docker Compose uses `http://api:4000`), otherwise to this origin. Set `NEXT_PUBLIC_API_PROXY=false` to call the origin directly instead.
- `NEXT_PUBLIC_API_CACHE_TTL_MS` — Client-side read cache TTL in milliseconds (defaults to `15000`). Set `NEXT_PUBLIC_API_CACHE_ENABLED=false` to disable the cache.
- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable public key (`sb_publishable_...`; legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` also supported)
