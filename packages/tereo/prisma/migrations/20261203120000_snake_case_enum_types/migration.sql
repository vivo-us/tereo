-- Postgres type names for the enums that were created with their Prisma names.
-- Renamed in place: the columns keep their data and their defaults and indexes
-- follow the type.
ALTER TYPE "audit"."Action" RENAME TO "action";
ALTER TYPE "files"."BucketPolicy" RENAME TO "bucket_policy";
ALTER TYPE "notifications"."NotificationChannel" RENAME TO "notification_channel";
ALTER TYPE "notifications"."NotificationDeliveryStatus" RENAME TO "notification_delivery_status";
ALTER TYPE "notifications"."NotificationStatus" RENAME TO "notification_status";
ALTER TYPE "webhooks"."WebhookDeliveryStatus" RENAME TO "webhook_delivery_status";
ALTER TYPE "webhooks"."WebhookEndpointStatus" RENAME TO "webhook_endpoint_status";
