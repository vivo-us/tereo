---
core: major
---

Configuration is stricter and its names are consistent.

Nine environment variables are renamed. Core refuses to start while an old name is set, naming the new one, so a deploy cannot silently fall back to a default (a longer session, a longer log retention). The old names are not otherwise read:

- `JWT_ACCESS_TOKEN_TTL` is now `JWT_ACCESS_TOKEN_TTL_SECONDS`
- `JWT_REFRESH_TOKEN_TTL` is now `JWT_REFRESH_TOKEN_TTL_SECONDS`
- `USER_SESSION_TTL` is now `USER_SESSION_TTL_SECONDS`
- `USER_SESSION_IDLE_TTL` is now `USER_SESSION_IDLE_TTL_SECONDS`
- `AUTHORIZATION_CODE_TTL` is now `AUTHORIZATION_CODE_TTL_SECONDS`
- `LOGIN_FLOW_TTL` is now `LOGIN_FLOW_TTL_SECONDS`
- `TOTP_VERIFICATION_TTL` is now `TOTP_VERIFICATION_TTL_SECONDS`
- `TOTP_SETUP_TTL` is now `TOTP_SETUP_TTL_SECONDS`
- `ACCESS_LOG_RETENTION_DAYS` is now `FILE_SERVICE_ACCESS_LOG_RETENTION_DAYS`

Boolean environment variables accept only `true` or `false`; `1`, `0` and `yes` stop start-up. `PROVISIONING_FILE` is refused the same way (use `PROVISIONING_PATH`), and the warnings about stale provisioning paths are gone. The Helm chart no longer refuses the old single-Deployment keys (`replicaCount`, `resources`, `preStopSleepSeconds`, `worker.enabled`); they are now ignored.
