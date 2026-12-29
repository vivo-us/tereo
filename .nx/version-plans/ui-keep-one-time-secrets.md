---
core: patch
---

The admin UI's dialogs that show a secret once (client secrets, webhook signing secrets, SCIM tokens, invite and password links, recovery codes) no longer close on Escape or a click outside, only with their own button. Adding a service, inviting, and regenerating recovery codes can no longer be closed while the request that returns the secret is running.
