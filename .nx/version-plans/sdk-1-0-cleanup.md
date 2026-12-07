---
"@tereo-io/sdk": major
---

Removes the deprecated `AuthContext.oauthClientId` (read `clientId`; the `tereo.oauth.client_id` span attribute now comes from it) and the ignored `UploadPartInput.contentType` (parts are always sent as `application/octet-stream`). Core refuses unknown query parameters with `400 invalid_request`, so the open-ended parameter types of `ListEntriesParams` (audit entries) and `listGuests` pass any key through, so a misspelled or bare filter name now gets a `400` instead of being ignored; use the documented `filter[field]` form. `NotificationDelivery.sentAt` and `Notification.summary` are now required, still nullable, because core always sends them.
