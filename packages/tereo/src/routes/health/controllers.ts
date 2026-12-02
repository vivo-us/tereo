import type { Request, Response } from "express";
import env from "../../env.js";
import {
  liveness,
  probeDependenciesCached,
  readiness,
} from "../../utils/health.js";

// Public, so it names no version; an admin finds core's on its service row.
export const getHealth = async (_req: Request, res: Response) => {
  const { dbOk, redisOk } = await probeDependenciesCached();
  const healthy = dbOk && redisOk;
  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    service: env.SERVICE_NAME,
    timestamp: new Date().toISOString(),
    ...(dbOk ? {} : { db: "fail" }),
    ...(redisOk ? {} : { redis: "fail" }),
  });
};

// The liveness probe: answers while the process can, whatever its dependencies.
export const getLive = (_req: Request, res: Response) => {
  res.json(liveness());
};

export const getReady = (_req: Request, res: Response) => {
  const report = readiness();
  res.status(report.status === "ok" ? 200 : 503).json(report);
};
