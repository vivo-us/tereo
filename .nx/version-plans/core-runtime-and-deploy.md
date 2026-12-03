---
core: major
"@tereo-io/sdk": minor
"@tereo-io/react": minor
---

Runtime and deployment.

- **Helm chart (breaking values).** Core runs as two Deployments, `api` and `worker`, 2 replicas each, with a PodDisruptionBudget each and preferred pod anti-affinity. `replicaCount`, `resources` and `preStopSleepSeconds` moved under `api`; `worker.enabled` is gone. Old values fail rendering with the new key's name. The files volume defaults to `ReadWriteMany` and must be shared. Probes: startup and liveness `/health/live`, readiness `/health/ready`.
- **Migrate image (breaking for custom deploys).** Migrations and the seed run from `ghcr.io/vivo-us/tereo-migrate` (same tags as the app image); the app image no longer carries the Prisma CLI or `migrate-and-seed.sh`. Jobs or compose files that ran `./migrate-and-seed.sh` in the app image must switch to the migrate image.
- **Health.** New `GET /health/live`. `/health/ready` is unchanged (core listens only once start-up has finished). The image's `HEALTHCHECK` uses `/health/ready`.
- **Errors.** Every error body of core's own API carries `request_id`, the same as `X-Request-ID`. OAuth/OIDC and SCIM error bodies keep their RFC shape. A statement past `DB_STATEMENT_TIMEOUT_MS` (default 30 s) answers `503 query_timeout`. `docs/errors.md` lists every code under its status.
- **Timeouts.** Postgres `statement_timeout` on every connection (`DB_STATEMENT_TIMEOUT_MS`); every Redis command times out after `REDIS_COMMAND_TIMEOUT_MS` (2 s) except BullMQ workers and subscribers.
- **Body limits.** JSON bodies default to 100kb (audit entries 256kb, files 1mb, batch routes 10mb, SCIM 1mb).
- **Websockets.** WebSocket transport only (no long polling, no sticky sessions). A refused handshake's `connect_error` message is a snake_case code (`unauthorized`, `invalid_token`, `too_many_connections`, ...). A change writes its messages to the outbox in its own transaction; once it commits, the worker sends them (within about a quarter of a second), and nothing is sent for a change that rolled back. API pods never emit.
- **`@tereo-io/sdk`** exports `@tereo-io/sdk/realtime`: the socket path, events and payloads, room names and refusal codes. Core depends on it.
- **`@tereo-io/react`** connects over WebSocket only, takes the refusal codes from the SDK (and still understands older cores' messages), and has `@tereo-io/sdk` as a peer dependency.
