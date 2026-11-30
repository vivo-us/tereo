## 0.1.2 (2026-11-30)

### 🩹 Fixes

- The repository moved to `github.com/vivo-us/tereo`. The packages' `repository`, `homepage` and `bugs` links point there, and core's image and Helm chart are published as `ghcr.io/vivo-us/tereo` and `oci://ghcr.io/vivo-us/charts/tereo` from this release on; releases up to 0.8.3 stay at `ghcr.io/tereo-io/tereo` and `oci://ghcr.io/tereo-io/charts/tereo`. Package names do not change. ([#77](https://github.com/vivo-us/tereo/pull/77))

### ❤️ Thank You

- Aaron Leman

## 0.1.1 (2026-11-16)

### 🚀 Features

- First release: `TereoAuthProvider`, `useAuth`, `useApi`, `usePublicApi` and `useCompleteSignIn` give a React app sign-in through Tereo, a session shared by tabs, an API client that renews its token, permission checks and live updates from core's socket. ([#62](https://github.com/tereo-io/tereo/pull/62))

### ❤️ Thank You

- Aaron Leman