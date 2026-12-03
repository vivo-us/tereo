import type { Prisma } from "../../../prisma/generated/client/index.js";
import { prisma } from "./prisma.js";

type Tx = Prisma.TransactionClient;

/** A service's access rows, by kind and target. */
export const listByService = (serviceId: string, tx?: Tx) =>
  (tx ?? prisma).serviceAccess.findMany({
    where: { serviceId },
    orderBy: [{ kind: "asc" }, { target: "asc" }],
  });

/** A service's access rows, unordered. */
export const listAllByService = (serviceId: string, tx: Tx) =>
  tx.serviceAccess.findMany({ where: { serviceId } });

/** The ones of these access rows that belong to the service. */
export const listByIds = (serviceId: string, ids: string[], tx: Tx) =>
  tx.serviceAccess.findMany({ where: { id: { in: ids }, serviceId } });

/** The targets of these of the service's role rows. */
export const listRoleTargets = (serviceId: string, ids: string[], tx: Tx) =>
  tx.serviceAccess.findMany({
    where: { id: { in: ids }, serviceId, kind: "role" },
    select: { target: true },
  });

/** Records a decision on these rows. */
export const decide = (
  ids: string[],
  data: { status: "approved" | "revoked"; decidedAt: Date; decidedBy: string },
  tx: Tx
) => tx.serviceAccess.updateMany({ where: { id: { in: ids } }, data });

/** Records the permissions an approval of a role row grants. */
export const setApprovedPermissions = (
  id: string,
  approvedPermissionIds: string[],
  tx: Tx
) =>
  tx.serviceAccess.update({
    where: { id },
    data: { approvedPermissionIds },
  });

/** Adds pending rows, skipping any already on file. */
export const createPending = (
  rows: {
    serviceId: string;
    kind: "role" | "audience";
    target: string;
    requestedAt: Date;
  }[],
  tx: Tx
) => tx.serviceAccess.createMany({ data: rows, skipDuplicates: true });

/** The service's access rows as its own account sees them, by kind and target. */
export const listOwn = (serviceId: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).serviceAccess.findMany({
    where: { serviceId },
    select: { kind: true, target: true, status: true, decidedAt: true },
    orderBy: [{ kind: "asc" }, { target: "asc" }],
  });
