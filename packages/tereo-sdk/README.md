# @tereo-io/sdk

The SDK app services use to reach [tereo](https://github.com/vivo-us/tereo): auth, files, webhooks and
audit over one set of credentials — the `client_id` and `client_secret` an admin got from
`POST /v1/admin/services`.

```sh
npm install @tereo-io/sdk
```

It is ESM only, runs on Node.js 22 or later (tested on 26), and needs an `ioredis` client (`redis`, below).

```ts
import { createCoreClient, requestIdMiddleware } from "@tereo-io/sdk";
import { startFakeCore } from "@tereo-io/sdk/testing";
import express from "express";

// A fake core, so this runs anywhere. Against a real one, leave out `...fake.options`: url,
// clientId, clientSecret and requestHandlerKey default to CORE_URL, CORE_CLIENT_ID,
// CORE_CLIENT_SECRET and REQUEST_HANDLER_KEY, and `redis` is your ioredis client
// (`new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null })`).
const fake = await startFakeCore();
const prisma = fake.db; // your Prisma client
const core = createCoreClient({
  service: "product-service", // its slug, as core knows it
  ...fake.options,
  outbox: { db: prisma }, // optional: the transactional outbox
});
await core.start();

// What this service owns, and the access it needs, is not sent at boot: the build writes a
// provisioning document (see docs/provisioning.md) and the deploy pipeline hands it to core.

const app = express();
app.use(requestIdMiddleware());
app.use(core.auth.requireAuth);

await core.files.uploadObject("product-images", "a.png", {
  file: Buffer.from("…"),
  contentType: "image/png",
});

// Audit entries and events that must not be lost: in the same transaction as the change.
const userId = "0193a000-0000-7000-8000-000000000001";
const organizationId = "0193a000-0000-7000-8000-000000000002";
await prisma.$transaction(async (tx) => {
  const item = { id: "0193a000-0000-7000-8000-000000000003" }; // tx.item.create(…)
  await core.outbox.audit(tx, {
    userId,
    action: "CREATE",
    entityType: "Item",
    entityId: item.id,
  });
  await core.outbox.emit(tx, {
    organizationId,
    eventType: "product.item.created",
    entityType: "Item",
    entityId: item.id,
    data: item,
  });
});
console.assert(prisma.statements.length === 2);

await core.stop();
await fake.close();
```

## Sending notifications

Core sends the message through a connection an admin configured (email first). Ask for the
sender role in the service's provisioning document (`access.roles`); until it is applied, requests are refused with 403:

```ts
import { createCoreClient } from "@tereo-io/sdk";
import { startFakeCore } from "@tereo-io/sdk/testing";

// provisioning document: service.access.roles includes "notification_sender"
const fake = await startFakeCore();
const prisma = fake.db;
const core = createCoreClient({
  service: "order-service",
  ...fake.options,
  outbox: { db: prisma },
});
await core.start();
const userId = "0193a000-0000-7000-8000-000000000001";

// Direct: throws on failure; an idempotencyKey is generated when you give none.
const { id } = await core.notifications.send({
  channel: "email",
  recipients: [{ address: "ops@example.com" }, { userId, as: "cc" }],
  content: { subject: "Order shipped", text: "…", html: "…" },
});
const sent = await core.notifications.get(id); // status and deliveries
console.assert(sent.id === id);

// Not to be lost: in the transaction that makes the change; the reaper sends it after commit.
await prisma.$transaction(async (tx) => {
  await tx.$executeRawUnsafe(
    `UPDATE "order" SET shipped_at = now() WHERE id = $1`,
    "0193a000-0000-7000-8000-000000000004"
  );
  await core.outbox.notify(tx, {
    channel: "email",
    recipients: [{ userId }],
    content: { subject: "Order shipped", text: "…" },
  });
});

await core.stop();
await fake.close();
```

Set `sensitive: true` on a message that carries a one-time code or a sign-in link: core then keeps
its content out of the admin log, drops it as soon as delivery settles and will not retry it from
the log. With `notify`, the content also sits in the app's own outbox table until the row is relayed, and stays there if the row is dead-lettered.

`notify` refuses an unknown channel, fewer than 1 or more than 50 recipients, or an email with no
`to` recipient (one without `as` counts as `to`) at once. Core
validates the rest (allowed senders, users, attachments) when the reaper relays the row; a 4xx
other than 401, 403, 408, 409 or 429 dead-letters it.

## Inviting people to an organization

`core.organizations.invites` invites an email address to an organization with an organization role
(`owner`, `admin` or `member`). The invitee accepts before becoming a member, and the account the
service acts as needs `tereo.organizations.write` or an `admin`/`owner` role in that organization.
When core cannot email the invite (`emailed` is false) the response carries a one-time `link` for
you to hand over; it is never returned again. An emailed invite's `emailStatus` is `pending`, `sent` or
`failed` (`null` when not emailed); when it reads `failed`, `resend` sends it again with a new link.

```ts
import type { CoreClient } from "@tereo-io/sdk";

export const inviteTeammate = async (
  core: CoreClient,
  organizationId: string,
  email: string
) => {
  const invite = await core.organizations.invites.create(organizationId, {
    email,
    role: "member",
  });
  if (!invite.emailed) console.log(`Send this link: ${invite.link}`);

  const pending = await core.organizations.invites.list(organizationId, {
    status: "pending",
  });
  console.log(pending.data.length);

  for (const stuck of pending.data.filter((i) => i.emailStatus === "failed")) {
    await core.organizations.invites.resend(organizationId, stuck.id);
  }

  await core.organizations.invites.revoke(organizationId, invite.id);
};
```

## Updating a resource

Every update names the version it changes: core refuses one without `If-Match` (`428`) and one
whose version is stale (`412 precondition_failed`), so two writers never overwrite each other
unseen. `modify` takes care of it: it reads the resource, passes it to your function, and writes
what the function returns under the version it read. When another writer got there first, it
reads again and calls your function again on the new version, a few times before it throws the
`412`. So the function may run more than once and must only compute the change, with no side
effects; return `undefined` (or `null`) to leave the resource as it is.

```ts
import { createCoreClient, RequestError } from "@tereo-io/sdk";
import { startFakeCore } from "@tereo-io/sdk/testing";

const fake = await startFakeCore();
const core = createCoreClient({ service: "product-service", ...fake.options });
await core.start();

const bucket = await core.files.modifyBucket("product-images", (current) =>
  current.description === "Product photos"
    ? undefined
    : { description: "Product photos" }
);
console.assert(bucket.description === "Product photos");

// By hand, for your own conflict handling: pass the `version` of what you read (a `get…`
// or the last update's result: core's ETag) as `ifMatch`, and decide what a 412 means.
try {
  await core.files.updateBucket(
    "product-images",
    { policy: "public" },
    { ifMatch: bucket.version }
  );
} catch (err) {
  if (!(err instanceof RequestError && err.httpStatus === 412)) throw err;
  // Changed since it was read: read it again and decide.
}

await core.stop();
await fake.close();
```

The `modify` methods: `guests.modify`, and `files.modifyBucket`, `modifyObject`, `modifyShare`
and `modifyBucketLifecyclePolicy` (updates only; create a policy with
`upsertBucketLifecyclePolicy(bucket, input, { ifNoneMatch: "*" })`). `readModifyWrite({ get, update }, change)`
does the same for any other `get…` and update pair, such as a group's from `@tereo-io/sdk/handler`.
`modifyBucket` reads core, not the cached `getBucket`, whose `version` may be stale. A file
object's own `etag` is its content's hash (what `uploadObject`'s `ifMatch` compares), not its
`version`.

## `createCoreClient(options)`

One per process — a second call throws until the first client is stopped.

| Option                      | Default                                 |                                                                                                                                                                                                                                                                         |
| --------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `service`                   | — (required)                            | The service's slug. The `source` of its audit entries, and what audit reads are scoped to                                                                                                                                                                               |
| `url`                       | `CORE_URL`                              | Core's base URL                                                                                                                                                                                                                                                         |
| `clientId` / `clientSecret` | `CORE_CLIENT_ID` / `CORE_CLIENT_SECRET` | From _Add service_ in core                                                                                                                                                                                                                                              |
| `requestHandlerKey`         | `REQUEST_HANDLER_KEY`                   | Encrypts what the request handler stores; 32+ characters                                                                                                                                                                                                                |
| `redis`                     | — (required)                            | An ioredis client with `maxRetriesPerRequest: null`. Owned by the caller                                                                                                                                                                                                |
| `production`                | `NODE_ENV === "production"`             | Production handlers take priority over others sharing the Redis                                                                                                                                                                                                         |
| `auth`                      | `{}`                                    | `publicRoutes`, `allowedClients`, `introspectionCacheTtlSeconds` and `defaultTestPermissions` for `auth.requireAuth` — see [auth](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/auth.md)                                                         |
| `eventTypes`                | any type                                | Event types `webhooks.emit` and `outbox.emit` accept                                                                                                                                                                                                                    |
| `outbox`                    | none                                    | The transactional outbox — see [outbox](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/outbox.md). Without it, reading `core.outbox` throws                                                                                                       |
| `channelPrefix`             | none                                    | Core's `REDIS_KEY_PREFIX`, when it sets one: the file cache hears core's invalidations on channels under it                                                                                                                                                             |
| `files`                     | 64 MiB / 16 MiB / 4                     | `{ multipartThresholdBytes, partSizeBytes, partConcurrency }`: `uploadObject` goes multipart above the threshold — see [files](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/files.md#automatic-multipart-in-uploadobject)                       |
| `testMode`                  | `false`                                 | For an app's tests: accept `test-token-…` tokens and stub `auth` lookups and `files` — see [testing](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/testing.md). Throws unless `NODE_ENV` is `test` or `development`, and with `production: true` |

A missing `url`, `clientId`, `clientSecret` or `requestHandlerKey` (option and env both) throws at
once, naming the option and its env variable.

The returned `CoreClient`:

| Member          |                                                                                                                                                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `url`           | Core's base URL as the client reaches it (`url`, else `CORE_URL`), without a trailing slash                                                                                                                                     |
| `auth`          | `AuthServiceClient` — token introspection, `requireAuth`/`requirePermission`/`requireScope`, user, organization and group lookups. [docs/auth.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/auth.md) |
| `files`         | `FileServiceClient` — objects, buckets, permissions, versions, presigned URLs, archives, shares, lifecycle, multipart. [docs/files.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/files.md)           |
| `webhooks`      | `WebhookServiceClient` — best-effort event emission; `createWebhookVerifier` for receivers. [docs/webhooks.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/webhooks.md)                                |
| `audit`         | `AuditLogServiceClient` — best-effort writes and reads of this service's entries. [docs/audit.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/audit.md)                                                |
| `notifications` | `NotificationsClient` — `send` an email through core, `get` one back with its deliveries. See [Sending notifications](#sending-notifications)                                                                                   |
| `outbox`        | `OutboxClient` — audit entries, events and notifications written in the app's own transaction. [docs/outbox.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/outbox.md)                                 |
| `start()`       | Starts the request handler, the file cache's invalidation subscriber and the outbox reaper. Call once at boot                                                                                                                   |
| `stop()`        | Stops the reaper, the cache subscriber and the handler; another client may then be created                                                                                                                                      |

Testing — `testMode`'s test tokens and stubs, and the no-op clients — is in
[docs/testing.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/testing.md).

## How it connects

Every call goes through one `@dianemo/core` request handler (`src/handler.ts`) with one client for
core, `CORE_CLIENT`: OAuth client credentials against `${url}/oauth/token`. Its twin,
`CORE_PUBLIC_CLIENT` (`<CORE_CLIENT>:public`), sends the same credentials as Basic auth, for
introspection. The handler's Redis keys are prefixed `@tereo-io/sdk:<clientId>`, so replicas of
a service share tokens and rate limits and two services on one Redis never mix them.

The handler retries a 5xx, a 429 and a dropped connection (`ECONNRESET`, `ETIMEDOUT`). So that a
retry never writes twice:

- `audit.log`/`logAsync`/`logBatchAsync` and `webhooks.emit`/`emitAsync`/`emitBatchAsync` send an
  `idempotencyKey` generated once per call (unless the caller gave one), which core dedupes for
  24 hours.
- Creates core cannot dedupe — `createShare`, `initiateMultipart`, `createBucket`, `createArchive`,
  `grantBucketPermission` and `restoreObjectVersion` — go through `CORE_ONCE_CLIENT`
  (`<CORE_CLIENT>:once`), which shares the token but fails at once on a 5xx or a dropped
  connection, since core may already have written. A 4xx, 429 included, is retried as usual.
- Every `POST` carries an `Idempotency-Key`, one per call, reused by its retries, except two that
  are safe to send again: `presignObjectUrl` (another URL for the same object) and
  `issueGuestPasswordSetupLink` (a link replaces the guest's earlier one; with `notify`, a retry may
  email twice, the later link the one that works). Core never stores a response that holds a
  secret: when `inviteGuest`'s first attempt succeeded but its answer was lost, the retry gets
  `409 idempotency_response_not_stored`, which the handler does not retry and the caller gets as a
  `RequestError` with that `coreCode` (the guest exists: look it up). `createShare` and
  `createArchive` go through `CORE_ONCE_CLIENT`, so a lost answer is not retried at all.

When core answers 401 to the cached service token — revoked, or signed with a key core has since
rotated — the SDK drops the token and retries the call once with a new one. A call whose body is a
stream (`uploadObject`) is not retried.

What a call may do is what the service's provisioning document grants — see
[docs/provisioning.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/provisioning.md) and core's
[provisioning](https://github.com/vivo-us/tereo/blob/master/packages/tereo/docs/provisioning.md) notes. The read caches (introspection, users,
organizations, buckets, object metadata) live in the same Redis, under the same
`@tereo-io/sdk:<clientId>` prefix, so no service reads another's; a Redis failure, or a cache
command Redis has not answered within a second, falls through to core. They are served until they expire: a revoked token stays accepted for up to
`auth.introspectionCacheTtlSeconds` (60 s by default, 300 s at most, `0` to turn the cache off), a
user's or organization's state lags core by up to 5 minutes, and bucket and object metadata, which
core invalidates over Redis pub/sub, by up to 1 hour if a message is lost.
`core.auth.invalidateToken(token)`, `invalidateUser(id)` and `invalidateOrganization(id)` drop an
entry at once — see [docs/auth.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo-sdk/docs/auth.md#how-stale-a-cached-answer-can-be). Mount `requestIdMiddleware()` to give each
request an `X-Request-ID` and forward it on the calls made to core while handling it.

During a Redis outage ioredis queues commands while it reconnects, and with
`maxRetriesPerRequest: null` never fails them, so the SDK bounds its own cache commands at one second
and then asks core. A call to core still goes through the request handler, which keeps its queue and
tokens in the same Redis: `@dianemo/core` gives up on admitting a call after its `cleanupTimeout`
(60 seconds; the SDK does not change it) and the call rejects, so `requireAuth` answers 401 after
up to a minute rather than at once. `start()` waits until Redis answers.

Errors from core reach the caller as `RequestError`: `code` is the SDK's code for the call
(`FS_0013`), `httpStatus` the status core answered with (undefined after a network failure) and
`coreCode` core's `error` code (`not_found`, `idempotency_key_reused`). `statusCode` stays 500, what
an app forwarding the error should answer. `getOriginalStatus(err)` and `getOriginalResponseData(err)`
give the status and body. A 4xx (but 429) is logged at debug — often expected, as when `getUser`
turns a 404 into `null` — and anything else at error. The auth middleware throws `UnauthorizedError` / `ForbiddenError` (both `HttpError`)
into the app's error handler. Input that core would refuse, or that a URL or header could not carry
intact, is refused before anything is sent with `InvalidRequestInputError` — a path parameter that is
empty, `.` or `..`, an object key core refuses by shape, tags past core's limits. Every path parameter
is sent escaped as one segment.

The request handler and its transport-level types are published separately as
`@tereo-io/sdk/handler`, because several of them share names with the SDK-level types.

## Devices and local token verification

`@tereo-io/sdk/device` is for a non-human agent, such as a robot or a server-side CLI, whose service
declares `devices` in its provisioning document. It enrols through a code a person approves in the
admin UI, then signs in with its own key: OAuth device authorization (RFC 8628) with DPoP (RFC 9449),
dynamic client registration and management (RFC 7591, 7592) and `private_key_jwt` client assertions
(RFC 7523). Like the rest of the SDK it runs on Node: keys are made and used with `node:crypto`, and
`FileKeyStore` writes with `node:fs`.

```ts
import {
  DeviceClientError,
  FileKeyStore,
  createDeviceClient,
} from "@tereo-io/sdk/device";

const keyStore = new FileKeyStore("/var/lib/robot/device.json");
const device = createDeviceClient({
  issuer: "https://core.example.com",
  clientId: "robots-devices",
  keyStore,
});

const enrolment = {
  name: "Robot 7",
  onPrompt: ({ userCode, verificationUri, verificationUriComplete }) => {
    // verificationUriComplete carries the code: render it as a QR code.
    console.log(
      `Open ${verificationUri} and enter ${userCode}`,
      verificationUriComplete
    );
  },
} satisfies Parameters<typeof device.ensureEnrolled>[0];

// Needs a running core, so this example only defines it.
export async function startAgent() {
  try {
    // Enrols on first start, re-enrols when core sent the device back to enrolment.
    await device.ensureEnrolled(enrolment);
  } catch (err) {
    if (!(err instanceof DeviceClientError && err.revoked)) throw err;
    // Revocation is final: forget the old credentials and enrol as a new device.
    await keyStore.clear();
    await device.ensureEnrolled(enrolment);
  }
  return device.getAccessToken(); // cached, renewed before it expires
}

// On a schedule (weekly, say), not on every start.
export const rotate = () => device.rotateKey();
```

`ensureEnrolled` is `enrol()` when the key store is empty and `reenrol()` when a token request says
core sent the device back to enrolment (`DeviceClientError` with `needsReenrolment`: it went idle,
moved, or an admin asked). A revoked device gets `revoked` instead, and the key store is left as it
was. A person's denial rejects with `code: "access_denied"`, an expired code with `expired_token`.
Pass `signal` to stop waiting for approval; the call then rejects with the signal's reason.
`rotateKey()` registers a new key beside the old one, switches, then drops the old one; a failure
part-way leaves a registered key signing. `unenrol()` revokes the device and clears the key store.

The key store holds the device's private keys as an opaque string: store it as is, readable by the
device alone. `FileKeyStore` writes a `0600` file and replaces it atomically and durably (synced before
the rename, and the directory after); another store implements `KeyStore` (`load`, `save`, `clear`).
The registration access token inside changes on every management call, so `save` must be durable, and
only one process at a time may use a store. The token core hands out for registration is saved before
registering, so an enrolment interrupted then finishes on the next start without a new approval.
Keys are ES256 by default; `algorithm` selects ES384 or ES512, within the service's
`allowedKeyAlgorithms`.

An app service verifies a device's (or any user's) access token without calling core, against the
JWKS named in core's discovery document:

```ts
import { AccessTokenError, createAccessTokenVerifier } from "@tereo-io/sdk";

const verify = createAccessTokenVerifier({
  issuer: "https://core.example.com",
  audience: "robots", // the service's slug; required
});

// Fetches core's keys on first use, so this example only defines it.
export async function deviceOwner(token: string) {
  try {
    const claims = await verify(token);
    return claims.tereo_device?.owner;
  } catch (err) {
    if (err instanceof AccessTokenError) return undefined; // err.reason says why
    throw err;
  }
}
```

Keys are cached and refetched for an unknown `kid` (at most every 30 seconds, one fetch for a burst),
so who a token names keeps verifying through a core outage. A signature says nothing about what the
caller may do or whether the device was revoked a moment ago: rights still come from introspection or
the permission check.

## Testing

`@tereo-io/sdk/testing` exports `startFakeCore()`: an in-process stand-in for core that answers what
the client needs to start, token introspection (with the `permissions` you give it), file uploads,
reading and updating buckets (with ETags) and notifications, and `501` naming the path for anything else. `fake.options` (core's URL, credentials
and an in-memory Redis from `ioredis-mock`, an optional peer to install) spreads into
`createCoreClient`; `fake.db` records the outbox's SQL; `fake.requests` lists what was called;
`fake.close()` stops it all. Every example in this README runs against it.

## Layout

One package, folders by kind, no per-area modules:

| Path                | Holds                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------- |
| `src/index.ts`      | Every export: `createCoreClient`, then outbox, provisioning types, auth, files, webhooks, audit, errors        |
| `src/coreClient.ts` | `createCoreClient` and `CoreClientOptions`                                                                     |
| `src/handler.ts`    | The request handler (one per process), `CORE_CLIENT` / `CORE_PUBLIC_CLIENT`, `requests`, transport-level types |
| `src/clients/`      | `auth.ts`, `files.ts`, `webhooks.ts`, `audit.ts`, `notifications.ts`, `outbox.ts`                              |
| `src/templates/`    | The one client template, `tereo`, and its request-id interceptor                                               |
| `src/requests/`     | Request definitions, mirroring core's URL areas: `auth/`, `files/`, `webhooks/`, `audit/`, `notifications/`    |
| `src/types/`        | SDK-level types, one file per area                                                                             |
| `src/utils/`        | Errors, caches, test tokens, webhook verification, audit helpers, outbox table SQL                             |
| `src/testing/`      | `@tereo-io/sdk/testing`: the fake core                                                                         |
| `src/tests/`        | Unit tests                                                                                                     |

## Status

One package, one client on core's paths, the outbox, and the types of the provisioning document.

It depends on the published `@dianemo/core` `^2.0.0`. Nothing in `tereo` depends on this
package.

## Commands

```sh
npm run build   # tsc
npm run check   # tsc --noEmit
npm test        # vitest
npm run clean   # remove dist/
```
