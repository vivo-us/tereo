---
"@tereo-io/sdk": minor
---

`core.organizations.invites` creates, lists, reads and revokes an organization's invites (`create`, `list`, `get`, `revoke`, `resend`). Invites carry `emailStatus` (`pending`, `sent`, `failed`, `unknown` when an emailed invite has no notification to read, or `null` when not emailed); `resend` sends a pending, emailed invite again with a new link.
