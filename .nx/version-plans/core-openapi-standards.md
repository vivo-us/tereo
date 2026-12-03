---
core: patch
---

The OpenAPI now matches how core authorizes:

- **Group, organization and notification reads say what they need.** The 21 operations that authorize in their controller (`/v1/admin/groups/**`, `/v1/admin/organizations/{id}/**`, `GET /v1/notifications/{id}`) name the permission or organization role in their Required permissions block instead of "any signed-in user".
- **Public-bucket object reads take a token or none** (`security: [{}, { BearerAuth: [] }]`), as the routes do.
- **SCIM 2.0 is in the spec.** The 15 `/scim/v2` operations are documented with their RFC 7643/7644 shapes, the `ScimBearer` security scheme, SCIM error bodies and `application/scim+json`.
