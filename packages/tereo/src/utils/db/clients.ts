import type { UpdateClientInput } from "../../routes/v1/admin/clients/client/schemas.js";
import type { CreateClientInput } from "../../routes/v1/admin/clients/schemas.js";
import { NotFoundError } from "../errors.js";
import { orgRefSelect } from "../refs.js";
import { prisma } from "./prisma.js";
import type {
  ClientType,
  Prisma,
  UserType,
} from "../../../prisma/generated/client/index.js";

interface CreateClientData extends Omit<CreateClientInput, "grantTypes"> {
  // Provisioning's device enrolment clients add the device code grant.
  grantTypes: string[];
  clientId: string;
  clientSecret: string | null;
  ownerId: string;
  provisioned?: boolean;
  trustedCoreScopes?: string[];
}

interface UpdateClientData extends UpdateClientInput {
  id: string;
  clientSecret?: string;
  retiredSecretHashes?: string[];
  ownerId?: string;
}

export interface ClientRecord {
  name: string;
  id: string;
  createdAt: Date;
  updatedAt: Date;
  clientId: string;
  clientType: ClientType;
  scopes: string[];
  clientSecret: string | null;
  previousSecretHash: string | null;
  previousSecretExpiresAt: Date | null;
  retiredSecretHashes: string[];
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  grantTypes: string[];
  audience: string[];
  consentRequired: boolean;
  trustedCoreScopes: string[];
  liveEvents: boolean;
  wildcardRedirectUris: boolean;
  provisioned: boolean;
  unprovisionedAt: Date | null;
  ownerId: string;
  organizationId: string | null;
  serviceAccountUser: {
    id: string;
    name: string | null;
    createdAt: Date;
    updatedAt: Date;
    email: string;
    passwordHash: string | null;
    firstName: string | null;
    lastName: string | null;
    userType: UserType;
    oauthClientId: string | null;
    isActive: boolean;
    totpSecret: string | null;
    totpEnabled: boolean;
    totpEnabledAt: Date | null;
    photoObjectId: string | null;
  } | null;
}

export const get = async (
  id: string,
  tx?: Prisma.TransactionClient
): Promise<ClientRecord> => {
  const db = tx ?? prisma;
  const existing = await db.oAuthClient.findUnique({
    where: { id },
    include: { serviceAccountUser: true },
  });
  if (!existing) throw new NotFoundError("Client not found");
  return existing;
};

export const exists = async (id: string, tx?: Prisma.TransactionClient) =>
  (await (tx ?? prisma).oAuthClient.count({ where: { id } })) > 0;

/** Whether a client has this public `client_id`. */
export const clientIdExists = async (clientId: string) =>
  (await prisma.oAuthClient.count({ where: { clientId } })) > 0;

export const getWithRelations = async (id: string) => {
  const existing = await prisma.oAuthClient.findUnique({
    where: { id },
    include: {
      owner: {
        select: {
          id: true,
          email: true,
          name: true,
          userType: true,
        },
      },
      serviceAccountUser: {
        select: {
          id: true,
          email: true,
          name: true,
          userType: true,
        },
      },
      service: { select: { id: true, slug: true, name: true } },
      organization: orgRefSelect,
    },
  });
  if (!existing) throw new NotFoundError("Client not found");
  return existing;
};

export const getByClientId = async (
  clientId: string
): Promise<ClientRecord> => {
  const existing = await prisma.oAuthClient.findUnique({
    where: { clientId },
    include: { serviceAccountUser: true },
  });
  if (!existing) throw new NotFoundError("Client not found");
  return existing;
};

/** The redirect URIs of the clients among `clientIds` that exist. */
export const getRedirectUris = async (
  clientIds: string[]
): Promise<
  { clientId: string; redirectUris: string[]; wildcardRedirectUris: boolean }[]
> =>
  prisma.oAuthClient.findMany({
    where: { clientId: { in: clientIds } },
    select: { clientId: true, redirectUris: true, wildcardRedirectUris: true },
  });

export const getAll = async (): Promise<ClientRecord[]> => {
  return await prisma.oAuthClient.findMany({
    orderBy: { createdAt: "desc" },
    include: { serviceAccountUser: true },
  });
};

interface GetPaginatedOptions {
  /** Over-fetch happens inside the helper — pass the user's requested page size. */
  take: number;
  orderBy?: Record<string, "asc" | "desc">[];
  where?: Record<string, unknown>;
  /** The filters without the cursor's clause: given, `total` counts them. */
  countWhere?: Record<string, unknown>;
}

export const getPaginated = async (options: GetPaginatedOptions) => {
  const { take, orderBy, where, countWhere } = options;

  const [rows, total] = await Promise.all([
    prisma.oAuthClient.findMany({
      take: take + 1,
      orderBy: orderBy,
      where,
      include: {
        owner: {
          select: {
            id: true,
            email: true,
            name: true,
            userType: true,
          },
        },
        serviceAccountUser: {
          select: {
            id: true,
            email: true,
            name: true,
            userType: true,
          },
        },
        service: { select: { id: true, slug: true, name: true } },
        organization: orgRefSelect,
      },
    }),
    countWhere ? prisma.oAuthClient.count({ where: countWhere }) : undefined,
  ]);

  const hasMore = rows.length > take;
  const data = hasMore ? rows.slice(0, take) : rows;

  return { data, hasMore, total };
};

export const create = async (
  data: CreateClientData,
  tx?: Prisma.TransactionClient
): Promise<ClientRecord> => {
  const db = tx ?? prisma;
  return await db.oAuthClient.create({
    data: {
      clientId: data.clientId,
      clientSecret: data.clientSecret,
      clientType: data.clientType,
      name: data.name,
      redirectUris: data.redirectUris,
      postLogoutRedirectUris: data.postLogoutRedirectUris,
      scopes: data.scopes,
      grantTypes: data.grantTypes,
      consentRequired: data.consentRequired,
      audience: data.audience,
      ownerId: data.ownerId,
      provisioned: data.provisioned,
      trustedCoreScopes: data.trustedCoreScopes,
      liveEvents: data.liveEvents,
      wildcardRedirectUris: data.wildcardRedirectUris,
    },
    include: { serviceAccountUser: true },
  });
};

export const update = async (
  data: UpdateClientData,
  tx?: Prisma.TransactionClient
): Promise<ClientRecord> => {
  const db = tx ?? prisma;
  return await db.oAuthClient.update({
    where: { id: data.id },
    data: {
      name: data.name,
      clientType: data.clientType,
      clientSecret: data.clientSecret,
      retiredSecretHashes: data.retiredSecretHashes,
      redirectUris: data.redirectUris,
      postLogoutRedirectUris: data.postLogoutRedirectUris,
      scopes: data.scopes,
      grantTypes: data.grantTypes,
      consentRequired: data.consentRequired,
      audience: data.audience,
      liveEvents: data.liveEvents,
      wildcardRedirectUris: data.wildcardRedirectUris,
      ...(data.ownerId && { ownerId: data.ownerId }),
    },
    include: { serviceAccountUser: true },
  });
};

export const deleteClient = async (
  id: string,
  tx?: Prisma.TransactionClient
) => {
  const db = tx ?? prisma;
  await db.oAuthClient.delete({ where: { id } });
};

// ============================================
// SERVICES, PROVISIONING AND THE SEED
// ============================================

/** Inserts a client row as given. */
export const insert = (
  data: Prisma.OAuthClientUncheckedCreateInput,
  tx: Prisma.TransactionClient
) => tx.oAuthClient.create({ data });

/**
 * Inserts the clients, skipping any whose client_id or name clash; returns
 * how many it inserted.
 */
export const insertIfAbsent = async (
  data: Prisma.OAuthClientCreateManyInput[],
  tx?: Prisma.TransactionClient
): Promise<number> =>
  (await (tx ?? prisma).oAuthClient.createMany({ data, skipDuplicates: true }))
    .count;

/** Writes these columns of the client's row; returns it. */
export const updateById = (
  id: string,
  data: Prisma.OAuthClientUncheckedUpdateInput,
  tx?: Prisma.TransactionClient
) => (tx ?? prisma).oAuthClient.update({ where: { id }, data });

/** The client by client_id, or null. */
export const findByClientId = (
  clientId: string,
  tx?: Prisma.TransactionClient
) => (tx ?? prisma).oAuthClient.findUnique({ where: { clientId } });

/** The client by client_id. */
export const getRowByClientId = (
  clientId: string,
  tx?: Prisma.TransactionClient
) => (tx ?? prisma).oAuthClient.findUniqueOrThrow({ where: { clientId } });

/** The first client with this name, or null. */
export const findByName = (name: string, tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).oAuthClient.findFirst({ where: { name } });

/** The clients with these client_ids, with their service's slug. */
export const listByClientIdsWithService = (
  clientIds: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).oAuthClient.findMany({
    where: { clientId: { in: clientIds } },
    include: { service: { select: { slug: true } } },
  });

/** Each of these client_ids that exists, and whether it is provisioned. */
export const listProvisionedState = (
  clientIds: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).oAuthClient.findMany({
    where: { clientId: { in: clientIds } },
    select: { clientId: true, provisioned: true },
  });

/** The row id of each of these client_ids that exists. */
export const listIdsByClientIds = (
  clientIds: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).oAuthClient.findMany({
    where: { clientId: { in: clientIds } },
    select: { id: true, clientId: true },
  });

/** The clients holding any of these secret hashes, current, previous or retired. */
export const listHoldingSecrets = (
  hashes: string[],
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).oAuthClient.findMany({
    where: {
      OR: [
        { clientSecret: { in: hashes } },
        { previousSecretHash: { in: hashes } },
        { retiredSecretHashes: { hasSome: hashes } },
      ],
    },
    select: {
      id: true,
      clientSecret: true,
      previousSecretHash: true,
      retiredSecretHashes: true,
    },
  });

/**
 * The provisioned login clients (no service) still in place whose client_id
 * is not among `clientIds`.
 */
export const listProvisionedOutside = (
  clientIds: string[],
  tx: Prisma.TransactionClient
) =>
  tx.oAuthClient.findMany({
    where: {
      provisioned: true,
      unprovisionedAt: null,
      service: { is: null },
      clientId: { notIn: clientIds },
    },
  });

/** The provisioned login clients unprovisioned at or before `cutoff`. */
export const listDueForDeprovision = (
  cutoff: Date,
  tx: Prisma.TransactionClient
) =>
  tx.oAuthClient.findMany({
    where: {
      provisioned: true,
      unprovisionedAt: { lte: cutoff },
      service: { is: null },
    },
  });

/**
 * The client's secrets, read with its row locked for update, or undefined
 * without a row.
 */
export const lockSecrets = async (id: string, tx: Prisma.TransactionClient) => {
  const [client] = await tx.$queryRaw<
    {
      client_id: string;
      client_secret: string | null;
      previous_secret_hash: string | null;
      retired_secret_hashes: string[];
    }[]
  >`
        SELECT "client_id", "client_secret", "previous_secret_hash",
          "retired_secret_hashes"
        FROM "auth"."oauth_clients"
        WHERE "id" = ${id}::uuid
        FOR UPDATE`;
  return client;
};

/** The client's audience, read with its row locked for update. */
export const lockAudience = (clientId: string, tx: Prisma.TransactionClient) =>
  tx.$queryRaw<{ audience: string[] }[]>`
    SELECT "audience" FROM "auth"."oauth_clients"
    WHERE "id" = ${clientId}::uuid
    FOR UPDATE`;

/** The client's secret and retired secret hashes, its row locked for update. */
export const lockRetiredSecrets = async (
  id: string,
  tx: Prisma.TransactionClient
) => {
  const [current] = await tx.$queryRaw<
    { client_secret: string | null; retired_secret_hashes: string[] }[]
  >`
      SELECT "client_secret", "retired_secret_hashes"
      FROM "auth"."oauth_clients"
      WHERE "id" = ${id}::uuid
      FOR UPDATE`;
  return current;
};

/** Ends the client's secret overlap now, retiring its previous secret. */
export const revokePreviousSecret = async (
  clientRowId: string,
  tx: Prisma.TransactionClient
) => {
  await tx.$executeRaw`
    UPDATE "auth"."oauth_clients"
    SET "retired_secret_hashes" = CASE
          WHEN "previous_secret_hash" IS NULL
            OR "previous_secret_hash" = ANY ("retired_secret_hashes")
          THEN "retired_secret_hashes"
          ELSE array_append("retired_secret_hashes", "previous_secret_hash")
        END,
        "previous_secret_hash" = NULL,
        "previous_secret_expires_at" = NULL,
        "updated_at" = now()
    WHERE "id" = ${clientRowId}::uuid`;
};

/** The client's audience. */
export const getAudience = (id: string, tx: Prisma.TransactionClient) =>
  tx.oAuthClient.findUniqueOrThrow({
    where: { id },
    select: { audience: true },
  });

/** Locks the client's row for update. */
export const lockById = async (id: string, tx: Prisma.TransactionClient) => {
  await tx.$queryRaw`
    SELECT "id" FROM "auth"."oauth_clients"
    WHERE "id" = ${id}::uuid
    FOR UPDATE`;
};

/** The client's row id by client_id, or null. */
export const findIdByClientId = (
  clientId: string,
  tx?: Prisma.TransactionClient
) =>
  (tx ?? prisma).oAuthClient.findUnique({
    where: { clientId },
    select: { id: true },
  });
