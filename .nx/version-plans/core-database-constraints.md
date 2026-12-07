---
core: major
---

Database constraints are tightened, and the migration changes some existing rows. For operators upgrading:

- Archive requests without a creator now belong to the system user. Plain signed archive URLs for those requests are refused.
- Webhook secret hints are never null. An endpoint with an empty hint shows `...`.
- Multipart uploads that have parts staged before parts were bound to their upload are aborted by the migration. No event or audit entry is written for them; clients start those uploads again.
- Password hashes, recovery codes and share passwords last set in the old `saltHex:keyHex` format no longer verify. Reset them: users set a new password or generate new recovery codes, and share passwords are set again. Before upgrading, count what is affected (current hashes start with `scrypt$`):

  ```sql
  SELECT count(*) FROM "auth"."users" WHERE password_hash IS NOT NULL AND password_hash NOT LIKE 'scrypt$%';
  SELECT count(*) FROM "auth"."recovery_codes" WHERE used_at IS NULL AND code_hash NOT LIKE 'scrypt$%';
  SELECT count(*) FROM "files"."shares" WHERE password_hash IS NOT NULL AND password_hash NOT LIKE 'scrypt$%';
  ```

- During a rolling upgrade, 0.9.x pods log errors on multipart part reads and inserts (the `aad_bound` column is gone) until they are replaced; scale the worker down first or expect transient errors that are retried.
