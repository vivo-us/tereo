---
"@tereo-io/sdk": major
---

Updates take the resource's ETag; POSTs are safe to retry. Breaking:

- **Updates require `{ ifMatch }`.** `updateGroup`, `setGroupRoles`, `setUserReportsTo` (`users.setReportsTo`), `extendGuest` (`guests.extend`), `updateBucket`, `transferBucketOwnership`, `upsertBucketLifecyclePolicy`, `patchObject` and `updateShare` take a last `options: UpdateOptions` argument, `{ ifMatch: string }`, sent as `If-Match`: the `etag` their `get…` now returns (`"*"` is refused). `upsertBucketLifecyclePolicy` also takes `{ ifNoneMatch: "*" }` to create a policy only while the bucket has none. A stale one fails with core's `412 precondition_failed`; fetch the resource again.
- **`get…` results carry `etag`.** `getGroup`, `getUser`, `getGuest`, `getBucket`, `getBucketLifecyclePolicy`, `getObject` and `getShare` return `WithEtag<T>`.

Added: every `POST` the SDK sends carries an `Idempotency-Key` (a fresh UUID per call, reused by its retries), so a retry after a timeout never repeats the change. A key the caller sets is kept. Core never stores a response that holds a secret (`inviteGuest`, `issueGuestPasswordSetupLink`, `presignObjectUrl`, `createShare`, `createArchive`): a retry after such a call succeeded gets `409 idempotency_response_not_stored`, which the SDK does not retry and throws as a `RequestError` with that `coreCode`.
