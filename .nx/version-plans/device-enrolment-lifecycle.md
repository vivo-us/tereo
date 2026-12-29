---
core: minor
"@tereo-io/sdk": minor
---

Account (`/v1/account/devices`) and admin (`/v1/admin/devices`) APIs list, show, rename, move, revoke and send devices back to enrolment: a person manages the devices they own, an organization's owners and admins its devices, and `tereo.devices.read`/`tereo.devices.write` holders every organization's. Devices unused past their app's idle period must re-enrol (an hourly job). Device changes reach signed-in users live: core sends `auth:devices:changed` (`DeviceChangePayload` in `@tereo-io/sdk/realtime`) to the device's owner (and its previous owner after a move), its organization's owners and admins and global device readers.

For review, what existing callers may notice: `ServerToClientEvents` (`@tereo-io/sdk/realtime`) gains `auth:devices:changed`.
