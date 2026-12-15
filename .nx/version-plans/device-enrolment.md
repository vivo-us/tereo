---
core: minor
"@tereo-io/sdk": minor
---

Device enrolment for non-human agents (#118). An app that declares `service.devices` in its provisioning document lets a machine enrol itself: a person approves it at `/device` (RFC 8628, bound to the device's key with DPoP), it registers its own public key (RFC 7591), gets tokens with signed client assertions (RFC 7523) and rotates its keys or unenrols itself (RFC 7592). Each device is its own principal in one organization, owned by a person or the organization, and its roles count only there. Account, admin and the admin UI list, rename, move, revoke and send devices back to enrolment; devices unused past their app's idle period must re-enrol. New: `tereo.devices.read` and `tereo.devices.write`, seven `tereo.auth.device.*` events, `DEVICE_MAX_PER_OWNER`, `includeDevices` on the user, member and client lists (which leave devices out by default) and the `device` user type. Nothing changes for an app without the block. See [docs/devices.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo/docs/devices.md).

`@tereo-io/sdk/device` enrols a machine and keeps its credentials (`createDeviceClient`, `FileKeyStore`), and `createAccessTokenVerifier` checks Tereo access tokens against its JWKS, `tereo_device` claim included. The provisioning types gain `devices`, and the webhook types the device events.
