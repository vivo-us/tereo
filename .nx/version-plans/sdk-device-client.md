---
"@tereo-io/sdk": minor
---

`@tereo-io/sdk/device` enrols a machine and keeps its credentials (`createDeviceClient` with `ensureEnrolled()`, and `FileKeyStore`, which writes durably), with a `DeviceClientError` that tells a denied request (`access_denied`), a device sent back to enrolment (`needsReenrolment`) and a revoked one (`revoked`) apart. `createAccessTokenVerifier` checks Tereo access tokens against the JWKS core's discovery document names, for a required `audience`, `tereo_device` claim included. The webhook types gain the device events.

For review, what existing callers may notice: `AuthServiceUserType` gains `device`; a consumer switching over it exhaustively must handle the new value.
