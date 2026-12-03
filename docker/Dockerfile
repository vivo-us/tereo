# syntax=docker/dockerfile:1
#
# tereo. Builds from source; run from the repo root:
#
#   docker build -f docker/Dockerfile -t tereo .
#
# Two images. The app image runs every role: ROLE=all (default), api, or
# worker, and carries the admin UI's build, which core serves at the root. The
# migrate image (the `migrate` stage) runs `./migrate-and-seed.sh`: compose's
# `migrate` service, or the chart's hook Job.

# ---------------------------------------------------------------------------
# UI: the admin UI's build (base /). No VITE_CORE_URL: the build calls core on
# its own origin. Static files: built once, on the build machine's platform.
# ---------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:26-alpine AS ui

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/tereo-ui/package.json ./packages/tereo-ui/
COPY packages/tereo-react/package.json ./packages/tereo-react/
COPY packages/tereo-sdk/package.json ./packages/tereo-sdk/

RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    npm ci --workspace=tereo-ui

# @tereo-io/react imports the SDK's realtime module: built first.
COPY packages/tereo-sdk/tsconfig.json packages/tereo-sdk/tsconfig.realtime.json ./packages/tereo-sdk/
COPY packages/tereo-sdk/src/realtime.ts ./packages/tereo-sdk/src/
RUN npx tsc -p packages/tereo-sdk/tsconfig.realtime.json

COPY packages/tereo-ui ./packages/tereo-ui
# The UI builds @tereo-io/react from its source.
COPY packages/tereo-react/tsconfig.json ./packages/tereo-react/
COPY packages/tereo-react/src ./packages/tereo-react/src
# The UI build's openapi:sync copies core's bundled spec for the API docs page.
COPY packages/tereo/openapi ./packages/tereo/openapi

RUN npm run build -w tereo-ui

# ---------------------------------------------------------------------------
# Build: core, compiled with dev dependencies. Its output (compiled JS and the
# Prisma client, JS and WebAssembly) runs on any platform, so it is built once,
# on the build machine's: Prisma's schema parser fails under QEMU on Node 26,
# and emulation is slow.
# ---------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:26-alpine AS build

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/tereo/package.json ./packages/tereo/
COPY packages/tereo-sdk/package.json ./packages/tereo-sdk/
COPY packages/tereo/prisma.config.ts ./packages/tereo/
COPY packages/tereo/prisma ./packages/tereo/prisma/

RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    npm ci --workspace=tereo

RUN cd packages/tereo && npx prisma generate

# Core imports the SDK's realtime module (`@tereo-io/sdk/realtime`): built first.
COPY packages/tereo-sdk/tsconfig.json packages/tereo-sdk/tsconfig.realtime.json ./packages/tereo-sdk/
COPY packages/tereo-sdk/src/realtime.ts ./packages/tereo-sdk/src/
RUN npx tsc -p packages/tereo-sdk/tsconfig.realtime.json

COPY packages/tereo/tsconfig.json ./packages/tereo/
COPY packages/tereo/src ./packages/tereo/src

RUN npx tsc -b packages/tereo

# ---------------------------------------------------------------------------
# Migrate: ghcr.io/vivo-us/tereo-migrate. Applies migrations with the Prisma
# CLI, then runs the idempotent seed, which is core's compiled code. Run once
# per deploy (compose's `migrate` service, the chart's hook Job), never by
# the app image.
# ---------------------------------------------------------------------------
FROM node:26-alpine AS migrate

WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/tereo/package.json ./packages/tereo/
COPY packages/tereo-sdk/package.json ./packages/tereo-sdk/

RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    npm ci --workspace=tereo && \
    cd packages/tereo && npx --no-install prisma --version

COPY packages/tereo/prisma.config.ts ./packages/tereo/
COPY packages/tereo/prisma ./packages/tereo/prisma/
COPY --from=build /app/packages/tereo/prisma/generated ./packages/tereo/prisma/generated
COPY --from=build /app/packages/tereo-sdk/dist ./packages/tereo-sdk/dist
COPY --from=build /app/packages/tereo/dist ./packages/tereo/dist
COPY docker/migrate-and-seed.sh ./packages/tereo/

RUN chmod +x packages/tereo/migrate-and-seed.sh && \
    addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

USER nodejs

WORKDIR /app/packages/tereo

ENV NODE_ENV=production

CMD ["./migrate-and-seed.sh"]

# ---------------------------------------------------------------------------
# Runtime: production dependencies and compiled output only.
# ---------------------------------------------------------------------------
FROM node:26-alpine AS runtime

WORKDIR /app

# dumb-init for signal handling, wget for the health check.
RUN apk add --no-cache dumb-init wget

COPY package.json package-lock.json ./
COPY packages/tereo/package.json ./packages/tereo/
COPY packages/tereo-sdk/package.json ./packages/tereo-sdk/

# No Prisma CLI here (it is a dev dependency): migrations run from the
# migrate image. The client was generated in the build stage.
# --omit=dev keeps what the lockfile marks devOptional: dev dependencies that
# a production one also names as an optional peer, as @prisma/client does the
# Prisma CLI. --omit=optional would drop them, but also sharp's native
# binaries, so they are removed here, with the bin links left dangling.
RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    npm ci --workspace=tereo --omit=dev && \
    node -e ' \
      const fs = require("node:fs"); \
      const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8")); \
      for (const [path, meta] of Object.entries(lock.packages)) \
        if (meta.devOptional) fs.rmSync(path, { recursive: true, force: true }); \
      for (const dir of ["node_modules/.bin", "packages/tereo/node_modules/.bin"]) \
        for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) \
          if (!fs.existsSync(dir + "/" + name)) fs.unlinkSync(dir + "/" + name); \
    ' && \
    ! test -e node_modules/prisma

COPY --from=build /app/packages/tereo/prisma/generated ./packages/tereo/prisma/generated
COPY --from=build /app/packages/tereo-sdk/dist ./packages/tereo-sdk/dist
COPY --from=build /app/packages/tereo/dist ./packages/tereo/dist
# UI_DIST_PATH's default: the UI's build beside core, as in the monorepo.
COPY --from=ui /app/packages/tereo-ui/dist ./packages/tereo-ui/dist

# File storage lives on a volume; only it is writable by the app user.
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001 && \
    mkdir -p /app/storage/temp && \
    chown -R nodejs:nodejs /app/storage

USER nodejs

WORKDIR /app/packages/tereo

# Production unless overridden: JSON logs, secure cookies, exit on uncaught
# errors, and the PUBLIC_URL / TRUST_PROXY / CORS_ALLOWED_ORIGINS checks.
# docker-compose.yml sets development for its localhost stack.
ENV NODE_ENV=production
# Boot OpenTelemetry before any app code. A no-op without an OTLP endpoint.
ENV NODE_OPTIONS="--import ./dist/telemetry/register.js"
ENV OTEL_SERVICE_NAME="tereo"
ENV FILE_SERVICE_STORAGE_PATH="/app/storage"
ENV FILE_SERVICE_TEMP_PATH="/app/storage/temp"

VOLUME ["/app/storage"]

# Readiness, not the dependency probe: a Postgres outage must not restart
# every container. ROLE=worker has no API; it answers on WORKER_HEALTH_PORT.
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD if [ "$ROLE" = "worker" ]; then port="${WORKER_HEALTH_PORT:-4002}"; \
      else port="${PORT:-4001}"; fi; \
      wget --quiet --tries=1 --spider "http://localhost:$port/health/ready" || exit 1

EXPOSE 4001 4002

ENTRYPOINT ["dumb-init", "--"]

CMD ["node", "dist/index.js"]
