import { startFakeCore, type FakeCore } from "../testing/index.js";
import { afterEach, describe, expect, it } from "vitest";
import { createCoreClient } from "../index.js";
import type { Request } from "express";

const SOCKETS = new Set(["TCPServerWrap", "TCPSocketWrap"]);
const openSockets = () =>
  process.getActiveResourcesInfo().filter((r) => SOCKETS.has(r)).length;

let fake: FakeCore | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

describe("startFakeCore", () => {
  it("lets a core client start, call and stop against it", async () => {
    fake = await startFakeCore();
    const core = createCoreClient({ service: "svc", ...fake.options });
    await core.start();
    const { id } = await core.notifications.send({
      channel: "email",
      recipients: [{ address: "a@example.com" }],
      content: { subject: "s", text: "t" },
    });
    expect(id).toEqual(expect.any(String));
    expect(fake.requests).toContainEqual(
      expect.objectContaining({ method: "POST", path: "/v1/notifications" })
    );
    await core.stop();
  });

  it("introspects any bearer with the configured permissions", async () => {
    fake = await startFakeCore({ permissions: ["svc.items.read"] });
    const core = createCoreClient({ service: "svc", ...fake.options });
    await core.start();
    const req = {
      headers: { authorization: "Bearer x" },
      originalUrl: "/items",
      method: "GET",
    } as unknown as Request;
    let error: unknown;
    await core.auth.requireAuth(req, {} as never, (err?: unknown) => {
      error = err;
    });
    expect(error).toBeUndefined();
    expect(req.auth?.permissions).toEqual(["svc.items.read"]);
    await core.stop();
  });

  it("answers 501 naming an unknown route", async () => {
    fake = await startFakeCore();
    const res = await fetch(`${fake.url}/v1/nope`);
    expect(res.status).toBe(501);
    expect(await res.json()).toMatchObject({
      error: "not_implemented",
      error_description: "GET /v1/nope",
    });
  });

  it("records outbox statements in a transaction", async () => {
    fake = await startFakeCore();
    const db = fake.db;
    const core = createCoreClient({
      service: "svc",
      ...fake.options,
      outbox: { db, dispatch: false },
    });
    await core.start();
    await db.$transaction((tx) =>
      core.outbox.audit(tx, {
        userId: "0193a000-0000-7000-8000-000000000001",
        action: "CREATE",
        entityType: "Item",
        entityId: "1",
      })
    );
    expect(db.statements).toHaveLength(1);
    expect(db.statements[0].sql.trimStart()).toMatch(/^INSERT/i);
    await core.stop();
  });

  it("leaves no open handles", async () => {
    const before = openSockets();
    fake = await startFakeCore();
    const core = createCoreClient({ service: "svc", ...fake.options });
    await core.start();
    await core.stop();
    await fake.close();
    fake = undefined;
    // The client's sockets see the server's close on the next turns.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(openSockets()).toBeLessThanOrEqual(before);
  });
});
