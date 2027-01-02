# syntax=docker/dockerfile:1

FROM node:26-alpine AS base
WORKDIR /app
RUN npm install -g pnpm@11.22.0 --no-audit --no-fund

FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/pms-web/package.json ./apps/pms-web/
# PMS web re-exports shared code from the workspace packages.
COPY packages ./packages
# Build scripts resolve app env files before invoking Next.js.
COPY scripts ./scripts

RUN pnpm install --filter pms-web... --frozen-lockfile

COPY apps/pms-web ./apps/pms-web

# Next.js inlines NEXT_PUBLIC_* variables at build time.
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_API_PROXY
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_PROPERTY_URL
ARG NEXT_PUBLIC_POS_URL
ARG NEXT_PUBLIC_PMS_URL
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SUPABASE_OAUTH_PROVIDERS
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_PROXY=$NEXT_PUBLIC_API_PROXY
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_PROPERTY_URL=$NEXT_PUBLIC_PROPERTY_URL
ENV NEXT_PUBLIC_POS_URL=$NEXT_PUBLIC_POS_URL
ENV NEXT_PUBLIC_PMS_URL=$NEXT_PUBLIC_PMS_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_OAUTH_PROVIDERS=$NEXT_PUBLIC_SUPABASE_OAUTH_PROVIDERS
ENV NEXT_TELEMETRY_DISABLED=1

RUN pnpm --filter pms-web run build

FROM node:26-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3002
ENV HOSTNAME=0.0.0.0

COPY --from=builder --chown=node:node /app/apps/pms-web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/pms-web/.next/static ./apps/pms-web/.next/static
USER node
EXPOSE 3002

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3002) + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/pms-web/server.js"]
