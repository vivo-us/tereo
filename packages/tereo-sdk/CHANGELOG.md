## 1.1.0 (2026-12-29)

### 🚀 Features

- Provisioning documents' `ClientEntry` gains `wildcardRedirectUris` (default `false`): the client's redirect and post-logout URIs may be one-label wildcards such as `https://*.preview.example.com/callback`, for development clients. ([#122](https://github.com/vivo-us/tereo/pull/122), [#119](https://github.com/vivo-us/tereo/issues/119))

### ❤️ Thank You

- Aaron Leman

# 1.0.0 (2026-12-15)

### 🩹 Fixes

- Tereo 1.0.0. ([#120](https://github.com/vivo-us/tereo/pull/120))

  The same code as 1.0.0-rc.1 (core) and 1.0.0-rc.0 (`@tereo-io/sdk`, `@tereo-io/mcp`, `@tereo-io/react`), which ran in production for the one-week hold with no changes needed. From this release the public contract is frozen except for additions: the `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands, the provisioning schema and the packages' exports. Anything removed or tightened needs a new major, after a deprecation window of at least 6 months ([docs/stability.md](https://github.com/vivo-us/tereo/blob/master/docs/stability.md)).

  Upgrade from 1.0.0-rc.x needs no migrations or config changes. Upgrade from 0.10.0 as described for 1.0.0-rc.0.

### ❤️ Thank You

- Aaron Leman

## 1.0.0-rc.0 (2026-12-08)

### ⚠️  Breaking Changes

- First release candidate for 1.0. ([#111](https://github.com/vivo-us/tereo/pull/111))

  The `/v1` API, OAuth and SCIM, events, token claims, env vars, Helm values, CLI commands and the provisioning schema are frozen: from 1.0 they change by addition only, held by CI (`npm run contracts:check` against the last release: oasdiff for the API and provisioning schema, generated `contracts/v1/` files for the rest; a break needs a major version plan) and described in `docs/stability.md`, with a deprecation window of at least 6 months before anything is removed in a major. Every JSON response in the test suite is now checked against the OpenAPI.

  Upgrade from 0.10.0 (read its upgrade checklist first if coming from older); migrations run in the migrate step as usual.

  `@tereo-io/sdk`, `@tereo-io/mcp` and `@tereo-io/react` go to 1.0 with core and follow semver from here.

### ❤️ Thank You

- Aaron Leman

## 0.7.0 (2026-12-08)

### 🚀 Features

- `core.organizations.invites` creates, lists, reads and revokes an organization's invites (`create`, `list`, `get`, `revoke`, `resend`). Invites carry `emailStatus` (`pending`, `sent`, `failed`, `unknown` when an emailed invite has no notification to read, or `null` when not emailed); `resend` sends a pending, emailed invite again with a new link. ([#109](https://github.com/vivo-us/tereo/pull/109), [#68](https://github.com/vivo-us/tereo/issues/68), [#69](https://github.com/vivo-us/tereo/issues/69), [#71](https://github.com/vivo-us/tereo/issues/71), [#72](https://github.com/vivo-us/tereo/issues/72), [#73](https://github.com/vivo-us/tereo/issues/73), [#74](https://github.com/vivo-us/tereo/issues/74), [#104](https://github.com/vivo-us/tereo/issues/104))

### ⚠️  Breaking Changes

- `CreateGroupBody.organizationId` is `string` and no longer accepts `null`; omit it for a global group. ([#109](https://github.com/vivo-us/tereo/pull/109), [#68](https://github.com/vivo-us/tereo/issues/68), [#69](https://github.com/vivo-us/tereo/issues/69), [#71](https://github.com/vivo-us/tereo/issues/71), [#72](https://github.com/vivo-us/tereo/issues/72), [#73](https://github.com/vivo-us/tereo/issues/73), [#74](https://github.com/vivo-us/tereo/issues/74), [#104](https://github.com/vivo-us/tereo/issues/104))
- Removes the deprecated `AuthContext.oauthClientId` (read `clientId`; the `tereo.oauth.client_id` span attribute now comes from it) and the ignored `UploadPartInput.contentType` (parts are always sent as `application/octet-stream`). Core refuses unknown query parameters with `400 invalid_request`, so the open-ended parameter types of `ListEntriesParams` (audit entries) and `listGuests` pass any key through, so a misspelled or bare filter name now gets a `400` instead of being ignored; use the documented `filter[field]` form. `NotificationDelivery.sentAt` and `Notification.summary` are now required, still nullable, because core always sends them. ([#109](https://github.com/vivo-us/tereo/pull/109), [#68](https://github.com/vivo-us/tereo/issues/68), [#69](https://github.com/vivo-us/tereo/issues/69), [#71](https://github.com/vivo-us/tereo/issues/71), [#72](https://github.com/vivo-us/tereo/issues/72), [#73](https://github.com/vivo-us/tereo/issues/73), [#74](https://github.com/vivo-us/tereo/issues/74), [#104](https://github.com/vivo-us/tereo/issues/104))

### ❤️ Thank You

- Aaron Leman

## 0.6.1 (2026-12-04)

### 🩹 Fixes

- Trailing slashes on `url` / `CORE_URL` are trimmed without a regular expression, which took quadratic time on a long run of slashes. ([#105](https://github.com/vivo-us/tereo/pull/105))

### ❤️ Thank You

- Aaron Leman

## 0.6.0 (2026-12-03)

### 🚀 Features

- Runtime and deployment. ([#87](https://github.com/vivo-us/tereo/pull/87))

  - **Helm chart (breaking values).** In the default `mode: split`, core runs as two Deployments, `api` (`ROLE=api`) and `worker` (`ROLE=worker`, health on port 4002), 2 replicas each, with preferred pod anti-affinity on `kubernetes.io/hostname` (`affinity` replaces it) and a PodDisruptionBudget (`podDisruptionBudget.minAvailable: 1`) for each Deployment of more than one pod. `replicaCount`, `resources` and `preStopSleepSeconds` moved under `api` (`worker.resources` defaults to `api.resources`); `worker.enabled` is gone, and each `replicaCount` must be at least 1. Old values fail rendering with the new key's name. The files volume defaults to `ReadWriteMany`, and rendering fails if a `ReadWriteOnce` claim would be mounted by more than one pod (an existing claim keeps its access modes). `mode: single` runs one `ROLE=all` pod instead, with no worker Deployment, PodDisruptionBudget or anti-affinity, for a `ReadWriteOnce` volume. Probes: startup and liveness `/health/live`, readiness `/health/ready`.
  - **Migrate image (breaking for custom deploys).** Migrations and the seed run from `ghcr.io/vivo-us/tereo-migrate` (same tags as the app image); the app image no longer carries the Prisma CLI or `migrate-and-seed.sh`. Jobs or compose files that ran `./migrate-and-seed.sh` in the app image must switch to the migrate image.
  - **Health.** New `GET /health/live`. `/health/ready` is unchanged (core listens only once start-up has finished). The image's `HEALTHCHECK` uses `/health/ready`.
  - **Errors.** Every error body of core's own API carries `request_id`, the same as `X-Request-ID`. OAuth/OIDC and SCIM error bodies keep their RFC shape. A statement past `DB_STATEMENT_TIMEOUT_MS` (default 30 s) answers `503 query_timeout`. `docs/errors.md` lists every code under its status.
  - **Timeouts.** Postgres `statement_timeout` on every connection (`DB_STATEMENT_TIMEOUT_MS`); every Redis command times out after `REDIS_COMMAND_TIMEOUT_MS` (2 s) except BullMQ workers and subscribers.
  - **Body limits.** The webhooks API's JSON and form bodies drop from 1mb to 100kb, except `/v1/webhooks/events` (10mb), and audit entries from 1mb to 256kb, except `/v1/audit/entries/batch` (10mb). Unchanged: notifications 10mb; files 1mb (5mb for creating an archive and completing a multipart upload); SCIM 1mb; `/oauth`, `/.well-known`, `/v1/account`, `/v1/admin`, `/v1/setup`, password reset and setup and email verification 10kb. Over the limit is `413 payload_too_large`; file uploads keep their own limits.
  - **Websockets.** WebSocket transport only (no long polling, no sticky sessions). A refused handshake's `connect_error` message is a snake_case code (`unauthorized`, `invalid_token`, `too_many_connections`, ...). A change writes its messages to the outbox in its own transaction; once it commits, the worker sends them (within about a quarter of a second), and nothing is sent for a change that rolled back. API pods never emit. Sticky-session ingress annotations are no longer needed.
  - **`@tereo-io/sdk`** exports `@tereo-io/sdk/realtime`: the socket path, events and payloads, room names and refusal codes. Core depends on it.
  - **`@tereo-io/react`** connects over WebSocket only, takes the refusal codes from the SDK (and still understands older cores' messages), and has `@tereo-io/sdk` as a peer dependency.

- The npm packages ship only their built code (no `src/`, tests or source maps) and declare `engines.node >=22`. Packages their types need are peer dependencies rather than dependencies: the SDK's `ioredis` (required) and `express` (optional), and mcp's `zod` (required) and `ioredis` (optional). The SDK adds `@tereo-io/sdk/testing`, whose `startFakeCore()` stands in for core in tests and examples (`ioredis-mock` is its optional peer), and logs through `pino-pretty` as a stream outside production. `@tereo-io/react` sends a `reconnected` event when the events socket comes back after a network drop (not after core closes it for an expired token) and refetches every active query. Every README example runs. The admin UI refuses routes under `/scim`, uses `react-router`, and keeps its test helpers in `src/testing/`. ([#85](https://github.com/vivo-us/tereo/pull/85))
- Every list request takes `includeTotal` and its page carries `total` when asked: the rows the filters match across every page. The pages are typed as `ListPage<T>` (`{ data, hasMore, limit, nextCursor, prevCursor, total? }`) and their options extend `ListQuery` (`limit`, `cursor`, `sortDir`, `includeTotal`); both are exported. `AuditLogServiceClient.query` and `getByEntity`, and `GuestsClient`'s list, take `includeTotal` too. ([#92](https://github.com/vivo-us/tereo/pull/92))
- List pages carry `prevCursor` beside `nextCursor` (null on the first page; always null for `queryByEntityOrMetadata`, which merges two lists and pages forward only). `listGroups` takes `sort`, `sortDir` and `includeTotal`, and its page has `total` when asked; `listGroupMembers` takes `sort` and `sortDir`. List limits are documented as 1 to 200. ([#86](https://github.com/vivo-us/tereo/pull/86), [#81](https://github.com/vivo-us/tereo/issues/81))
- `hasPermission` treats `tereo.admin`, the superuser's name from tereo 0.9.0 on, as covering every permission, as well as `admin`, its name before. Take this release before upgrading core to 0.9.0, so a `tereo.admin` holder keeps every permission in your service. ([#88](https://github.com/vivo-us/tereo/pull/88))

### 🩹 Fixes

- Repository tooling only: formatting, `import type` for type-only imports in the SDK's source, and READMEs that say the packages run on Node 22 or later and are tested on 26. No change to the published API. ([#83](https://github.com/vivo-us/tereo/pull/83))
- The published types import `express` and `react` types, so `@types/express` (optional in the SDK, like `express`) and `@types/react` are now declared as peer dependencies. The SDK's `@types/node` is `^22`, matching `engines`. ([#93](https://github.com/vivo-us/tereo/pull/93))
- `listGroups` sends `organizationId`, `definitionSource` and `q` as `filter[organizationId]`, `filter[definitionSource]` and `filter[q]`, which core now requires; its options are unchanged. Against a core older than this release those filters are ignored (the older core reads the bare names), so `listGroups` with filters needs core upgraded first. ([#93](https://github.com/vivo-us/tereo/pull/93))
- List requests answer `prevCursor: null` when core leaves `prevCursor` out (a core older than it), as their types say, rather than `undefined`. ([#92](https://github.com/vivo-us/tereo/pull/92))
- The auth client's `listUserGroups` and `listUserReports`, and `listGroupRoles`, which read every page, drop a row whose `id` they already read: a row whose sort value changes while the list is read can come back on a later page (standard 5.15). ([#92](https://github.com/vivo-us/tereo/pull/92))
- Entries read from the Redis caches (introspection, users, organizations, buckets, object metadata) and file-invalidation messages are checked before use; a malformed one is a cache miss, fetched from core again, not a thrown error or a wrong value. ([#93](https://github.com/vivo-us/tereo/pull/93))
- VIVO is now the copyright holder in `NOTICE` and the `author` of every package. `tereo` and `tereo-ui` declare `"license": "Apache-2.0"`. `.env.example` lists every variable core reads, and `configuration.md` explains `SERVICE_NAME` and `SIGNING_KEYS`. No code or API changes. ([#82](https://github.com/vivo-us/tereo/pull/82))

### ⚠️  Breaking Changes

- `ListPrefixesOptions` no longer offers `sortDir`: the prefix listing pages forward in a fixed order (folders, then objects) and ignored it. A call that passed one no longer compiles; drop it. ([#92](https://github.com/vivo-us/tereo/pull/92))
- Core pages a user's groups, a user's reports and a group's roles like its other lists. Breaking for direct callers of the request functions (`requests` from `@tereo-io/sdk/handler`): ([#92](https://github.com/vivo-us/tereo/pull/92))

  - **`requests.auth.listUserGroups` and `requests.auth.listUserReports` return one page.** Their queries take `sort`, `sortDir`, `cursor` and `limit` (1 to 200, default 50), and `UserGroupsResult` and `UserReportsResult` carry `hasMore`, `limit` and a `nextCursor` and `prevCursor` that may be set. Follow `nextCursor` for the rest.

  Unchanged for the clients: `core.auth.listUserGroups` and `core.auth.listUserReports` read every page and return the whole list, reports still ordered by depth, then email. `listGroupRoles` reads every page too, and returns the complete set with the group's `version` for `setGroupRoles`; when the group changes between pages it reads them again (4 attempts, then it throws a `RequestError`). `PaginatedGroupRoles`, one page of a group's roles, is exported.

- Updates take the resource's ETag; POSTs are safe to retry. Breaking: ([#89](https://github.com/vivo-us/tereo/pull/89))

  - **Updates require `{ ifMatch }`.** `updateGroup`, `setGroupRoles`, `setUserReportsTo` (`users.setReportsTo`), `extendGuest` (`guests.extend`), `updateBucket`, `transferBucketOwnership`, `upsertBucketLifecyclePolicy`, `patchObject` and `updateShare` take a last `options: UpdateOptions` argument, `{ ifMatch: string }`, sent as `If-Match`: the `version` their `get…` now returns (`"*"` is refused). `upsertBucketLifecyclePolicy` also takes `{ ifNoneMatch: "*" }` to create a policy only while the bucket has none. A stale one fails with core's `412 precondition_failed`; fetch the resource again.
  - **`get…` results carry `version`.** `getGroup`, `getUser`, `getGuest`, `getBucket`, `getBucketLifecyclePolicy`, `getObject` and `getShare` return `WithVersion<T>` (`T & { version: string }`, core's ETag), and so do the updates above but `setGroupRoles` and `setUserReportsTo`. `listGroupRoles` returns the group's `version` with the roles it lists, for `setGroupRoles`. A field of the resource's own is never overwritten: a file object's `etag` stays its content hash, for `uploadObject`'s `ifMatch`.

  Upgrading: give each existing update call `{ ifMatch: resource.version }` from a fresh read, or switch it to `modify`, which reads, changes and retries for you.

  Added: every `POST` the SDK sends carries an `Idempotency-Key` (a fresh UUID per call, reused by its retries), so a retry after a timeout never repeats the change. A key the caller sets is kept. `presignObjectUrl` and `issueGuestPasswordSetupLink`, safe to send again, carry none: a retry after a lost answer signs or issues again. Core never stores a response that holds a secret (`inviteGuest`, `createShare`, `createArchive`): a retry after such a call succeeded gets `409 idempotency_response_not_stored`, which the SDK does not retry and throws as a `RequestError` with that `coreCode`.

  Added: `modify`, read-modify-write with the ETag handled: `guests.modify(id, change)`, and `files.modifyBucket`, `modifyObject`, `modifyShare` and `modifyBucketLifecyclePolicy` (updates only). Each reads the resource, calls `change(current)` and writes what it returns under that version; on `412 precondition_failed` it reads again and reruns `change` (4 attempts by default, `{ attempts }` to change it), then throws the last `412`. `change` may run more than once, so it must have no side effects; `undefined` or `null` skips the write. `readModifyWrite({ get, update }, change)` does the same for any other pair, such as a group's. `WithVersion`, `UpdateOptions` and `UpsertOptions` are exported, and `files.upsertBucketLifecyclePolicy` takes `{ ifNoneMatch: "*" }` too.

### ❤️ Thank You

- Aaron Leman

## 0.5.5 (2026-11-30)

### 🩹 Fixes

- The repository moved to `github.com/vivo-us/tereo`. The packages' `repository`, `homepage` and `bugs` links point there, and core's image and Helm chart are published as `ghcr.io/vivo-us/tereo` and `oci://ghcr.io/vivo-us/charts/tereo` from this release on; releases up to 0.8.3 stay at `ghcr.io/tereo-io/tereo` and `oci://ghcr.io/tereo-io/charts/tereo`. Package names do not change. ([#77](https://github.com/vivo-us/tereo/pull/77))

### ❤️ Thank You

- Aaron Leman

## 0.5.4 (2026-11-20)

### 🚀 Features

- `listUserReports(userId, { transitive })` reads who reports to a user, directly or at any depth (deactivated users included), with `users.read`; `core.auth.users.setReportsTo` and `clearReportsTo` change it with `users.reports.write`. ([#66](https://github.com/tereo-io/tereo/pull/66))

### ❤️ Thank You

- Aaron Leman

## 0.5.3 (2026-11-16)

### 🚀 Features

- Provisioning documents' login clients take `liveEvents` (default `false`): users signed in through the client may open core's socket for live permission and session signals without asking for `core:events`. ([#62](https://github.com/tereo-io/tereo/pull/62))

### ❤️ Thank You

- Aaron Leman

## 0.5.2 (2026-11-13)

### 🚀 Features

- `CoreClient` carries `url`: core's base URL as the client reaches it (the `url` option, else `CORE_URL`), without a trailing slash. ([#59](https://github.com/tereo-io/tereo/pull/59))
- `core.auth.listUserGroups(userId, { includeArchived })` returns a user's groups and `core.auth.getGroup(id)` a group, each `null` when core answers 404 and otherwise rejecting with the `RequestError` (`httpStatus` set to core's answer). Neither is cached. In `testMode`, `listUserGroups` returns no groups and `getGroup` a stub for any id. ([#59](https://github.com/tereo-io/tereo/pull/59))

### 🩹 Fixes

- The SDK's cache commands (introspection, user, organization and file metadata caches) give up after one second and fall through to core, as on a Redis error. With the `maxRetriesPerRequest: null` the SDK asks for, ioredis holds a command while it reconnects until Redis is back, so during an outage a cache read held the request that made it. A Redis that answers within a second behaves as before. The README describes what else waits on Redis during an outage. ([#59](https://github.com/tereo-io/tereo/pull/59))
- The docs say how `req.auth` is typed in a project that imports `@modelcontextprotocol/express` itself, which declares `req.auth` as its own `AuthInfo`: read the context with `core.auth.validateUser(req)`, typed `AuthContext`, rather than casting. `@tereo-io/mcp` does not load that declaration and exports its own host and origin validation, so an app using it needs no such import. ([#59](https://github.com/tereo-io/tereo/pull/59))

### ❤️ Thank You

- Aaron Leman

## 0.5.1 (2026-11-13)

### 🚀 Features

- The SDK exports `authContextFromIntrospection`, which builds the `AuthContext` that `requireAuth` sets from an active introspection response, and `hasPermission`, the hierarchical permission check. ([#55](https://github.com/tereo-io/tereo/pull/55))
- `core.files.uploadObject` now takes a `Buffer` or a `Readable`, and switches to a multipart upload on its own above `multipartThresholdBytes` (64 MiB by default), sending parts concurrently and aborting the upload if anything fails. Tune it with `createCoreClient({ files: { multipartThresholdBytes, partSizeBytes, partConcurrency } })`. `initiateMultipart` and `completeMultipart` accept `ifMatch` and `ifNoneMatch`. `UploadObjectInput.file` is now `Buffer | Readable`, so code that reads `input.file` as a Buffer needs a type narrowing. ([#46](https://github.com/tereo-io/tereo/pull/46))
- `AuthServiceClient` gains `invalidateToken(token)`, `invalidateUser(...userIds)` and `invalidateOrganization(...ids)`, which drop the cached introspection result, user or organization for every replica of the service, so an app that learns of a revocation need not wait out the cache TTL. Defaults are unchanged; the README and `docs/auth.md` now state how stale each cache can be. ([#52](https://github.com/tereo-io/tereo/pull/52))

  `uploadObject` takes an optional `expectedSize` for a stream body, sent when the multipart upload is initiated; core now requires it in a bucket with a quota. The notification send types gain `sensitive`.

- The provisioning document types gain the `branding` block: `BrandingProvisioning` (`default` and per-client `clients`, keyed by `clientId`), `BrandingProfileProvisioning` (the text, `layout`, `footerLinks`, `applyToConsole` and image path slots, every one optional) and `BrandingColorVariable`, the list of colour variables a profile may set. `provisioning.schema.json` carries the block, limiting colour keys to those variables and footer link URLs to ones starting `https://` with no space or control character. The files types gain the bucket fields core now returns: `Bucket.coreManaged`, and `MyBucketPermissions.canRevokeShares`, `canPurgeVersions` and `coreManaged` (a core bucket is read-only through the files API, but for revoking and an admin's old-version purge); the test-mode mocks set them. ([#49](https://github.com/tereo-io/tereo/pull/49))
- Email verification in the SDK: users carry `emailVerified` and `emailVerifiedAt`, and `core.auth.users.sendVerificationEmail(id)` asks core to email a user a verification link (`409 already_verified`, `user_not_verifiable`, `email_not_configured`); `UsersClient` is exported from the package root. In `testMode`, `getUser` returns a verified user and `users.sendVerificationEmail` resolves without calling core. ([#51](https://github.com/tereo-io/tereo/pull/51))
- Group requests (`listGroups`, `getGroup`, `createGroup`, `updateGroup`, `archiveGroup`, `restoreGroup`, `listGroupMembers`, `addGroupMembers`, `removeGroupMember`, `setGroupRoles`, `listGroupRoles`, `listUserGroups`; lists take `includeArchived`) and their types, and `groups` in the provisioning document types. `AuthServiceUserRole` now carries `via`, and the user-roles response type `AuthServiceUserRolesResponse` has `groupRoles` (`AuthServiceUserGroupRole`) and `orgGroupRoles` (`AuthServiceUserOrgGroupRole`, with `organization`) beside `roles`. `listUserGroups` returns `UserGroup`s, each with its `organization` (null for a global group). ([#50](https://github.com/tereo-io/tereo/pull/50))
- `core.guests` invites a guest user (`invite`), extends one or renames it (`extend`), issues a password-setup link (`issuePasswordSetupLink`), reads one (`get`), lists them (`list`) and reads what an invitation may use (`options`: the guest-assignable roles, the defaults and the longest expiry). The provisioning document types gain `guestAssignable` on custom roles and the top-level `guests` section. `AuthServiceUser` now always carries `expiresAt` (`string | null`) and `status`, as core returns them for every user. ([#48](https://github.com/tereo-io/tereo/pull/48))
- Provisioning documents accept `rateLimitPerSecond` on `service` and on each of `integrations`, an integer from 1 to 100000 that replaces the account's default request limit; omitting it clears the value. The types and `provisioning.schema.json` carry it. ([#45](https://github.com/tereo-io/tereo/pull/45))
- `Group.definitionSource` and `membershipSource` (and the `definitionSource` filter of `ListGroupsQuery`) can be `"scim"`; `Group` gains `managedBy` and `skippedMemberCount` ([#57](https://github.com/tereo-io/tereo/pull/57))

### ❤️ Thank You

- Aaron Leman

## 0.5.0 (2026-11-02)

### 🩹 Fixes

- `provisioning.schema.json` matches core's again: provisioning webhook `events` are capped at 100 and ids are checked as GUIDs, as core has validated them since the server audit. ([#44](https://github.com/tereo-io/tereo/pull/44))

### ⚠️  Breaking Changes

- The audit outbox validates entries like core: `changes` and `metadata` up to 64 KiB, ids as GUIDs. Docs cover the new event and bucket-permission limits. ([#31](https://github.com/tereo-io/tereo/pull/31))

  Breaking changes:

  - `FileServiceHealth` no longer has `version`.

- `req.auth` carries the token's `clientId`, `scope` and `audience`; `requireScope(...scopes)` refuses a token missing any of them (`403 insufficient_scope`), and `auth.allowedClients` limits which clients' tokens `requireAuth` accepts. `oauthClientId` is deprecated in favour of `clientId`. ([#26](https://github.com/tereo-io/tereo/pull/26))

  Breaking changes:

  - `testMode` throws unless `NODE_ENV` is `test` or `development`.
  - `introspectionCacheTtlSeconds` must be between 0 and 300.
  - `AuthContext` gains required fields `clientId`, `scope` and `audience`; hand-built contexts must set them.

### ❤️ Thank You

- Aaron Leman

## 0.4.1 (2026-10-21)

### 🚀 Features

- `files.transferBucketOwnership(name, userId)` (`requests.files.transferBucketOwnership`) calls `PUT /v1/files/buckets/:name/owner`. `Bucket` gains `ownerId` and `owner`. `listObjects` takes `deleted: true` to list a versioned bucket's deleted objects. `ShareStatus` gains `creator_inactive`. A provisioning document's bucket `storageQuotaBytes` may be a digit string, capped at 1 TiB like the bucket API. Needs the `core` release with the bucket owner endpoint. ([#21](https://github.com/tereo-io/tereo/pull/21))

### ❤️ Thank You

- Aaron Leman

## 0.4.0 (2026-10-19)

### ⚠️  Breaking Changes

- `core.auth.getService()` (`requests.auth.getOwnService()`) returns this service as core knows it, from `GET /v1/account/service`: the provisioning document's version and hash core last applied, when, and its access, so a service can check at start that its deploy's document was applied. `auth.introspectionCacheTtlSeconds` bounds how long an active introspection is cached (default 60, `0` turns caching off). `createCoreClient({ channelPrefix })` takes core's `REDIS_KEY_PREFIX`, so the file cache hears a prefixed core's invalidations. `NotFoundError` is exported. The outbox dead-letters an audit entry whose `source` is not the service's slug at once (core's `422 source_mismatch`), and a row's `last_error` and retry warnings now carry core's status, error code and description. Needs the `core` release with `GET /v1/account/service`. ([#19](https://github.com/tereo-io/tereo/pull/19))

  Breaking changes:

  - `validateOrganization` throws `NotFoundError` (`404`) when the resource belongs to another organization, instead of a `403` that confirmed it exists.
  - `getServiceAccessToken` sends no scope unless given scopes. The old default, `openid`, was refused for service and integration clients, which hold none; pass it explicitly if a client needs it.

### ❤️ Thank You

- Aaron Leman

## 0.3.0 (2026-10-16)

### 🚀 Features

- `recipients` on `EmitEventParams` addresses an event to named services or integrations (`core.webhooks.emit`, `core.outbox.emit`), and the provisioning types gain `internalHost`, `trustedCoreScopes` and an `integrations` section (`IntegrationProvisioning`). Test tokens can name a client (`|client=<id>`), and `createCoreClient({ testServiceUserId })` makes the `service` test user a real UUID. Needs the `core` release with addressed events. ([#14](https://github.com/tereo-io/tereo/pull/14))

### ⚠️  Breaking Changes

- The SDK no longer registers services with core. `register()`, `isRegistered()`, `whenRegistered()` and `getRegistration()` are removed, along with registration's retry logic and its part in readiness. The SDK now exports the types of a provisioning document (`ProvisioningDocument`, `ServiceProvisioning`, and the rest) and its JSON Schema, so a service's build writes its own document with `JSON.stringify` from a typed object and the deploy hands it to core. ([#12](https://github.com/tereo-io/tereo/pull/12))

  Migration checklist:

  1. Move the declaration passed to `register()` into the service's provisioning document (`service.permissions`, `systemRoles`, `buckets`, `eventTypes`), and `requestedAccess` into `service.access`.
  2. Delete the `register()`, `isRegistered()`, `whenRegistered()` and `getRegistration()` calls. Calls to core are accepted as soon as the document is applied, and the outbox no longer waits for registration.
  3. Needs core with provisioning (the `core` release that removes `POST /v1/registry/declaration`).

### ❤️ Thank You

- Aaron Leman

## 0.2.0 (2026-10-15)

### 🩹 Fixes

- Dependencies updated within their ranges: `axios` 1.20, `zod` 4.6, `pino` 10.4, `express` 5.3 and `form-data` 4.0.6, among others. ([#1](https://github.com/tereo-io/tereo/pull/1))
- The package ships its TypeScript sources beside `dist/`, so its source maps and declaration maps resolve: a debugger steps into the SDK's own code, and an editor's go-to-definition opens it. ([#1](https://github.com/tereo-io/tereo/pull/1))

### ⚠️  Breaking Changes

- The SDK now uses `ioredis` 6. The `redis` client passed to `createCoreClient` must be an `ioredis` 6 client: upgrade the app's own `ioredis` to `^6.0.0`, which needs Node.js 20 or later. ([#1](https://github.com/tereo-io/tereo/pull/1))

### ❤️ Thank You

- Aaron Leman