import { enqueueCommittedDelivery } from "../../../../../../jobs/webhookQueues.js";
import { webhookScope } from "../../../../../../utils/webhookOwnership.js";
import { withTransaction } from "../../../../../../utils/transaction.js";
import { validateUser } from "../../../../../../middleware/auth.js";
import { logAuditTx } from "../../../../../../utils/outbox.js";
import db from "../../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  assertNotManagedByIntegration,
  getVisibleEndpoint,
  isFileEvent,
  mayResendFileEvents,
  redactUnreadable,
} from "../../../../../../utils/webhookAccess.js";
import {
  validateBody,
  validateParams,
  validateQuery,
  refuseQuery,
} from "../../../../../../utils/validateReq.js";
import {
  ArchivedError,
  BadRequestError,
  ForbiddenError,
} from "../../../../../../utils/errors.js";
import {
  pageWindow,
  buildCursorPageResponse,
} from "../../../../../../utils/cursor.js";
import {
  webhookEndpointIdParamSchema,
  getWebhookDeliveriesQuerySchema,
  bulkRetrySchema,
} from "./schemas.js";

export const listDeliveries = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const scope = webhookScope(req);
  const { id } = validateParams(webhookEndpointIdParamSchema, req);
  const query = validateQuery(getWebhookDeliveriesQuerySchema, req);

  await getVisibleEndpoint(id, auth, scope);

  const { where, orderBy, direction, countWhere } = pageWindow(query, {
    webhookEndpointId: id,
  });

  const result = await db.webhookDeliveries.getPaginated({
    take: query.limit,
    orderBy,
    where,
    countWhere,
  });

  const data = await redactUnreadable(auth, scope, result.data);
  res.json(buildCursorPageResponse({ ...result, data }, query, { direction }));
};

/**
 * 400 `invalid_endpoint_status` unless the endpoint is active: the worker
 * fails a delivery to a paused or disabled endpoint without sending it.
 */
export const assertRetryableEndpoint = (status: string): void => {
  if (status !== "active") {
    throw new BadRequestError(
      "invalid_endpoint_status",
      "Deliveries can be retried only for an active endpoint; re-enable it first"
    );
  }
};

export const bulkRetryDeliveries = async (req: Request, res: Response) => {
  refuseQuery(req);
  const auth = validateUser(req);
  const scope = webhookScope(req);
  const { organizationId } = scope;
  const { id } = validateParams(webhookEndpointIdParamSchema, req);
  const body = validateBody(bulkRetrySchema, req);

  const endpoint = await getVisibleEndpoint(id, auth, scope);
  assertNotManagedByIntegration(endpoint, scope);
  if (endpoint.archivedAt) {
    throw new ArchivedError(
      "Webhook endpoint is archived; restore it before retrying deliveries"
    );
  }
  assertRetryableEndpoint(endpoint.status);
  // Anyone else's bulk retry leaves the file deliveries out.
  const withFileEvents = mayResendFileEvents(auth, endpoint);
  if (!withFileEvents && body.eventType && isFileEvent(body.eventType)) {
    throw new ForbiddenError(
      "Only the endpoint's creator or tereo.webhooks.admin may retry its file deliveries"
    );
  }

  const reset = await withTransaction(async (tx) => {
    const rows = await db.webhookDeliveries.bulkResetForRetry(
      id,
      { ...body, excludeFileEvents: !withFileEvents },
      tx
    );
    if (rows.length > 0) {
      await logAuditTx(tx, {
        auth,
        organizationId,
        action: "UPDATE",
        entityType: "WebhookEndpoint",
        entityId: id,
        metadata: {
          action: "retry-deliveries",
          retriedCount: rows.length,
          filters: body,
          ...(!withFileEvents && { fileEventsExcluded: true }),
        },
      });
    }
    return rows;
  });

  for (const delivery of reset) await enqueueCommittedDelivery(delivery);

  res.status(202).json({ retriedCount: reset.length });
};
