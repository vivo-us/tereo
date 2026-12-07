---
core: patch
---

The test suite can report JSON responses that do not match the OpenAPI: set `OPENAPI_CONFORMANCE_LOG` for an int run. Test tooling only (adds `ajv` as a development dependency); nothing in the image changes.
