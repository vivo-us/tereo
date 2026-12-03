import { healthCheck } from "./prisma.js";

/** Throws unless Postgres answers a query on the probe's own connection. */
export const ping = (): Promise<void> => healthCheck();
