# Nexestate Web (`apps/web`)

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
pnpm --filter web run dev

# Lint and production build
pnpm --filter web run lint
pnpm --filter web run build
```

## Environment Variables

Configure `apps/web/.env.local` (or deployment environment):

- `NEXT_PUBLIC_API_BASE_URL` — Backend API base URL (defaults to `http://localhost:4000/api/v1`)
- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable public key (`sb_publishable_...`; legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY` also supported)
