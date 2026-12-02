---
"@tereo-io/sdk": major
---

Updates take the resource's ETag; POSTs are safe to retry. Breaking:

- **Updates require `{ ifMatch }`.** `updateGroup`, `setGroupRoles`, `setUserReportsTo` (`users.setReportsTo`), `extendGuest` (`guests.extend`), `updateBucket`, `transferBucketOwnership`, `upsertBucketLifecyclePolicy`, `patchObject` and `updateShare` take a last `options: UpdateOptions` argument, `{ ifMatch: string }`, sent as `If-Match`: the `etag` their `get…` now returns (`"*"` is refused). `upsertBucketLifecyclePolicy` also takes `{ ifNoneMatch: "*" }` to create a policy only while the bucket has none. A stale one fails with core's `412 precondition_failed`; fetch the resource again.
- **`get…` results carry `etag`.** `getGroup`, `getUser`, `getGuest`, `getBucket`, `getBucketLifecyclePolicy`, `getObject` and `getShare` return `WithEtag<T>`, and so do the updates above but `setGroupRoles` and `setUserReportsTo`. On `getObject`, `etag` is core's ETag for the object, replacing the content hash in that field.

Upgrading: give each existing update call `{ ifMatch: resource.etag }` from a fresh read, or switch it to `modify`, which reads, changes and retries for you.

Added: every `POST` the SDK sends carries an `Idempotency-Key` (a fresh UUID per call, reused by its retries), so a retry after a timeout never repeats the change. A key the caller sets is kept. Core never stores a response that holds a secret (`inviteGuest`, `issueGuestPasswordSetupLink`, `presignObjectUrl`, `createShare`, `createArchive`): a retry after such a call succeeded gets `409 idempotency_response_not_stored`, which the SDK does not retry and throws as a `RequestError` with that `coreCode`.

Added: `modify`, read-modify-write with the ETag handled: `guests.modify(id, change)`, and `files.modifyBucket`, `modifyObject`, `modifyShare` and `modifyBucketLifecyclePolicy` (updates only). Each reads the resource, calls `change(current)` and writes what it returns under that version; on `412 precondition_failed` it reads again and reruns `change` (4 attempts by default, `{ attempts }` to change it), then throws the last `412`. `change` may run more than once, so it must have no side effects; `undefined` or `null` skips the write. `readModifyWrite({ get, update }, change)` does the same for any other pair, such as a group's. `WithEtag`, `UpdateOptions` and `UpsertOptions` are exported, and `files.upsertBucketLifecyclePolicy` takes `{ ifNoneMatch: "*" }` too.
