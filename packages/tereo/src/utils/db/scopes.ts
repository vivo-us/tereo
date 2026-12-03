import type { Prisma } from "../../../prisma/generated/client/index.js";
import { prisma } from "./prisma.js";

export const search = async (scopes: string[]) => {
  return await prisma.scope.findMany({
    where: { name: { in: scopes } },
  });
};

/** Which of these scopes exist, by name. */
export const listNames = (names: string[], tx?: Prisma.TransactionClient) =>
  (tx ?? prisma).scope.findMany({
    where: { name: { in: names } },
    select: { name: true },
  });

/** Creates the scope unless it exists; an existing one is left alone. */
export const ensure = async (scope: { name: string; description: string }) => {
  await prisma.scope.upsert({
    where: { name: scope.name },
    update: {},
    create: scope,
  });
};

/** Creates the scope, or sets its description. */
export const upsertDescription = async (name: string, description: string) => {
  await prisma.scope.upsert({
    where: { name },
    update: { description },
    create: { name, description },
  });
};
