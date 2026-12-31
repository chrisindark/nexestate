# syntax=docker/dockerfile:1

FROM node:26-alpine AS base
WORKDIR /app
RUN npm install -g pnpm@11.22.0 --no-audit --no-fund

FROM base AS builder
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/package.json
COPY packages/types/package.json ./packages/types/package.json
# The API build script invokes the repo-root runtime boot check.
COPY scripts ./scripts

RUN pnpm install --filter api... --frozen-lockfile

COPY packages/types ./packages/types
COPY apps/api ./apps/api
RUN pnpm --filter api run build \
  && pnpm --filter api deploy --prod --legacy /prod/api

FROM node:26-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000

COPY --from=builder --chown=node:node /prod/api/node_modules ./node_modules
COPY --from=builder --chown=node:node /prod/api/package.json ./package.json
COPY --from=builder --chown=node:node /app/apps/api/dist ./dist
COPY --from=builder --chown=node:node /app/apps/api/migrations ./migrations
COPY --from=builder --chown=node:node /app/apps/api/scripts ./scripts

USER node
EXPOSE 4000

# Compose readiness probe (checks database); deploy platforms use /api/v1/health/live.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/main.js"]
