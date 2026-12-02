// @module-tag unit
// @module-tag platform
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { assertIfMatch, ifMatch } from "../../middleware/etag.js";
import { type Prisma, prisma } from "../../utils/db/prisma.js";
import { ForbiddenError } from "../../utils/errors.js";
import { etagOf } from "../../utils/etag.js";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";

// The unit env's DATABASE_URL points at a closed port: a query that reached
// the pool would fail, so an update that passes read only on its transaction.
const tx = {
  $queryRawUnsafe: vi.fn(async () => [{ version: 1 }]),
} as unknown as Prisma.TransactionClient;

const read = async (_req: Request, res: Response) => {
  const rows = await prisma.$queryRawUnsafe<{ version: number }[]>(
    "SELECT version FROM resource"
  );
  res.json({ version: rows[0].version });
};

let server: Server;
let url: string;

beforeAll(() => {
  const app = express();
  app.patch("/resource", ifMatch(read), async (req, res) => {
    // A controller's own permission check, before its transaction.
    if (req.header("X-Allowed") !== "yes") throw new ForbiddenError();
    await assertIfMatch(req, tx, async () => undefined);
    res.status(204).send();
  });
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status((err as { statusCode?: number }).statusCode ?? 500).json({
      error: err.message,
    });
  });
  server = app.listen(0);
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/resource`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const patch = (headers: Record<string, string>) =>
  fetch(url, { method: "PATCH", headers });

describe("assertIfMatch", () => {
  it("reads the resource on the update's transaction, taking no second connection", async () => {
    const res = await patch({
      "X-Allowed": "yes",
      "If-Match": etagOf({ version: 1 }),
    });
    expect(res.status).toBe(204);
    expect(tx.$queryRawUnsafe).toHaveBeenCalled();
  });

  it("refuses a stale ETag with 412", async () => {
    const res = await patch({ "X-Allowed": "yes", "If-Match": '"stale"' });
    expect(res.status).toBe(412);
  });

  it("answers 403 before 428 to a caller who may not update", async () => {
    expect((await patch({})).status).toBe(403);
  });

  it("answers 428 to an allowed caller without If-Match, or with *", async () => {
    expect((await patch({ "X-Allowed": "yes" })).status).toBe(428);
    expect((await patch({ "X-Allowed": "yes", "If-Match": "*" })).status).toBe(
      428
    );
  });
});
