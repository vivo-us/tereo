# Devices

A **device** is a non-human agent on a machine (a laptop, a server, a robot) with its own identity in
Tereo: approved by a person, owned by a user or an organization, signing in with a private key it
never shares, and managed (renamed, rotated, moved, revoked) in Tereo. It acts as itself, never as
its owner. Everything here is inert until a provisioning document declares `service.devices`; a
deploy that declares none behaves as before.

Code lives in `src/utils/devices/`, `src/routes/oauth/` (`device-authorization/`, `register/`,
`token/devices.ts`), `src/routes/v1/account/` (`devices/`, `device-approvals/`),
`src/routes/v1/admin/devices/` and `src/jobs/deviceExpiry.ts`. The wire protocols are OAuth device
authorization (RFC 8628), DPoP (RFC 9449), dynamic client registration and management (RFC 7591, 7592) and `private_key_jwt` client assertions (RFC 7523); like the rest of `/oauth/**`, they keep
their RFCs' shapes and error bodies. App services use [`@tereo-io/sdk/device`](#what-an-app-does).

## The model

A device is three rows made together at enrolment:

- an `auth.users` row of type `device`: its principal (roles, permissions, audit actor);
- an `auth.oauth_clients` row: its OAuth identity (`device-<user id>`), `private_key_jwt`, the
  `client_credentials` grant only, owned by the system user and bound to the device's organization;
- an `auth.devices` row: the service it was enrolled for, its **organization** (fixed for life), its
  **owner** (`owner_type` `user` with `owner_user_id`, or `organization`), who **enrolled** it, its
  name, the description and `software_id` / `software_version` the device reported, `status`
  (`active`, `reenrolment_required`, `revoked`), `status_reason` (`moved`, `idle`, `admin`, `owner`,
  `self`), its public keys, the hashes of its registration access tokens and `last_seen_at`.

The device user is a member of its organization (tier `member`), added only by enrolment. Adding a
device through the member routes, changing its tier or removing it is refused (400 `device_member`,
`user_not_addable`); revoke the device instead. It never joins another organization: an invite to
a device's address, or accepting one as a device, is 409 `device_not_allowed`, and groups refuse it
as they refuse a service's account. Global role assignment refuses device users (400
`device_role_scope`). Revocation is terminal: the user and client rows stay for the audit trail,
the user is deactivated.

`auth.device_authorizations` holds enrolment requests (below); expired ones are deleted a day after
they expire.

## Enabling it

An optional `devices` block on a `service` ([provisioning.md](provisioning.md#service)). Absent: no
devices, no enrolment client.

| Field                   | Default                     | Rule                                                                                                                                                                                             |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `clientId`              | required                    | The public enrolment client: made for the block, the device code grant only. Unique like any client ID                                                                                           |
| `name`                  | required                    | What the approval page calls the app                                                                                                                                                             |
| `ownerTypes`            | `["user"]`                  | Non-empty subset of `user`, `organization`                                                                                                                                                       |
| `selfEnrol`             | `true`                      | Whether a member may enrol a device for themselves. Others need the [admin rights below](#who-may-enrol-and-manage)                                                                              |
| `enrolPermission`       | none                        | One of the service's own permissions; a self-enrolling member must hold it in the organization                                                                                                   |
| `defaultRoles`          | `[]`                        | Up to 50: the service's system roles or requestable core roles. Every permission they grant must be org-assignable. Assigned in the organization at enrolment                                    |
| `maxPerOwner`           | `10`                        | At least 1 and at most [`DEVICE_MAX_PER_OWNER`](configuration.md) (default 100). Devices one owner holds for the service in one organization, not revoked, counting approvals not yet registered |
| `idleExpiryDays`        | `30`                        | 1–365                                                                                                                                                                                            |
| `accessTokenTtlSeconds` | `900`                       | 60–3600                                                                                                                                                                                          |
| `allowedKeyAlgorithms`  | `["ES256","ES384","ES512"]` | Non-empty subset                                                                                                                                                                                 |

The whole set is validated together ([Validation](provisioning.md#validation)): an unknown
`enrolPermission` or default role, a role that grants a permission that is not org-assignable, or a
`maxPerOwner` over the env cap fails the apply. Device rows are never provisioned. Dropping the block
clears the service's policy: enrolment stops and existing devices stop getting tokens, since a
service with no policy refuses them.

Discovery (`/.well-known/oauth-authorization-server` and `openid-configuration`) adds
`device_authorization_endpoint`, `registration_endpoint`, the device code grant,
`private_key_jwt`, and `token_endpoint_auth_signing_alg_values_supported` and
`dpop_signing_alg_values_supported` (`ES256`, `ES384`, `ES512`).

## Flows

Errors at `/oauth` are `{ error, error_description }`. A DPoP proof the server refuses is
`invalid_dpop_proof` (400 at the authorization and token endpoints, 401 elsewhere).

### 1. Device authorization (RFC 8628)

`POST /oauth/device-authorization`, form-urlencoded, with a `DPoP` header (a proof for the device's
key, see [DPoP](#dpop-and-replay-protection)).

| Parameter            | Rule                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `client_id`          | The service's enrolment client. Unknown: 401 `invalid_client`                                                       |
| `device_name`        | Optional, max 100: shown to the approver as reported by the device, and the device's initial name                   |
| `device_description` | Optional, max 500: shown as reported by the device                                                                  |
| `software_id`        | Optional, max 255: shown to the approver as reported by the device (RFC 7591's name, sent early)                    |
| `software_version`   | Optional, max 64: likewise                                                                                          |
| `device_id`          | Optional: re-enrolment of this device of the service while it is `reenrolment_required`; else 400 `invalid_request` |
| `scope`              | Accepted and ignored: a device's rights are its roles                                                               |

200: `device_code` (random, stored hashed), `user_code` (`XXXX-XXXX`, from `BCDFGHJKLMNPQRSTVWXZ`),
`verification_uri` (`<UI_BASE_URL>/device`), `verification_uri_complete`
(`…/device?user_code=XXXXXXXX`), `expires_in` 600, `interval` 5. The request records the key's RFC
7638 thumbprint and the caller's IP.

### 2. Approval

The person opens the UI's `/device` page, signs in and enters or confirms the code; it always takes
a click, even from `verification_uri_complete`. The page shows the app, the name and description
labelled "reported by the device", the requesting IP and when it started. A deployment shows no
location (`location` is `null`).

- `GET /v1/account/device-approvals/{userCode}` (any case, with or without the hyphen) returns the
  pending request: `userCode`, `status`, `service`, `deviceName`, `deviceDescription`,
  `softwareId`, `softwareVersion` (as the device reported them; a re-enrolment falls back to the
  device's), `ipAddress`, `location`, `requestedAt`, `expiresAt`, `ownerTypes`, `roles` (what the
  device will be able to do in its organization: the service's default device roles for a new
  device, the device's own for a re-enrolment, each with `name`, `displayName`, `description` and
  the org-assignable `permissions` it grants), `reenrolment` (the device, for a re-enrolment),
  `otherPendingRequests` (for a re-enrolment, how many other pending requests name the same device;
  approving this one denies them, so more than none may mean someone else is trying to take the
  device over) and `organizations`: where the caller may enrol, each with `maySelfEnrol` and
  `mayEnrolOthers`. Those are the caller's active organizations; for a global `tereo.devices.write`
  admin, every active organization, the first 100 by name, narrowed by `?search=` (name or slug),
  with `organizationsHasMore` when more matched. For a re-enrolment only the device's own
  organization is listed.
- `POST …/approve` with `{ organizationId, owner: { type: "user", userId } | { type: "organization" } }`;
  both are ignored for a re-enrolment, which keeps the device's. 403 `forbidden` when the caller may
  not enrol for that owner, 400 `device_owner_type` (the service's `ownerTypes` forbid it),
  `device_owner_not_member` (a user owner, the approver themselves included, must be an active
  person who is a member), 409 `device_limit_reached`, `device_not_awaiting_reenrolment`. Approving a
  re-enrolment denies the device's other pending or approved requests and ends any initial access
  token they hold but have not spent: one re-enrolment wins.
- `POST …/deny`. The device's next poll gets `access_denied`.

An unknown code is 404 `not_found`. A code that names a request no longer open is 409
`already_decided` (approved or denied) or 410 `expired_token`: only a code that matched gets these,
and it still counts as a wrong one, so the distinction helps no guesser. The [limits](#rate-limits)
answer 429. Devices themselves cannot approve (403). Both POSTs take an `Idempotency-Key`.

### 3. Polling

`POST /oauth/token`, form: `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`,
`client_id`, and a `DPoP` proof from the same key. A poll from another key is `invalid_grant`.

| 400 `error`             | Meaning                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `authorization_pending` | Not decided yet                                                    |
| `slow_down`             | Polled before the interval passed; the interval grows by 5 seconds |
| `access_denied`         | Denied                                                             |
| `expired_token`         | Past 10 minutes                                                    |
| `invalid_grant`         | Unknown code, another key, or the code was already exchanged       |

Redis down: 503 `temporarily_unavailable`; retry. After approval the first poll returns the
**initial access token**: `{ access_token, token_type: "DPoP", expires_in: 300, scope:
"tereo:device-registration" }`. It is opaque, single-use, bound to the key's thumbprint and good for
one call to `/oauth/register`; nothing else accepts it.

### 4. Registration (RFC 7591)

`POST /oauth/register`, JSON, with `Authorization: DPoP <initial access token>` and a `DPoP` proof
(with `ath`) from the bound key.

```json
{
  "client_name": "Robot 7",
  "jwks": { "keys": [{ "kty": "EC", "crv": "P-256", "x": "…", "y": "…" }] },
  "token_endpoint_auth_method": "private_key_jwt",
  "grant_types": ["client_credentials"],
  "software_id": "robot",
  "software_version": "1.4.0"
}
```

`jwks` holds one or two public EC keys of allowed algorithms, one with the bound thumbprint; a key
without a `kid` gets its thumbprint as `kid`. Any other metadata is refused. 400
`invalid_client_metadata`; 401 `invalid_token` (missing, used or expired token, or a proof from
another key, with a `WWW-Authenticate: DPoP` challenge). In one transaction Tereo creates the user,
client and device rows, assigns the default roles, spends the token, audits and emits
`tereo.auth.device.enrolled`.

201: `client_id`, `client_id_issued_at`, `client_name`, `jwks`, `token_endpoint_auth_method`,
`grant_types`, `software_id`, `software_version`, `registration_access_token`,
`registration_client_uri` (`<PUBLIC_URL>/oauth/register/<client_id>`) and `tereo_device_id`. A
**re-enrolment** registers into the existing device: same device, user and `client_id`, new keys and
registration access token, the old ones dead, status `active`; it emits
`tereo.auth.device.reenrolled`. It is refused (401 `invalid_token`) unless the device is still
`reenrolment_required`, checked under the device's row lock, so an approval cannot give new keys to
a device that is active again. A new device is checked against the owner's
[limit](#enabling-it) again (400 `access_denied` past it). Enrolment and re-enrolment set
`last_seen_at`, so idle expiry counts from then.

### 5. Tokens (RFC 7523)

`POST /oauth/token`, form: `grant_type=client_credentials`,
`client_assertion_type=urn:ietf:params:oauth:client-assertion-type:jwt-bearer`, `client_assertion`.
The assertion is a JWT signed with a registered key: header `alg` (ES256, ES384 or ES512, which the
service allows) and `kid` (optional; the key's thumbprint when the key had none); claims
`iss` = `sub` = the `client_id`, `aud` the issuer or the token endpoint URL, `exp` at most five
minutes ahead, a unique `jti`.

200: `{ access_token, token_type: "Bearer", expires_in, scope: "" }`. Errors: 401 `invalid_client`
(bad assertion, unknown device); 400 `unauthorized_client` when the device is not `active`, its
service no longer enrols devices, its organization is inactive, or a user-owned device's owner is
inactive or no longer a member; 503 `temporarily_unavailable` without Redis. A refusal for the
device's own status adds `tereo_device_status` (`revoked` or `reenrolment_required`) to the error
body, so a client knows to stop or to re-enrol. A device awaiting re-enrolment has no keys left to
verify an assertion against, so it is answered so before the assertion is checked: its status is
all that answer gives away. Any request carrying `client_assertion` or `client_assertion_type` is
treated as a device's. The check holds the organization's and owner's rows, so a deactivation in
flight either is seen or revokes the token minted. `last_seen_at` is written with a token at most
once a minute.

The access token is an RS256 `at+jwt` like a service account's `client_credentials` token
([Access tokens](auth.md#access-tokens)), a plain bearer token: `iss`, `sub` (= `client_id`), `aud`
(the service's slug, plus `core` when its permissions include any `tereo.` one), `exp`, `iat`,
`jti`, `scope`, `client_id`, `org_id` and

```json
"tereo_device": { "id": "…", "service": "robots", "owner": { "type": "user", "id": "…" } }
```

Introspection's `user_id` is the device user. Its lifetime is the service's `accessTokenTtlSeconds`.
Rights are read live, as for everyone; the claim names who the device is, not what it may do.

### 6. Management and key rotation (RFC 7592)

`GET`, `PUT` and `DELETE` at `registration_client_uri`, with
`Authorization: DPoP <registration access token>` and a `DPoP` proof (with `ath`) signed by a
**currently registered key**. 401 `invalid_token` otherwise, or when the device is not `active`.

- **Token rotation.** Every success returns a new `registration_access_token` (in the `GET` and `PUT`
  body). The one last used stays valid until a newer one is first used, so a lost response or a
  retry never strands the device: a retry with it gets another new token, and the newer one it
  replaced, never used, stays valid beside it. The first use of any newer token ends every older
  one. A device that loses all of them is re-enrolled. `DELETE` rotates too, then revokes.
- **`PUT`** takes the full metadata as in registration (`client_id`, if sent, must match the URL).
  The read-only members `GET` answers (`client_id_issued_at`, `registration_access_token`,
  `registration_client_uri`, `tereo_device_id`) are ignored, so a client may send back what it read
  with its changes. A new `jwks` replaces the keys; with one or two keys, the new can overlap the
  old. It emits `keys-rotated` when the key set changed and `updated` when the name did.
- **`DELETE`** answers 204 and revokes the device (reason `self`).

## Key algorithms

Registered keys, client assertions and DPoP proofs may be ES256 (P-256), ES384 (P-384) or ES512
(P-521); only EC keys, only public ones (a JWK with `d` is refused), `use` `sig` if given, and a
point that is on the curve. A service narrows the list with `allowedKeyAlgorithms`; registration and
rotation refuse other keys (`invalid_client_metadata`), and only a registered key of an allowed
algorithm signs a client assertion or proves an RFC 7592 call. Narrowing the list therefore stops
already registered keys of a dropped algorithm at once: a device holding only those must re-enrol
(its token requests answer `invalid_client`). A device of a service with no policy left may still
unenrol (`DELETE`) with any key it holds. (DPoP proofs at the other endpoints are checked against
all three, since they are not tied to a service until the key is.)

Two limits, so the choice is not over-read: Tereo signs access tokens with RS256 and keys of at
least 2048 bits (about 112-bit security), so a stronger device key does not strengthen the chain past
that; and no elliptic curve resists a quantum attacker. The SDK generates P-256 by default.

## DPoP and replay protection

DPoP is used only at `device-authorization`, the device code poll, `/oauth/register` and the 7592
routes. A proof is checked per RFC 9449: one `DPoP` header, `typ` `dpop+jwt`, an allowed `alg`, the
public `jwk` in the header (matching `alg`), `htm` the request's method, `htu` the URL built from
`PUBLIC_URL` and the path (no query), `iat` within 60 seconds either way, `ath` (base64url SHA-256
of the token) when a token is presented, and a `jti` not seen before. Accepting a proof at the
device authorization endpoint is a Tereo extension; the proof format is unchanged. No server nonce:
a client should still retry on `use_dpop_nonce` with the `DPoP-Nonce` value.

Access tokens of devices are plain bearer tokens: nothing else in core takes `DPoP` authorization.

`jti`s (of proofs, keyed by the proof key, and of client assertions, keyed by client) are spent in
Redis until they would expire. **Without Redis these fail closed**: the poll, registration, 7592
calls and device token requests answer 503 `temporarily_unavailable`. This is new behaviour for these
credentials only; the guarantee that existing `client_credentials` clients work without Redis
([auth.md](auth.md#rate-limits)) is unchanged. A device rides out the gap on its current access token
(up to `accessTokenTtlSeconds`) and retries.

## Who may enrol and manage

| Action                                           | Who                                                                                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enrol a device for yourself                      | An active member of the organization, when the service's `selfEnrol` is on, `ownerTypes` has `user`, and they hold `enrolPermission` (when set) in it |
| Enrol for another member or for the organization | That organization's `owner` or `admin` tier, or global `tereo.devices.write`                                                                          |
| See devices                                      | The owner: their own (`/v1/account/devices`). Org owner or admin: the organization's. Global `tereo.devices.read` (or `write`): all                   |
| Rename, revoke                                   | The owner (own devices), org owner or admin, `tereo.devices.write`                                                                                    |
| Move, require re-enrolment                       | Org owner or admin, `tereo.devices.write`                                                                                                             |

`tereo.devices.read` and `tereo.devices.write` are global-only; `admin` covers them. The admin tier
is capped by a delegated token's scopes as `requireOrgRole` is (it needs `tereo.organizations.write`).
Guests and devices are never device administrators.

A device's token is admitted to core's API as any `client_credentials` token is (full access, with
its live permissions, which the floor below keeps to its organization's ordinary ones). The two
kinds of authority that do not come from permissions are closed to it: of `/v1/account` it may only
read its own profile (`GET /v1/account/me`; everything else, from sessions and sign-in methods to
invitations and approving devices, is 403 `device_not_allowed`), and its membership, like a guest's,
gives it no right to read its organization or its members (`requireOrgRole` refuses it). An admin who may see but not change a device
gets 403 naming `tereo.devices.write`; one who may not see it gets 404.

## The permission floor

A device holds only role assignments **in its own organization**, in every scope mode and including
group-derived ones (`permissionsInScope` and its raw-SQL twin in `utils/db/roles.ts`), as the guest
floor works. Every Tereo administrative permission is global-only, so a device can never hold one;
org-assignable permissions (files, webhook events, audit write, the app's own) are allowed. Admins
add or remove a device's roles with `PUT /v1/admin/organizations/{id}/members/{userId}/roles`, using
the device's `userId`, under the usual rule that you grant only what you hold. A device is admitted
to core's API as any `client_credentials` token is, with these live permissions.

## Lifecycle

| Change                                                         | Effect                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Revoke** (`admin` or `account` `…/revoke`, or 7592 `DELETE`) | Status `revoked`, reason `admin`, `owner` or `self`; its access tokens and registration tokens end and its sockets close; the user is deactivated. Terminal (409 `device_revoked` afterwards)                                                                                       |
| **Owner deactivated**, or removed from the organization        | The owner's devices stop getting tokens (checked at issue) and their access tokens are revoked in that transaction (also when a guest owner is released by an organization's restore). Reactivating or re-adding the owner restores them. Organization-owned devices are unaffected |
| **Service deactivated**, or its `devices` block removed        | Its devices stop getting tokens (checked at issue) and their access tokens are revoked in that transaction. The devices stay                                                                                                                                                        |
| **Idle expiry**                                                | A worker job, hourly: an `active` device whose `last_seen_at` is older than `idleExpiryDays` (never-seen ones by their creation) becomes `reenrolment_required`, reason `idle`, keys dropped. Emits `expired`                                                                       |
| **Require re-enrolment**                                       | `POST /v1/admin/devices/{id}/require-reenrolment`: tokens end, keys dropped, status `reenrolment_required`, reason `admin`; emits `updated` with `reason`                                                                                                                           |
| **Move** (`POST /v1/admin/devices/{id}/move`)                  | See below                                                                                                                                                                                                                                                                           |
| **Re-enrolment**                                               | Flows 1–4 with `device_id`; approval is by someone who may enrol for the device's current owner. The device keeps its identity, with new keys                                                                                                                                       |

**Move** takes `owner` (`{ type: "user", userId }` or `{ type: "organization" }`), `history`
(`keep` or `purge`) and `keepKey` (default `false`). In one transaction the device's tokens end, it
keeps only the service's default roles, and the owner changes. It must re-enrol (status
`reenrolment_required`, reason `moved`, keys cleared) unless it moves from a user to the organization
with `keepKey: true`; a device already awaiting re-enrolment still awaits it, and its event says so.
The new owner's limit applies (409 `device_limit_reached`). Moving to the same owner is 400 `device_same_owner`; a user owner must be an
active member (`device_owner_not_member`); `device_owner_type` applies as at approval. A device cannot
move between organizations. `history` is a statement for the app, carried in the event: Tereo's own
audit is never purged.

Every change writes an audit entry (entity `Device`) in its transaction; the enrolment request's
approval and denial are audited as `DeviceAuthorization`.

## Events

Delivered to the device's service by webhook, in the change's transaction through the outbox:
`tereo.auth.device.enrolled`, `reenrolled`, `keys-rotated`, `updated`, `moved`, `expired`, `revoked`.
The device's **own service** receives them without any role, at the endpoints its document declares
and those its account creates through the API (which may subscribe to them without
`tereo.devices.read`); anyone else needs `tereo.devices.read` (`utils/webhookAccess.ts`).

| Event                | `data`                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------- |
| all                  | `deviceId`, `clientId`, `serviceId`, `organizationId`, `owner` (`{ type, id }`), `status` |
| `keys-rotated`       | also `keyIds`                                                                             |
| `updated`            | also `name` (renamed) or `reason: admin` (sent back to enrolment)                         |
| `moved`              | also `from`, `to` (`{ type, id }`), `history` (`keep` or `purge`), `reenrolmentRequired`  |
| `expired`, `revoked` | also `reason`                                                                             |

## Lists

A device's user and client are left out of `GET /v1/admin/users`, `GET /v1/admin/organizations/{id}/members`
and `GET /v1/admin/clients` unless `includeDevices=true` (the users list also shows them for
`filter[userType][equals]=device` and whenever `filter[id]` names users), so existing consumers see
no change. `userType` gains the value
`device`.

- `GET /v1/account/devices`: the caller's own (`filter[status][equals]`), `GET`, `PATCH`
  (`{ name }`, with `If-Match`) and `POST …/revoke` on `/v1/account/devices/{id}`.
- `GET /v1/admin/devices`: `filter[organizationId]`, `[ownerUserId]`, `[serviceId]` (`equals`),
  `filter[status]` (`equals`, `in`); sort `createdAt` (default), `name`, `lastSeenAt`; cursor paging with
  `includeTotal=true`. Also `GET`, `PATCH` (`{ name }`), `POST …/revoke`, `…/move`,
  `…/require-reenrolment`, every POST taking an `Idempotency-Key`. The ETag ignores `lastSeenAt`.

A device object: `id`, `clientId`, `userId`, `service`, `organization`, `owner` (user with `email` and
`name`, or the organization), `enrolledBy`, `name`, `description`, `softwareId`, `softwareVersion`,
`status`, `statusReason`, `keys` (`kid`, `alg`), `lastSeenAt`, `createdAt`, `updatedAt`.

## Rate limits

In Redis, failure-counted, per [auth.md](auth.md#rate-limits):

| Limit                                    | Rule                                                      |
| ---------------------------------------- | --------------------------------------------------------- |
| `POST /oauth/device-authorization`       | 30 per hour per IP and enrolment client                   |
| Wrong user codes (approve, deny, lookup) | 10 per 15 minutes per user, 30 per 15 minutes per IP; 429 |

Every user-code lookup spends an attempt against the caller and their IP before the code is read,
atomically, so concurrent guesses cannot all pass; a code naming a pending request gives both back.
No deployment-wide counter: a wrong code names no service to count it against, and one shared limit
would let anyone stop every approval. With 20^8 codes, ten minutes each, the per-caller limits keep
a guess at a live code improbable.

## Security notes

- No long-lived bearer secret: keys sign; the registration token is rotated on every use and needs a
  proof from a registered key.
- Code phishing (RFC 8628 section 5.4): the approval page shows the IP, time and the device's words
  as reported by the device; approval is always a click; codes last 10 minutes; wrong codes are
  limited.
- The floor keeps devices out of administration whatever roles are attempted.
- Revocation reaches the app by event within seconds; a token that escaped lives at most
  `accessTokenTtlSeconds`.
- A copied private key acts as that device until it rotates or is revoked.
- A stolen config file stops working when the owner is deactivated or leaves, or the device is
  moved or goes idle.

## What an app does

Declare `service.devices` (and the roles and enrolment permission it names), then use
`@tereo-io/sdk`:

- `createDeviceClient` from `@tereo-io/sdk/device` (Node): `enrol()` (flows 1–4, calling `onPrompt`
  with the code, link and QR text), `getAccessToken()` (signed assertions, cached tokens),
  `rotateKey()`, `reenrol()`, `unenrol()`, over a `KeyStore`; `FileKeyStore` ships (a `0600` file).
- `createAccessTokenVerifier` from `@tereo-io/sdk`: verifies an access token against core's JWKS
  (cached, refetched on an unknown `kid`) and returns its claims, `tereo_device` included. It proves
  who, not what the caller may do or that it was not just revoked: rights still come from
  introspection or the permission check.
- Handle the device events: close connections on `revoked`, `expired` and `moved`, and purge the
  device's history on `moved` with `history: "purge"`.

See [the SDK README](../../tereo-sdk/README.md#devices-and-local-token-verification).
