# syntax=docker/dockerfile:1
# Integration-test runner for tereo: dev dependencies installed, the
# source copied, and the test suite as the command. Driven by docker/test/run.sh.
FROM node:26-alpine

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/tereo/package.json ./packages/tereo/
COPY packages/tereo-sdk/package.json ./packages/tereo-sdk/
COPY packages/tereo/prisma.config.ts ./packages/tereo/
COPY packages/tereo/prisma ./packages/tereo/prisma/

RUN --mount=type=cache,target=/root/.npm,sharing=shared \
    npm ci --workspace=tereo

RUN cd packages/tereo && npx prisma generate

# Core imports the SDK's realtime module (`@tereo-io/sdk/realtime`).
COPY packages/tereo-sdk/tsconfig.json packages/tereo-sdk/tsconfig.realtime.json ./packages/tereo-sdk/
COPY packages/tereo-sdk/src/realtime.ts ./packages/tereo-sdk/src/
RUN npx tsc -p packages/tereo-sdk/tsconfig.realtime.json

COPY packages/tereo ./packages/tereo

WORKDIR /app/packages/tereo

# globalSetup migrates and seeds the database itself.
CMD ["sh", "-c", "exec npx vitest run --project int ${TEST_SHARD:+--shard=$TEST_SHARD}"]
