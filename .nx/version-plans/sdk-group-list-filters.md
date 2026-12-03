---
"@tereo-io/sdk": patch
---

`listGroups` sends `organizationId`, `definitionSource` and `q` as `filter[organizationId]`, `filter[definitionSource]` and `filter[q]`, which core now requires; its options are unchanged.
