---
"@tereo-io/sdk": patch
---

`listGroups` sends `organizationId`, `definitionSource` and `q` as `filter[organizationId]`, `filter[definitionSource]` and `filter[q]`, which core now requires; its options are unchanged. Against a core older than this release those filters are ignored (the older core reads the bare names), so `listGroups` with filters needs core upgraded first.
