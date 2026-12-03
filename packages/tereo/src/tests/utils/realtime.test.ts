// @module-tag int
// @module-tag platform
import { connect, received, within } from "../support/socket.js";
import { PermanentDispatchError } from "../../utils/outbox.js";
import { withTransaction } from "../../utils/transaction.js";
import { generateAccessToken } from "../../utils/tokens.js";
import { LOGIN_CLIENT } from "../../definitions/index.js";
import { createTestUser } from "../support/auth/users.js";
import { prisma } from "../../utils/db/prisma.js";
import { describe, expect, it } from "vitest";
import {
  closeRedisEmitter,
  getRedisEmitter,
  redisEmitterClient,
} from "../../websocket/emitters/redisEmitter.js";
import {
  disconnectUserSocketsTx,
  dispatchSocketCause,
  notifyUserRolesChangedTx,
  redriveUndispatchedSocketRows,
} from "../../utils/realtime.js";

/** A socket of a new user, connected with a token for core's login client. */
const userSocket = async () => {
  const user = await createTestUser();
  const loginClient = await prisma.oAuthClient.findFirstOrThrow({
    where: { clientId: LOGIN_CLIENT.clientId },
  });
  const { token, jti, expiresAt } = generateAccessToken({
    subject: user.id,
    clientId: loginClient.clientId,
    scopes: [],
    expiresIn: 600,
  });
  await prisma.accessToken.create({
    data: {
      jti,
      clientId: loginClient.id,
      userId: user.id,
      scopes: [],
      expiresAt,
    },
  });
  const socket = connect(token);
  expect(await within(socket.connected, 5000, "connected")).toBeNull();
  return { user, socket };
};

const socketRowsNaming = (userId: string) =>
  prisma.$queryRaw<{ id: string }[]>`
    SELECT id::text FROM "core"."outbox"
    WHERE destination = 'socket' AND payload::text LIKE ${`%${userId}%`}`;

const rolesChanged = (userId: string) => ({
  steps: [{ kind: "notifyUserRolesChanged", args: [userId] }],
});

describe("websocket messages", () => {
  it("are written in the change's transaction, and none go out when it rolls back", async () => {
    const { user, socket } = await userSocket();
    const failure = new Error("rolled back");
    let written: { id: string }[] = [];
    try {
      await expect(
        withTransaction(async (tx) => {
          await notifyUserRolesChangedTx(tx, user.id);
          written = await tx.$queryRaw<{ id: string }[]>`
            SELECT id::text FROM "core"."outbox"
            WHERE destination = 'socket' AND payload::text LIKE ${`%${user.id}%`}`;
          throw failure;
        })
      ).rejects.toBe(failure);
      expect(written).toHaveLength(1);
      expect(await socketRowsNaming(user.id)).toEqual([]);
      // Several of the worker's polls.
      await new Promise((r) => setTimeout(r, 1500));
      expect(socket.events.map((e) => e.name)).not.toContain(
        "auth:permissions:changed"
      );
    } finally {
      socket.close();
    }
  });

  it("commit with the change, one row per transaction in the order recorded", async () => {
    const { user, socket } = await userSocket();
    const other = crypto.randomUUID();
    try {
      // Read in the transaction, before the worker can claim and delete it.
      const rows = await withTransaction(async (tx) => {
        await notifyUserRolesChangedTx(tx, user.id);
        await disconnectUserSocketsTx(tx, other);
        return tx.$queryRaw<{ payload: unknown }[]>`
          SELECT payload FROM "core"."outbox"
          WHERE destination = 'socket' AND payload::text LIKE ${`%${user.id}%`}`;
      });
      expect(rows).toHaveLength(1);
      expect(rows[0].payload).toEqual({
        steps: [
          { kind: "notifyUserRolesChanged", args: [user.id] },
          { kind: "disconnectUserSockets", args: [other] },
        ],
      });
      await received(socket, "auth:permissions:changed", 2000);
    } finally {
      socket.close();
    }
  });

  it("are sent by the worker once committed, which then deletes the row", async () => {
    const { user, socket } = await userSocket();
    try {
      await withTransaction((tx) => notifyUserRolesChangedTx(tx, user.id));
      await received(socket, "auth:permissions:changed", 2000);
      const deadline = Date.now() + 2000;
      while ((await socketRowsNaming(user.id)).length > 0) {
        expect(Date.now()).toBeLessThan(deadline);
        await new Promise((r) => setTimeout(r, 50));
      }
    } finally {
      socket.close();
    }
  });

  it("are sent from a row the worker finds", async () => {
    const { user, socket } = await userSocket();
    try {
      await prisma.outbox.create({
        data: { destination: "socket", payload: rolesChanged(user.id) },
      });
      await received(socket, "auth:permissions:changed");
    } finally {
      socket.close();
    }
  });

  it("disconnect a user's sockets", async () => {
    const { user, socket } = await userSocket();
    await withTransaction((tx) => disconnectUserSocketsTx(tx, user.id));
    await within(socket.closed, 5000, "socket closed");
  });

  it("send a row's other messages when one fails, and give up on an unknown one", async () => {
    const { user, socket } = await userSocket();
    try {
      const outcome = dispatchSocketCause({
        steps: [
          { kind: "noSuchMessage", args: [] },
          ...rolesChanged(user.id).steps,
        ],
      });
      await expect(outcome).rejects.toBeInstanceOf(PermanentDispatchError);
      await received(socket, "auth:permissions:changed");
    } finally {
      socket.close();
    }
  });

  it("fail the dispatch, for a retry, when Redis refuses the broadcast", async () => {
    // This process has no socket.io server: it broadcasts through the emitter.
    getRedisEmitter();
    redisEmitterClient()!.disconnect();
    try {
      await expect(
        dispatchSocketCause(rolesChanged(crypto.randomUUID()))
      ).rejects.toThrow();
    } finally {
      await closeRedisEmitter();
    }
  });
});

describe("redriveUndispatchedSocketRows", () => {
  it("re-queues only socket rows an older release dead-lettered for want of a dispatcher, in the last hour", async () => {
    const noDispatcher = 'No dispatcher registered for destination "socket"';
    const deadLettered = (
      destination: string,
      lastError: string,
      minutesAgo: number
    ) =>
      prisma.outbox.create({
        data: {
          destination,
          payload: { steps: [] },
          attempts: 1,
          lastError,
          deadLetteredAt: new Date(Date.now() - minutesAgo * 60_000),
        },
        select: { id: true },
      });
    const recent = await deadLettered("socket", noDispatcher, 10);
    const otherReason = await deadLettered("socket", "boom", 10);
    const old = await deadLettered("socket", noDispatcher, 120);
    const webhook = await deadLettered(
      "webhook",
      'No dispatcher registered for destination "webhook"',
      10
    );

    const ids = await redriveUndispatchedSocketRows();

    expect(ids).toContain(recent.id);
    for (const row of [otherReason, old, webhook]) {
      expect(ids).not.toContain(row.id);
    }
    // Running it again changes nothing: the row is no longer dead-lettered.
    expect(await redriveUndispatchedSocketRows()).not.toContain(recent.id);
    await prisma.outbox.deleteMany({
      where: { id: { in: [otherReason.id, old.id, webhook.id] } },
    });
  });
});
