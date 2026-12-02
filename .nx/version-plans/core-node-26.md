---
core: minor
---

The image runs on Node 26 (`node:26-alpine`), and local development needs Node 26 (`.nvmrc`, `engines`). Nothing else changes at run time: the rest is tooling (shared scripts, a licence check, repository-wide formatting, `import type`, and `@/` imports in the admin UI).
