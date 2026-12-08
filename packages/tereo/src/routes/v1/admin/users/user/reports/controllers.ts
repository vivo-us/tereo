import { UserReportsFiltersSchema, UserReportsQuerySchema } from "./schemas.js";
import { formatUserReport } from "../../../../../../utils/transformers.js";
import { listReports } from "../../../../../../utils/reportsTo.js";
import db from "../../../../../../utils/db/index.js";
import { UserIdParamSchema } from "../schemas.js";
import type { Request, Response } from "express";
import {
  validateParams,
  validateQuery,
} from "../../../../../../utils/validateReq.js";
import {
  buildCursorPageResponse,
  pageLoadedRows,
  pageWindow,
} from "../../../../../../utils/cursor.js";

/**
 * A page of who reports to the user: directly, or at every level below. Every
 * page reads the whole tree, so one past the limits is refused, never cut.
 */
export const listUserReports = async (req: Request, res: Response) => {
  const { id } = validateParams(UserIdParamSchema, req);
  const query = validateQuery(UserReportsQuerySchema, req, {
    siblings: [UserReportsFiltersSchema],
  });
  const { transitive } = validateQuery(UserReportsFiltersSchema, req, {
    siblings: [UserReportsQuerySchema],
  });
  await db.users.get(id);

  const window = pageWindow(query);
  const rows = await listReports(id, { transitive });
  const page = buildCursorPageResponse(
    pageLoadedRows(rows, query, window),
    query,
    window
  );
  res.json({ ...page, data: page.data.map(formatUserReport) });
};
