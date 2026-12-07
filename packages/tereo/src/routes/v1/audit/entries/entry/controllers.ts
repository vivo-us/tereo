import { auditOrganizationQuerySchema } from "../../../../../middleware/organizationId.js";
import db from "../../../../../utils/db/index.js";
import { entryParamsSchema } from "./schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
} from "../../../../../utils/validateReq.js";

export const getEntry = async (req: Request, res: Response) => {
  refuseQuery(req, auditOrganizationQuerySchema);
  const params = validateParams(entryParamsSchema, req);
  const entry = await db.auditLogEntries.getById(
    params.id,
    req.auditOrganizationId,
    req.auditSourceScope
  );
  res.json(entry);
};
