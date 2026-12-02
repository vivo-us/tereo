---
core: minor
---

The image runs on Node 26 (`node:26-alpine`), and local development needs Node 26 (`.nvmrc`, `engines`). `undici` moves to 8, the version Node 26's `fetch` bundles, so webhook delivery and OIDC requests keep their pinned connections. The rest is tooling: shared scripts, a licence check, repository-wide formatting, `import type`, and `@/` imports in the admin UI.
