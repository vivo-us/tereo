// Every file under src/tests over 800 lines must be listed here with its
// reason. The layout test fails on an unlisted file over 800, on a listed file
// over its ceiling, and on a listed file at or under 800 or missing.
import type { OversizeEntry } from "../support/pure/testLayout.js";

export const OVERSIZE: ReadonlyArray<OversizeEntry> = [
  {
    path: "support/pure/routeAllowlists.ts",
    ceiling: 900,
    reason:
      "Every route outside the permission, idempotency and ETag conventions with its reason, one list per convention; the convention tests read them together, so splitting by list would only scatter one record",
  },
  {
    path: "routes/v1/audit/entries/entries.get.test.ts",
    ceiling: 1390,
    reason:
      "GET /v1/audit/entries main behaviour: every list filter and operator, filter[q] search, facets and cursor paging; already split from POST, with its validation, limits and permissions in aspect files",
  },
  {
    path: "utils/provisioning/apply.test.ts",
    ceiling: 1630,
    reason:
      "applyProvisioning main behaviour, one section per item kind it applies (services, login clients, custom roles, webhooks, integrations, declarations, guest roles and default roles, retirement and the 409 managed_by_provisioning edits); function module with no methods to split on, and its errors, permissions, audit and races already live in aspect files",
  },
];
