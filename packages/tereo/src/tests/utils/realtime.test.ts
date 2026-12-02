// @module-tag int
// @module-tag platform
import { connect, received, within } from "../support/socket.js";
import { generateAccessToken } from "../../utils/tokens.js";
import { LOGIN_CLIENT } from "../../definitions/index.js";
import { createTestUser } from "../support/auth/users.js";
import { publishTx } from "../../utils/realtime.js";
import { prisma } from "../../utils/db/prisma.js";
import { describe, expect, it } from "vitest";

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

describe("websocket messages through the outbox", () => {
  it("reach the socket once the change commits", async () => {
    const { user, socket } = await userSocket();
    try {
      await prisma.$transaction((tx) =>
        publishTx(tx, { kind: "notifyUserRolesChanged", args: [user.id] })
      );
      await received(socket, "auth:permissions:changed");
      expect(
        socket.events.find((e) => e.name === "auth:permissions:changed")
          ?.payload
      ).toMatchObject({ reason: "user_roles_changed" });
    } finally {
      socket.close();
    }
  });

  it("send nothing for a change that rolls back", async () => {
    const { user, socket } = await userSocket();
    try {
      await prisma
        .$transaction(async (tx) => {
          await publishTx(tx, {
            kind: "notifyUserRolesChanged",
            args: [user.id],
          });
          throw new Error("rollback");
        })
        .catch(() => undefined);
      await expect(
        received(socket, "auth:permissions:changed", 2500)
      ).rejects.toThrow();
    } finally {
      socket.close();
    }
  });

  it("disconnect a revoked session's sockets", async () => {
    const { user, socket } = await userSocket();
    await prisma.$transaction((tx) =>
      publishTx(tx, { kind: "disconnectUserSockets", args: [user.id] })
    );
    await within(socket.closed, 5000, "socket closed");
  });
});
