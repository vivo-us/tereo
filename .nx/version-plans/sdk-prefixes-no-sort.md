---
"@tereo-io/sdk": major
---

`ListPrefixesOptions` no longer offers `sortDir`: the prefix listing pages forward in a fixed order (folders, then objects) and ignored it. A call that passed one no longer compiles; drop it.
