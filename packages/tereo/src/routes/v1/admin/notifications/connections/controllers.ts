import { getAdapter } from "../../../../../utils/notifications/channels/index.js";
import { withTransaction } from "../../../../../utils/transaction.js";
import type { Prisma } from "../../../../../utils/db/prisma.js";
import { ConflictError } from "../../../../../utils/errors.js";
import { validateUser } from "../../../../../utils/auth.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  formatConnection,
  parseWith,
  record,
  seal,
} from "../../../../../utils/notifications/connectionAdmin.js";
import {
  validateBody,
  validateQuery,
} from "../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageWindow,
} from "../../../../../utils/cursor.js";
import {
  CreateConnectionSchema,
  ListConnectionsFiltersSchema,
  ListConnectionsQuerySchema,
} from "./schemas.js";

export const listConnections = async (req: Request, res: Response) => {
  const query = validateQuery(ListConnectionsQuerySchema, req, {
    siblings: [ListConnectionsFiltersSchema],
  });
  validateQuery(ListConnectionsFiltersSchema, req, {
    siblings: [ListConnectionsQuerySchema],
  });
  const { where, orderBy, direction, countWhere } = pageWindow(query);
  const page = buildCursorPageResponse(
    await db.notificationConnections.listPage({
      take: query.limit,
      where,
      orderBy,
      countWhere,
    }),
    query,
    { direction }
  );
  const errors = await db.notificationConnections.latestDeliveryErrors(
    page.data.map((r) => r.id)
  );
  res.json({
    ...page,
    data: page.data.map((r) => {
      const error = errors.get(r.id);
      return {
        ...formatConnection(r),
        lastDeliveryError: error
          ? { message: error.message, at: error.at.toISOString() }
          : null,
      };
    }),
  });
};

export const createConnection = async (req: Request, res: Response) => {
  const auth = validateUser(req);
  const body = validateBody(CreateConnectionSchema, req);
  const adapter = getAdapter(body.channel);
  const settings = parseWith(
    adapter.settingsSchema,
    body.settings,
    "invalid_settings"
  );
  const secrets =
    body.secrets === undefined
      ? undefined
      : parseWith(adapter.secretsSchema, body.secrets, "invalid_secrets");

  const created = await withTransaction(async (tx) => {
    await db.notificationConnections.lockChannel(body.channel, tx);
    if (
      await db.notificationConnections.getBySlug(body.channel, body.slug, tx)
    ) {
      throw new ConflictError(
        `A ${body.channel} connection with slug "${body.slug}" already exists`,
        "slug_taken"
      );
    }
    const hasDefault = await db.notificationConnections.getDefault(
      body.channel,
      tx
    );
    let row = await db.notificationConnections.create(
      {
        channel: body.channel,
        slug: body.slug,
        displayName: body.displayName,
        settings: settings as Prisma.InputJsonValue,
        isDefault: !hasDefault,
        isEnabled: body.isEnabled ?? true,
        maxPerMinute: body.maxPerMinute ?? null,
        createdBy: auth.userId,
        updatedBy: auth.userId,
      },
      tx
    );
    if (secrets !== undefined) {
      // The sealed value is bound to the row id, which exists only now.
      row = await db.notificationConnections.update(
        row.id,
        { secrets: await seal(row.id, secrets) },
        tx
      );
    }
    await record(tx, auth, "CREATE", row);
    return row;
  });

  res.status(201).json(formatConnection(created));
};
