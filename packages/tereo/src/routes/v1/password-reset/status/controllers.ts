import { refuseQuery } from "../../../../utils/validateReq.js";
import type { Request, Response } from "express";
import db from "../../../../utils/db/index.js";

/** Whether resets can be sent, so the sign-in page knows to offer one. */
export const getPasswordResetStatus = async (req: Request, res: Response) => {
  refuseQuery(req);
  const connection = await db.notificationConnections.getDefault("email");
  res.json({ enabled: connection !== null });
};
