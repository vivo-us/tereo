import { watchPublishes } from "../websocket/emitters/publishTracker.js";
import * as emitters from "../websocket/emitters/index.js";
import { PermanentDispatchError } from "./outbox.js";
import type { Prisma } from "./db/prisma.js";
import { prisma } from "./db/prisma.js";
import { logger } from "./logger.js";

// Websocket messages after a change commits. The pod that made the change
// sends them at once (through socket.io's Redis adapter, so every node's
// sockets hear them), and a `socket` row in `core.outbox` is the durable
// retry: it is deleted once every message went out, else the worker's socket
// reaper sends it again. Messages are hints to refetch and disconnects of
// sockets whose token is already dead, so one sent twice is harmless. Who
// hears of a change is worked out when it is sent.

type Emitters = typeof emitters;
type EmitterName = keyof Emitters;

/** What changed: the emitter to run, and its arguments. */
export type SocketCause = {
  [K in EmitterName]: { kind: K; args: Parameters<Emitters[K]> };
}[EmitterName];

/**
 * A row's payload: the messages of one turn of the event loop, in the order
 * they were queued ("your session ended", then the socket closes).
 */
interface SocketMessages {
  steps: SocketCause[];
}

/** The outbox destination of websocket messages, with its own reaper lane. */
export const SOCKET_DESTINATION = "socket";

class UnknownMessageError extends Error {}

const runStep = async ({ kind, args }: SocketCause): Promise<void> => {
  if (!Object.hasOwn(emitters, kind)) {
    throw new UnknownMessageError(
      `Unknown websocket message "${String(kind)}"`
    );
  }
  const published = watchPublishes();
  try {
    // JSON has no undefined: a missing optional argument comes back as null.
    const values = (args as unknown[]).map((a) => (a === null ? undefined : a));
    await (emitters[kind] as (...a: unknown[]) => unknown)(...values);
  } finally {
    await published();
  }
};

/**
 * Sends every step, in order. A failing step does not stop the others (they
 * may be other requests' messages); the first failure is thrown afterwards.
 */
const sendSteps = async (steps: SocketCause[]): Promise<void> => {
  const failures: unknown[] = [];
  for (const step of steps) {
    try {
      await runStep(step);
    } catch (err) {
      failures.push(err);
    }
  }
  if (failures.length === 0) return;
  if (failures.every((f) => f instanceof UnknownMessageError)) {
    throw new PermanentDispatchError((failures[0] as Error).message);
  }
  throw failures.find((f) => !(f instanceof UnknownMessageError));
};

/** The socket reaper's dispatcher: sends a row's messages again. */
export const dispatchSocketCause = async (payload: unknown): Promise<void> => {
  const steps = (payload as Partial<SocketMessages> | null)?.steps;
  if (!Array.isArray(steps)) {
    throw new PermanentDispatchError("Malformed websocket outbox payload");
  }
  await sendSteps(steps);
};

let pending: SocketCause[] = [];
const sending = new Set<Promise<void>>();

/** Writes the row, sends its messages, and deletes it if they all went out. */
const deliver = async (steps: SocketCause[]): Promise<void> => {
  const row = await prisma.outbox.create({
    data: {
      destination: SOCKET_DESTINATION,
      payload: {
        steps,
      } satisfies SocketMessages as unknown as Prisma.InputJsonValue,
    },
    select: { id: true },
  });
  try {
    await sendSteps(steps);
  } catch (err) {
    logger.warn(
      { err, kinds: steps.map((s) => s.kind), outboxId: row.id },
      "Websocket messages not sent; the outbox will retry them"
    );
    return;
  }
  // Unless a reaper has claimed it meanwhile, which then sends it once more.
  await prisma.outbox.deleteMany({ where: { id: row.id, claimedAt: null } });
};

const flush = (): void => {
  if (pending.length === 0) return;
  const steps = pending;
  pending = [];
  const send = deliver(steps)
    .catch((err: unknown) => {
      logger.warn(
        { err, kinds: steps.map((s) => s.kind) },
        "Websocket messages not queued"
      );
    })
    .finally(() => sending.delete(send));
  sending.add(send);
};

/**
 * Sends the messages queued so far and waits for every send in flight: for
 * a process about to exit (the CLI, a draining server) before it closes the
 * database.
 */
export const flushRealtime = async (): Promise<void> => {
  flush();
  await Promise.all(sending);
};

/**
 * Queues a websocket message about a change that has committed. The messages
 * queued in one turn of the event loop go out together, in order. A failure
 * is logged and left to the outbox, never thrown at the request.
 */
const publish = (cause: SocketCause): void => {
  if (pending.length === 0) setImmediate(flush);
  pending.push(cause);
};

const publisher =
  <K extends EmitterName>(kind: K) =>
  (...args: Parameters<Emitters[K]>): void =>
    publish({ kind, args } as SocketCause);

export const notifyUserRolesChanged = publisher("notifyUserRolesChanged");
export const notifyUsersRolesChanged = publisher("notifyUsersRolesChanged");
export const notifyRolePermissionsChanged = publisher(
  "notifyRolePermissionsChanged"
);
export const notifyRoleStatusChanged = publisher("notifyRoleStatusChanged");
export const notifyRoleDeleted = publisher("notifyRoleDeleted");
export const notifyBucketAccessChanged = publisher("notifyBucketAccessChanged");
export const notifySessionsRevoked = publisher("notifySessionsRevoked");
export const disconnectTokenSockets = publisher("disconnectTokenSockets");
export const disconnectUserSockets = publisher("disconnectUserSockets");
export const disconnectOrganizationSockets = publisher(
  "disconnectOrganizationSockets"
);
export const notifyOrgMembershipChanged = publisher(
  "notifyOrgMembershipChanged"
);
export const notifyOrgRolesChanged = publisher("notifyOrgRolesChanged");
export const notifyOrgDeactivated = publisher("notifyOrgDeactivated");

/**
 * During a rolling upgrade, workers of the release before this one claim
 * `socket` rows they have no dispatcher for and dead-letter them. A worker
 * starting re-queues those from the last hour (older ones' messages are
 * stale). Only that dead-letter reason is touched, so it is safe to run on
 * every start. Returns the ids re-queued.
 */
export const redriveUndispatchedSocketRows = async (): Promise<string[]> => {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    UPDATE "core"."outbox"
    SET dead_lettered_at = NULL, last_error = NULL, attempts = 0,
        next_attempt_at = NOW(), claimed_at = NULL, claimed_by = NULL
    WHERE destination = ${SOCKET_DESTINATION}
      AND dead_lettered_at >= NOW() - INTERVAL '1 hour'
      AND last_error LIKE 'No dispatcher registered%'
    RETURNING id::text;
  `;
  return rows.map((r) => r.id);
};
