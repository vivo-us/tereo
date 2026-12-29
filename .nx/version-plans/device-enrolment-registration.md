---
core: minor
---

Approved devices register their own public keys at `POST /oauth/register` (RFC 7591) with the single-use, DPoP-bound initial access token their approval gave them, get access tokens with `client_credentials` and a signed `private_key_jwt` assertion (RFC 7523), and read, update (rotate their keys) or delete (unenrol) their registration at `/oauth/register/{clientId}` (RFC 7592). Each device is its own `device` user and client in the organization it was approved for, with its service's default roles there; its tokens carry the `tereo_device` claim (device, service and owner) and end with its owner's account or membership, its organization or its service. Discovery adds `registration_endpoint`, `private_key_jwt` and `token_endpoint_auth_signing_alg_values_supported`.

For review, what existing callers may notice: `POST /oauth/token` takes any request carrying `client_assertion` or `client_assertion_type` as a device's (no other client sends them; they authenticate with a secret or none), so a malformed one now gets the device's errors. `PUT /oauth/register/{clientId}` refuses members it does not know but ignores the read-only ones its `GET` answers. `POST /oauth/token` errors may carry `tereo_device_status`; a consumer switching over them exhaustively must handle it.
