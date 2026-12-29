---
"@tereo-io/sdk": minor
---

Provisioning documents' `ClientEntry` gains `wildcardRedirectUris` (default `false`): the client's redirect and post-logout URIs may be one-label wildcards such as `https://*.preview.example.com/callback`, for development clients.
