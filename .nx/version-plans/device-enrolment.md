---
core: minor
---

Device enrolment for non-human agents (#118). An app that declares `service.devices` in its provisioning document lets a machine enrol itself: a person approves it at `/device` (RFC 8628, bound to the device's key with DPoP), it registers its own public key (RFC 7591), gets tokens with signed client assertions (RFC 7523) and rotates its keys or unenrols itself (RFC 7592). Each device is its own principal in one organization, owned by a person or the organization, and its roles count only there. The model: the `device` user type with its permission floor, `auth.devices` and `auth.device_authorizations`, `tereo.devices.read` and `tereo.devices.write`, seven `tereo.auth.device.*` events, `DEVICE_MAX_PER_OWNER`, and `includeDevices` on the user, member and client lists (which leave devices out by default). Devices stay out of other organizations, invitations, the member routes and every account route but `GET /v1/account/me`. Nothing changes for an app without the block. See [docs/devices.md](https://github.com/vivo-us/tereo/blob/master/packages/tereo/docs/devices.md).

For review, what existing callers may notice: the `userType` values gain `device`; a consumer switching over them exhaustively must handle the new value.
