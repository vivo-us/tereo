---
core: major
---

Access tokens without `typ: at+jwt` (RFC 9068), issued by cores before 0.8, are refused with `401`; their clients refresh. The five-minute rollout grace for them is gone. Also: `INTERNAL_NETWORK_CIDRS` is validated at start (an entry that is not a CIDR stops core instead of being skipped), and `WEBHOOK_DELIVERY_RETENTION_DAYS` (default 90) and `NOTIFICATION_RETENTION_DAYS` (default 30) set how long deliveries and notifications are kept.
