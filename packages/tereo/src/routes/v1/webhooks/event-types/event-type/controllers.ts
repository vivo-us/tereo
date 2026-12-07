import { eventTypeParamSchema } from "./schemas.js";
import db from "../../../../../utils/db/index.js";
import type { Request, Response } from "express";
import {
  validateParams,
  refuseQuery,
} from "../../../../../utils/validateReq.js";

export const getEventType = async (req: Request, res: Response) => {
  refuseQuery(req);
  const { eventType } = validateParams(eventTypeParamSchema, req);

  const et = await db.eventTypes.getByEventType(eventType);

  res.json(et);
};
