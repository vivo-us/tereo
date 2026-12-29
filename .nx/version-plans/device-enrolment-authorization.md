---
core: minor
---

Devices start their enrolment at `POST /oauth/device-authorization` (RFC 8628), each request bound to the device's key with a DPoP proof (RFC 9449) and polled with the device code grant, and a person approves or denies it through `/v1/account/device-approvals/{userCode}`, whose view shows the roles the device will get, the software it reports and the organizations the caller may enrol it in. An app turns this on with a `service.devices` block in its provisioning document: its public enrolment client, who may enrol, default roles, `maxPerOwner` (at most `DEVICE_MAX_PER_OWNER`), idle period, token lifetime and key algorithms. Discovery advertises `device_authorization_endpoint` and `dpop_signing_alg_values_supported`.

For review, what existing callers may notice: a client's `grantTypes` gain the device code grant, and `POST /oauth/token` errors gain `authorization_pending`, `slow_down`, `expired_token` and `invalid_dpop_proof`; a consumer switching over these exhaustively must handle the new values. The approval API answers 409 `already_decided` and 410 `expired_token` for a code that names a request no longer open (404 stays for an unknown one).
