---
core: minor
"@tereo-io/react": minor
---

The admin UI approves devices at `/device` (the code formatted, the roles the device will get, its software, a countdown, and the organizations and owners the person may choose) and manages them on Devices screens in My account, a user's and an organization's details: rename, move, revoke and send back to enrolment, as far as core allows the viewer, refreshed live. `@tereo-io/react` passes core's `auth:devices:changed` on as a `devices` event.

For review, what existing callers may notice: `TereoEvent` (`@tereo-io/react`) gains `devices`, so an exhaustive `switch` over it needs a case.
