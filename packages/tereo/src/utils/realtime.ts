import { watchPublishes } from "../websocket/emitters/publishTracker.js";
import * as emitters from "../websocket/emitters/index.js";
import { PermanentDispatchError } from "./outbox.js";
import { onAfterCommit } from "./transaction.js";
import type { Prisma } from "./db/prisma.js";
import { logger } from "./logger.js";
import db from "./db/index.js";

// Websocket messages about a change, written as a `socket` row in
// `core.outbox` in the change's own transaction, so they exist exactly when
// it commits. Once it has, the pod that made the change sends them at once
// (through socket.io's Redis adapter, so every node's sockets hear them) and
// deletes the row; a row still there (the send failed, or the pod died
// first) is sent by the worker's socket reaper. Messages are hints to refetch and disconnects of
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

const sending = new Set<Promise<void>>();

const payloadOf = (steps: SocketCause[]): Prisma.InputJsonValue =>
  ({ steps }) satisfies SocketMessages as unknown as Prisma.InputJsonValue;

/** Sends a committed row's messages, and deletes it if they all went out. */
const deliver = async (id: string, steps: SocketCause[]): Promise<void> => {
  try {
    await sendSteps(steps);
  } catch (err) {
    logger.warn(
      { err, kinds: steps.map((s) => s.kind), outboxId: id },
      "Websocket messages not sent; the outbox will retry them"
    );
    return;
  }
  // Unless a reaper has claimed it meanwhile, which then sends it once more.
  await db.outbox.deleteUnclaimed(id);
};

const track = (send: Promise<void>): void => {
  const tracked = send
    .catch((err: unknown) => {
      logger.warn({ err }, "Websocket messages not sent at once");
    })
    .finally(() => sending.delete(tracked));
  sending.add(tracked);
};

/**
 * Waits for every send in flight: for a process about to exit (the CLI, a
 * draining server) before it closes the database.
 */
export const flushRealtime = async (): Promise<void> => {
  await Promise.all(sending);
};

/** The `socket` row each transaction writes its messages to. */
const rows = new WeakMap<
  Prisma.TransactionClient,
  { steps: SocketCause[]; id: Promise<string> }
>();

/**
 * Records a websocket message about a change in the change's transaction:
 * the transaction's messages share one `socket` row, in the order they were
 * recorded ("your session ended", then the socket closes). Once it commits,
 * this pod sends them at once and deletes the row; the worker's socket
 * reaper sends any row still there. A rollback takes the row with it.
 */
const publishTx = async (
  tx: Prisma.TransactionClient,
  cause: SocketCause
): Promise<void> => {
  const open = rows.get(tx);
  if (open) {
    open.steps.push(cause);
    await db.outbox.setPayload(await open.id, payloadOf(open.steps), tx);
    return;
  }
  const steps = [cause];
  const id = db.outbox
    .insert({ destination: SOCKET_DESTINATION, payload: payloadOf(steps) }, tx)
    .then((row) => row.id);
  rows.set(tx, { steps, id });
  onAfterCommit(tx, () => track(id.then((rowId) => deliver(rowId, steps))));
  await id;
};

const publisher =
  <K extends EmitterName>(kind: K) =>
  (
    tx: Prisma.TransactionClient,
    ...args: Parameters<Emitters[K]>
  ): Promise<void> =>
    publishTx(tx, { kind, args } as SocketCause);

export const notifyUserRolesChangedTx = publisher("notifyUserRolesChanged");
export const notifyUsersRolesChangedTx = publisher("notifyUsersRolesChanged");
export const notifyRolePermissionsChangedTx = publisher(
  "notifyRolePermissionsChanged"
);
export const notifyRoleStatusChangedTx = publisher("notifyRoleStatusChanged");
export const notifyRoleDeletedTx = publisher("notifyRoleDeleted");
export const notifyBucketAccessChangedTx = publisher(
  "notifyBucketAccessChanged"
);
export const notifySessionsRevokedTx = publisher("notifySessionsRevoked");
export const disconnectTokenSocketsTx = publisher("disconnectTokenSockets");
export const disconnectUserSocketsTx = publisher("disconnectUserSockets");
export const disconnectOrganizationSocketsTx = publisher(
  "disconnectOrganizationSockets"
);
export const notifyOrgMembershipChangedTx = publisher(
  "notifyOrgMembershipChanged"
);
export const notifyOrgRolesChangedTx = publisher("notifyOrgRolesChanged");
export const notifyOrgDeactivatedTx = publisher("notifyOrgDeactivated");

/**
 * During a rolling upgrade, workers of the release before this one claim
 * `socket` rows they have no dispatcher for and dead-letter them. A worker
 * starting re-queues those from the last hour (older ones' messages are
 * stale). Only that dead-letter reason is touched, so it is safe to run on
 * every start. Returns the ids re-queued.
 */
export const redriveUndispatchedSocketRows = (): Promise<string[]> =>
  db.outbox.redriveUndispatched(SOCKET_DESTINATION);
