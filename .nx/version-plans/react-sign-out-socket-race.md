---
"@tereo-io/react": patch
core: patch
---

Signing out no longer races core's session-revoked event: the events socket could deliver it before end-session answered, aborting end-session (so the SSO session survived) and leaving a blank page. `endLocalSession` now does nothing while a sign-out is under way in the page.
