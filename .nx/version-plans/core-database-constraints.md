---
core: major
---

Database constraints are tightened, and the migration changes some existing rows. For operators upgrading:

- Archive requests without a creator now belong to the system user. Plain signed archive URLs for those requests are refused.
- Webhook secret hints are never null. An endpoint with an empty hint shows `...`.
- Multipart uploads that have parts staged before parts were bound to their upload are aborted by the migration. No event or audit entry is written for them; clients start those uploads again.
- Password hashes, recovery codes and share passwords last set in the old `saltHex:keyHex` format no longer verify. Reset them: users set a new password or generate new recovery codes, and share passwords are set again.
