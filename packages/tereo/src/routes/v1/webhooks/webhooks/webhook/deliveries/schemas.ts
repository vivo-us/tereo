import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { pgDate, pgText } from "../../../../../../utils/pgInput.js";
import { z } from "zod";

export const webhookEndpointIdParamSchema = z.object({
  id: z.guid(),
});

export const getWebhookDeliveriesQuerySchema = createCursorQuerySchema({
  filters: {
    status: {
      operators: ["equals", "in"],
      schema: z.enum(["pending", "success", "failed"]),
    },
    eventType: {
      operators: ["equals"],
      schema: pgText(),
    },
    createdAt: {
      operators: ["gte", "lte"],
      schema: pgDate(),
    },
  },
  sortFields: {
    createdAt: "createdAt",
  },
  defaultSort: "createdAt",
});

export const bulkRetrySchema = z.strictObject({
  createdAfter: pgDate().optional(),
  createdBefore: pgDate().optional(),
  eventType: pgText().max(100).optional(),
  limit: z.number().int().min(1).max(1000).default(100),
});
