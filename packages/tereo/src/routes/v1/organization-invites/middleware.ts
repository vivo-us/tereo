import { createRequireAuth } from "../../../middleware/auth.js";
import type { NextFunction, Request, Response } from "express";
import {
  organizationInviteAcceptIp,
  organizationInviteDeclineIp,
  organizationInviteInspectIp,
} from "../../../middleware/rateLimit.js";

const requireAuth = createRequireAuth({ area: "account" });

/**
 * Signs the caller in when they send a bearer token (a bad one is a 401, as
 * everywhere) and lets a request with none through: the invitation's token is
 * a credential of its own for someone with no account.
 */
export const optionalAuth = (
  req: Request,
  res: Response,
  next: NextFunction
) => (req.headers.authorization ? requireAuth(req, res, next) : next());

const spend =
  (limiter: { check: (req: Request) => Promise<void> }) =>
  async (req: Request, _res: Response, next: NextFunction) => {
    await limiter.check(req);
    next();
  };

export const limitInspect = spend(organizationInviteInspectIp);
export const limitAccept = spend(organizationInviteAcceptIp);
export const limitDecline = spend(organizationInviteDeclineIp);
