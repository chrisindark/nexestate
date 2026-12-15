# syntax=docker/dockerfile:1

FROM node:26-alpine AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.22.0 --activate

FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/property-web/package.json ./apps/property-web/
# Web source re-exports shared code from the workspace packages.
COPY packages ./packages

RUN pnpm install --filter property-web... --frozen-lockfile

COPY apps/property-web ./apps/property-web

# Next.js inlines NEXT_PUBLIC_* variables at build time.
# Pass these as build args on Render/Railway or CI.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_API_PROXY
ARG NEXT_PUBLIC_API_CACHE_TTL_MS
ARG NEXT_PUBLIC_API_CACHE_ENABLED
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SUPABASE_OAUTH_PROVIDERS
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_PROXY=$NEXT_PUBLIC_API_PROXY
ENV NEXT_PUBLIC_API_CACHE_TTL_MS=$NEXT_PUBLIC_API_CACHE_TTL_MS
ENV NEXT_PUBLIC_API_CACHE_ENABLED=$NEXT_PUBLIC_API_CACHE_ENABLED
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_OAUTH_PROVIDERS=$NEXT_PUBLIC_SUPABASE_OAUTH_PROVIDERS
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter property-web run build

FROM node:26-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

COPY --from=builder --chown=node:node /app/apps/property-web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/property-web/.next/static ./apps/property-web/.next/static
COPY --from=builder --chown=node:node /app/apps/property-web/public ./apps/property-web/public

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/property-web/server.js"]
