import { prisma } from "../../utils/db/prisma.js";
import { randomBytes } from "node:crypto";
import {
  DEFAULT_ORGANIZATION_ID,
  SYSTEM_USER_ID,
} from "../../definitions/index.js";

/**
 * Makes a fresh domain SSO-only under a provider of its own, and returns the
 * domain, the provider's id and a cleanup that removes both.
 */
export const createSsoOnlyDomain = async () => {
  const id = randomBytes(5).toString("hex");
  const domain = `sso-${id}.test`;
  const provider = await prisma.identityProvider.create({
    data: {
      slug: `p-${id}`,
      displayName: "P",
      kind: "oidc",
      issuer: "https://idp.test",
      clientId: "c",
      clientSecret: "s",
      createdBy: SYSTEM_USER_ID,
    },
  });
  await prisma.identityProviderDomain.create({
    data: {
      providerId: provider.id,
      domain,
      organizationId: DEFAULT_ORGANIZATION_ID,
      ssoOnly: true,
      createdBy: SYSTEM_USER_ID,
    },
  });
  const remove = async () => {
    await prisma.identityProviderDomain.deleteMany({
      where: { providerId: provider.id },
    });
    await prisma.identityProvider.delete({ where: { id: provider.id } });
  };
  return { domain, providerId: provider.id, remove };
};

/**
 * Gives the user one identity, and one invite, at each of `count` fresh
 * providers, created a millisecond apart so `createdAt` orders them as
 * made. Returns their ids in that order and a cleanup that removes them all.
 */
export const createLinkedIdentities = async (userId: string, count: number) => {
  const providers: string[] = [];
  const identities: string[] = [];
  const invites: string[] = [];
  const base = Date.now() - count * 1000;
  for (let i = 0; i < count; i++) {
    const id = randomBytes(5).toString("hex");
    const provider = await prisma.identityProvider.create({
      data: {
        slug: `l-${id}`,
        displayName: `Linked ${id}`,
        kind: "oidc",
        issuer: "https://idp.test",
        clientId: "c",
        clientSecret: "s",
        createdBy: SYSTEM_USER_ID,
      },
    });
    providers.push(provider.id);
    const createdAt = new Date(base + i * 1000);
    identities.push(
      (
        await prisma.userIdentity.create({
          data: { userId, providerId: provider.id, subject: id, createdAt },
        })
      ).id
    );
    invites.push(
      (
        await prisma.identityInvite.create({
          data: {
            userId,
            providerId: provider.id,
            createdBy: SYSTEM_USER_ID,
            createdAt,
            expiresAt: new Date(Date.now() + (count - i) * 3600_000),
          },
        })
      ).id
    );
  }
  const remove = async () => {
    await prisma.identityInvite.deleteMany({
      where: { providerId: { in: providers } },
    });
    await prisma.userIdentity.deleteMany({
      where: { providerId: { in: providers } },
    });
    await prisma.identityProvider.deleteMany({
      where: { id: { in: providers } },
    });
  };
  return { providers, identities, invites, remove };
};
