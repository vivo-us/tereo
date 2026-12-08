import type { NotificationChannel } from "../../../prisma/generated/client/index.js";
import { findPage, type PageArgs } from "./page.js";
import { NotFoundError } from "../errors.js";
import type { Prisma } from "./prisma.js";
import { prisma } from "./prisma.js";

type Tx = Prisma.TransactionClient;

/** A page of the connections. */
export const listPage = (
  args: PageArgs<Prisma.NotificationConnectionWhereInput>
) =>
  findPage(args, {
    findMany: (q) => prisma.notificationConnection.findMany(q),
    count: (q) => prisma.notificationConnection.count(q),
  });

/**
 * Each connection's newest delivery attempt from the last day, when it
 * failed or is waiting to retry: what broke a connection's sends, without
 * opening a notification.
 */
export const latestDeliveryErrors = async (
  ids: string[]
): Promise<Map<string, { message: string; at: Date }>> => {
  if (ids.length === 0) return new Map();
  // notification_created_at bounds the scan to the last two day partitions.
  const rows = await prisma.$queryRaw<
    {
      connection_id: string;
      status: string;
      last_error: string | null;
      updated_at: Date;
    }[]
  >`
    SELECT DISTINCT ON ("connection_id")
      "connection_id", "status", "last_error", "updated_at"
    FROM "notifications"."deliveries"
    WHERE "connection_id" = ANY(${ids}::uuid[])
      AND "notification_created_at" > NOW() - INTERVAL '1 day'
      AND "attempts" > 0
    ORDER BY "connection_id", "updated_at" DESC, "id" DESC`;
  return new Map(
    rows
      .filter((r) => r.status !== "sent" && r.last_error)
      .map((r) => [
        r.connection_id,
        { message: r.last_error!, at: r.updated_at },
      ])
  );
};

export const get = async (id: string, tx: Tx = prisma) => {
  const connection = await tx.notificationConnection.findUnique({
    where: { id },
  });
  if (!connection) throw new NotFoundError("Notification connection not found");
  return connection;
};

/** `get`, holding the row's lock until the transaction ends. */
export const getForUpdate = async (id: string, tx: Tx) => {
  await tx.$queryRaw`
    SELECT 1 FROM "notifications"."connections"
    WHERE "id" = ${id}::uuid FOR UPDATE`;
  return await get(id, tx);
};

export const getBySlug = (
  channel: NotificationChannel,
  slug: string,
  tx: Tx = prisma
) =>
  tx.notificationConnection.findUnique({
    where: { channel_slug: { channel, slug } },
  });

export const getDefault = (channel: NotificationChannel, tx: Tx = prisma) =>
  tx.notificationConnection.findFirst({ where: { channel, isDefault: true } });

/** The channel's default connection when it can send; a disabled one cannot. */
export const getUsableDefault = (
  channel: NotificationChannel,
  tx: Tx = prisma
) =>
  tx.notificationConnection.findFirst({
    where: { channel, isDefault: true, isEnabled: true },
  });

export const create = (
  data: Prisma.NotificationConnectionUncheckedCreateInput,
  tx: Tx = prisma
) => tx.notificationConnection.create({ data });

export const update = (
  id: string,
  data: Prisma.NotificationConnectionUncheckedUpdateInput,
  tx: Tx = prisma
) => tx.notificationConnection.update({ where: { id }, data });

/**
 * Make the connection its channel's only default. The old default is cleared
 * first because the unique index on default connections is not deferred.
 * Returns the connections whose flag changed, the new default last.
 */
export const setDefault = async (id: string, tx: Tx) => {
  const connection = await get(id, tx);
  if (connection.isDefault) return [];
  const previous = await getDefault(connection.channel, tx);
  const changed = [];
  if (previous) {
    changed.push(await update(previous.id, { isDefault: false }, tx));
  }
  changed.push(await update(id, { isDefault: true }, tx));
  return changed;
};

export const remove = (id: string, tx: Tx = prisma) =>
  tx.notificationConnection.delete({ where: { id } });

/** Whether any notification or delivery was sent, or is queued, through it. */
export const isReferenced = async (id: string, tx: Tx = prisma) => {
  const [notification, delivery] = await Promise.all([
    tx.notification.findFirst({
      where: { connectionId: id },
      select: { id: true },
    }),
    tx.notificationDelivery.findFirst({
      where: { connectionId: id },
      select: { id: true },
    }),
  ]);
  return notification !== null || delivery !== null;
};

/** Serialises changes to a channel's default across transactions. */
export const lockChannel = (channel: string, tx: Tx) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`notification-connections:${channel}`}))`;

/** How many of the channel's connections there are besides `id`. */
export const countOthersInChannel = (
  channel: NotificationChannel,
  id: string,
  tx: Tx
) =>
  tx.notificationConnection.count({
    where: { channel, id: { not: id } },
  });

/**
 * Writes secrets resealed under the current KEK, only while the row still
 * holds `previous`: a concurrent edit wins. A reseal is not an edit, so
 * updatedAt stays.
 */
export const resealSecrets = async (
  id: string,
  resealed: string,
  previous: string
): Promise<void> => {
  await prisma.$executeRaw`
      UPDATE "notifications"."connections"
      SET "secrets" = ${resealed}
      WHERE "id" = ${id}::uuid AND "secrets" = ${previous}`;
};

/** The connection, or null when there is none with this id. */
export const findById = (id: string, tx: Tx = prisma) =>
  tx.notificationConnection.findUnique({ where: { id } });

/** The connection's slug, or null when there is none with this id. */
export const findSlug = (id: string, tx: Tx = prisma) =>
  tx.notificationConnection.findUnique({
    where: { id },
    select: { slug: true },
  });

/** Every connection that holds secrets. */
export const listWithSecrets = () =>
  prisma.notificationConnection.findMany({
    where: { secrets: { not: null } },
  });
