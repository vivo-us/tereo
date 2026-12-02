---
"@tereo-io/sdk": minor
"@tereo-io/react": minor
---

`hasPermission` treats `tereo.admin`, the superuser's name from tereo 0.9.0 on, as covering every permission, as well as `admin`, its name before. Take this release before upgrading core to 0.9.0, so a `tereo.admin` holder keeps every permission in your service.
