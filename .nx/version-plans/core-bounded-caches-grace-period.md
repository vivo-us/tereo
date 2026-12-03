---
core: patch
---

The Helm chart's `terminationGracePeriodSeconds` now follows `env.SHUTDOWN_TIMEOUT_SECONDS` (default 25) plus 5 seconds, plus `api.preStopSleepSeconds` on API pods, and is set on worker pods too. The OIDC discovery cache and the SMTP transport cache are bounded (500 entries) and expire (1 hour, 5 minutes), and the cached default organization reloads in the background every 10 minutes.
