import env from "@/lib/env";

// Written into public/ by `npm run openapi:sync` as JSON (Redoc loads it
// faster than YAML), beside tereo.yaml; relative to the app's base
// path, so it resolves wherever the build is served.
export const SPEC_URL = `${env.HOME_PATH}openapi/tereo.json`;
