// @module-tag int
// @module-tag platform
import { inTransaction, withTransaction } from "../../utils/transaction.js";
import { afterEach, describe, expect, it } from "vitest";
import type { Prisma } from "../../utils/db/prisma.js";
import { randomUUID } from "node:crypto";
import db from "../../utils/db/index.js";
import {
  prisma,
  withDbClient,
  withStatementTimeout,
} from "../../utils/db/prisma.js";

// Rows the reaper never claims (due in a year) under a destination nothing
// dispatches, so a committed one stays until the test deletes it.
const DESTINATION = "test-transaction";
const insertRow = (tx: Prisma.TransactionClient) =>
  tx.outbox.create({
    data: {
      destination: DESTINATION,
      payload: {},
      nextAttemptAt: new Date(Date.now() + 365 * 24 * 3600_000),
    },
    select: { id: true },
  });
const exists = async (id: string) =>
  (await prisma.outbox.count({ where: { id } })) === 1;

afterEach(async () => {
  await prisma.outbox.deleteMany({ where: { destination: DESTINATION } });
});

describe("withTransaction", () => {
  it("commits what its callback wrote when it resolves", async () => {
    const row = await withTransaction((tx) => insertRow(tx));
    expect(await exists(row.id)).toBe(true);
  });

  it("rolls back and rethrows the callback's error unchanged", async () => {
    const failure = new Error("boom");
    let id = "";
    await expect(
      withTransaction(async (tx) => {
        id = (await insertRow(tx)).id;
        throw failure;
      })
    ).rejects.toBe(failure);
    expect(id).not.toBe("");
    expect(await exists(id)).toBe(false);
  });

  it("is the only place inTransaction is true", async () => {
    expect(inTransaction()).toBe(false);
    const inside = await withTransaction(async () => inTransaction());
    expect(inside).toBe(true);
    expect(inTransaction()).toBe(false);
  });

  it("refuses to open a transaction inside another", async () => {
    let id = "";
    await expect(
      withTransaction(async (tx) => {
        id = (await insertRow(tx)).id;
        await withTransaction(async () => undefined);
      })
    ).rejects.toThrow("withTransaction called inside a transaction");
    expect(await exists(id)).toBe(false);
  });

  it("lets work started inside a transaction open one after it has ended", async () => {
    let later!: Promise<{ id: string }>;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await withTransaction(async () => {
      later = gate.then(() => withTransaction((tx) => insertRow(tx)));
    });
    expect(inTransaction()).toBe(false);
    release();
    const row = await later;
    expect(await exists(row.id)).toBe(true);
  });

  it("ends the marker when the transaction rolls back", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let later!: Promise<boolean>;
    await expect(
      withTransaction(async () => {
        later = gate.then(() => inTransaction());
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    release();
    expect(await later).toBe(false);
  });

  it.each([
    [
      "withStatementTimeout",
      () => withStatementTimeout(1000, async () => undefined),
    ],
    [
      "a db helper that opens its own transaction",
      () => db.upstreamAuth.consumeSession("not-a-state", randomUUID()),
    ],
  ])("refuses %s inside a transaction", async (_name, open) => {
    await expect(withTransaction(() => open())).rejects.toThrow(
      "withTransaction called inside a transaction"
    );
  });

  it("marks the transactions db helpers open", async () => {
    expect(await withStatementTimeout(1000, async () => inTransaction())).toBe(
      true
    );
  });

  it("joins the transaction a read runs on through withDbClient", async () => {
    const row = await withTransaction((tx) =>
      withDbClient(tx, () => withTransaction((inner) => insertRow(inner)))
    );
    expect(await exists(row.id)).toBe(true);
  });

  it("passes its timeout to Prisma", async () => {
    await expect(
      withTransaction(
        async (tx) => {
          await new Promise((resolve) => setTimeout(resolve, 300));
          await insertRow(tx);
        },
        { timeout: 50 }
      )
    ).rejects.toThrow(/Transaction|expired|timeout/i);
  });
});
