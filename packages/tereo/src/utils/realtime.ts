import * as emitters from "../websocket/emitters/index.js";
import type { Prisma } from "./db/prisma.js";
import { prisma } from "./db/prisma.js";
import { logger } from "./logger.js";

// Websocket messages leave through `core.outbox`: a mutation writes a `socket`
// row and the worker's reaper sends it after commit (`dispatchSocketCause`).
// An API pod never emits, and a change that rolls back sends nothing. A row
// records what changed; who hears of it is worked out when it is sent.

type Emitters = typeof emitters;
type EmitterName = keyof Emitters;

/** What changed: the emitter to run at dispatch, and its arguments. */
export type SocketCause = {
  [K in EmitterName]: { kind: K; args: Parameters<Emitters[K]> };
}[EmitterName];

/**
 * A row's payload. Its steps run in order: the reaper sends rows in parallel,
 * so messages whose order matters ("your session ended", then the socket
 * closes) share a row.
 */
interface SocketMessages {
  steps: SocketCause[];
}

const row = (steps: SocketCause[]) => ({
  destination: "socket",
  payload: {
    steps,
  } satisfies SocketMessages as unknown as Prisma.InputJsonValue,
});

/** Queues websocket messages in the caller's transaction, sent in order. */
export const publishTx = async (
  tx: Prisma.TransactionClient,
  ...steps: SocketCause[]
): Promise<void> => {
  await tx.outbox.create({ data: row(steps) });
};

let pending: SocketCause[] = [];
const writing = new Set<Promise<void>>();

const flush = (): void => {
  if (pending.length === 0) return;
  const steps = pending;
  pending = [];
  const write = prisma.outbox
    .create({ data: row(steps) })
    .then(() => undefined)
    .catch((err: unknown) => {
      logger.warn(
        { err, kinds: steps.map((s) => s.kind) },
        "Websocket messages not queued"
      );
    })
    .finally(() => writing.delete(write));
  writing.add(write);
};

/**
 * Writes the messages queued so far and waits for every write in flight:
 * for a process about to exit (the CLI) before it closes the database.
 */
export const flushRealtime = async (): Promise<void> => {
  flush();
  await Promise.all(writing);
};

/**
 * Queues a websocket message once the change it reports has committed. The
 * messages queued in one turn of the event loop go out as one row, in the
 * order they were queued. Messages are hints to refetch, so one lost to a
 * failed write is logged, not thrown at the request that made the change.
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

const runStep = async ({ kind, args }: SocketCause): Promise<void> => {
  if (!Object.hasOwn(emitters, kind)) {
    throw new Error(`Unknown websocket message "${String(kind)}"`);
  }
  // JSON has no undefined: a missing optional argument comes back as null.
  const values = (args as unknown[]).map((a) => (a === null ? undefined : a));
  await (emitters[kind] as (...a: unknown[]) => unknown)(...values);
};

/** The reaper's `socket` dispatcher: sends a row's messages in order. */
export const dispatchSocketCause = async (payload: unknown): Promise<void> => {
  for (const step of (payload as SocketMessages).steps) await runStep(step);
};
