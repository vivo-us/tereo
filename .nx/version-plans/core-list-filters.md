---
core: major
---

List filters follow 5.15 strictly. Breaking:

- **Every `filter[...]` is checked.** A list that declares no filters answers `400 invalid_request` to any `filter[...]` (it ignored them and answered unfiltered), and an `filter[x_op]` for an unknown field, or with no `filter[x]` beside it, is a `400`.
- **Ranges are written in the key.** `filter[createdAt]=…&filter[createdAt_op]=gte` is a `400`; write `filter[createdAt_gte]`. A repeated range key (`filter[createdAt_gte]` twice) adds a clause, as every filter does, instead of a `400`. The unused `has` operator is gone.
- **Equality filters are `filter[...]`.** `GET /v1/admin/groups` takes `filter[organizationId]`, `filter[definitionSource]` and `filter[q]` (was `organizationId`, `definitionSource`, `q`); `GET /v1/admin/notifications/connections` takes `filter[channel]` (was `channel`); `GET /v1/account/organizations` takes `filter[q]` (was `search`). The old names are a `400`. `includeArchived` stays a flag.

The OpenAPI documents every list's filters, and each one's operators, as query parameters, written from the filters the code declares (`npm run openapi:filters`) and checked against them by a test.
