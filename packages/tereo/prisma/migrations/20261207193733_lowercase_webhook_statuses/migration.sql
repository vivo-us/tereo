ALTER TYPE "webhooks"."webhook_endpoint_status" RENAME VALUE 'ACTIVE' TO 'active';
ALTER TYPE "webhooks"."webhook_endpoint_status" RENAME VALUE 'PAUSED' TO 'paused';
ALTER TYPE "webhooks"."webhook_endpoint_status" RENAME VALUE 'DISABLED' TO 'disabled';
ALTER TYPE "webhooks"."webhook_delivery_status" RENAME VALUE 'PENDING' TO 'pending';
ALTER TYPE "webhooks"."webhook_delivery_status" RENAME VALUE 'SUCCESS' TO 'success';
ALTER TYPE "webhooks"."webhook_delivery_status" RENAME VALUE 'FAILED' TO 'failed';
