---
"@tereo-io/sdk": major
---

Removes the deprecated `AuthContext.oauthClientId` (read `clientId`; the `tereo.oauth.client_id` span attribute now comes from it) and the ignored `UploadPartInput.contentType` (parts are always sent as `application/octet-stream`). `NotificationDelivery.sentAt` and `Notification.summary` are now required, still nullable, because core always sends them.
