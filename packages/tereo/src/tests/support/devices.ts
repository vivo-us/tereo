import { ensureDefaultOrganization } from "../../utils/defaultOrganization.js";
import type { DevicesEntryOutput } from "../../utils/provisioning/schema.js";
import { permissionItem, systemRoleItem } from "../../utils/registry.js";
import type { ResolvedService } from "../../utils/provisioning/load.js";
import { applyProvisioning } from "../../utils/provisioning/index.js";
import { newClientSpec, removeServices } from "./provisioning.js";
import { generateClientSecret } from "../../utils/crypto.js";
import { createHash, randomBytes, randomUUID } from "crypto";
import { prisma } from "../../utils/db/prisma.js";
import { BASE_URL } from "./auth/constants.js";
import {
  SignJWT,
  calculateJwkThumbprint,
  exportJWK,
  generateKeyPair,
  type CryptoKey,
  type JWK,
} from "jose";

export const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
export const JWT_BEARER =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

export interface DeviceKey {
  alg: "ES256" | "ES384" | "ES512";
  kid: string;
  privateKey: CryptoKey;
  /** Without `kid`: as a DPoP proof's header carries it. */
  jwk: JWK;
}

export const newDeviceKey = async (
  alg: DeviceKey["alg"] = "ES256"
): Promise<DeviceKey> => {
  const { privateKey, publicKey } = await generateKeyPair(alg, {
    extractable: true,
  });
  const jwk = await exportJWK(publicKey);
  return { alg, kid: await calculateJwkThumbprint(jwk), privateKey, jwk };
};

/** The key as registration's `jwks` lists it. */
export const registeredJwk = (key: DeviceKey) => ({ ...key.jwk, kid: key.kid });

/** An RFC 9449 proof for `method` on `path` (core's own URL), bound to `token`. */
export const dpopProof = (
  key: DeviceKey,
  method: string,
  path: string,
  token?: string,
  claims: Record<string, unknown> = {}
) =>
  new SignJWT({
    jti: randomUUID(),
    htm: method,
    htu: `${BASE_URL}${path}`,
    iat: Math.floor(Date.now() / 1000),
    ...(token && {
      ath: createHash("sha256").update(token).digest("base64url"),
    }),
    ...claims,
  })
    .setProtectedHeader({ typ: "dpop+jwt", alg: key.alg, jwk: key.jwk })
    .sign(key.privateKey);

/** An RFC 7523 client assertion for the device's client. */
export const clientAssertion = (
  key: DeviceKey,
  clientId: string,
  {
    expiresIn = 120,
    jti = randomUUID(),
  }: { expiresIn?: number; jti?: string } = {}
) =>
  new SignJWT({ jti })
    .setProtectedHeader({ alg: key.alg, kid: key.kid })
    .setIssuer(clientId)
    .setSubject(clientId)
    .setAudience(`${BASE_URL}/oauth/token`)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + expiresIn)
    .sign(key.privateKey);

export interface FormResponse {
  status: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
}

/** A form POST to one of core's OAuth endpoints. */
export const postForm = async (
  path: string,
  form: Record<string, string>,
  headers: Record<string, string> = {}
): Promise<FormResponse> => {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...headers,
    },
    body: new URLSearchParams(form),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? JSON.parse(text) : null,
    headers: res.headers,
  };
};

/** A JSON call presenting a DPoP-bound token. */
export const dpopCall = async (
  method: string,
  path: string,
  key: DeviceKey,
  token: string,
  body?: unknown
): Promise<FormResponse> => {
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `DPoP ${token}`,
      DPoP: await dpopProof(key, method, path, token),
      ...(body !== undefined && { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? JSON.parse(text) : null,
    headers: res.headers,
  };
};

export interface DeviceService {
  id: string;
  slug: string;
  namespace: string;
  enrolmentClientId: string;
  roleName: string;
  permission: string;
}

const rand = () => randomBytes(4).toString("hex");

/**
 * A service declaring devices: one org-assignable permission, a system role
 * granting it (the devices' default role), and an enrolment client.
 */
export const provisionDeviceService = async (
  devices: Partial<DevicesEntryOutput> = {}
): Promise<DeviceService> => {
  const slug = `reg-dev${rand()}`;
  const ns = slug;
  const permission = `${ns}.agent.write`;
  const roleName = `${ns}_agent`;
  const enrolmentClientId = `prov-client-${slug}`;
  const { hashedSecret } = generateClientSecret();
  const service: ResolvedService = {
    slug,
    name: `Service ${slug}`,
    namespace: ns,
    clientId: slug,
    internalHost: null,
    secretEnv: "SERVICE_SECRET",
    secretHash: hashedSecret,
    access: { roles: [], audiences: [] },
    permissions: [
      permissionItem.parse({
        name: permission,
        displayName: "Agent",
        orgAssignable: true,
      }),
    ],
    systemRoles: [
      systemRoleItem.parse({
        name: roleName,
        displayName: "Agent",
        permissions: [permission],
      }),
    ],
    buckets: [],
    eventTypes: [],
    webhooks: [],
    devices: {
      clientId: enrolmentClientId,
      name: "Test agent",
      ownerTypes: ["user", "organization"],
      selfEnrol: true,
      defaultRoles: [roleName],
      maxPerOwner: 10,
      idleExpiryDays: 30,
      accessTokenTtlSeconds: 600,
      allowedKeyAlgorithms: ["ES256", "ES384", "ES512"],
      ...devices,
    },
  };
  await ensureDefaultOrganization();
  await applyProvisioning({
    documents: [
      {
        file: `${slug}.json`,
        version: "1.0.0",
        service,
        clients: [
          newClientSpec({
            clientId: enrolmentClientId,
            name: "Test agent",
            redirectUris: [],
            scopes: [],
            grantTypes: [DEVICE_CODE_GRANT],
          }),
        ],
        roles: [],
      },
    ],
  });
  const row = await prisma.service.findUniqueOrThrow({ where: { slug } });
  return {
    id: row.id,
    slug,
    namespace: ns,
    enrolmentClientId,
    roleName,
    permission,
  };
};

/**
 * Removes the services with their devices: each device's user and client,
 * with what holds them (tokens, roles, memberships, audit entries).
 */
export const removeDeviceServices = async (services: DeviceService[]) => {
  const serviceIds = services.map((s) => s.id);
  const devices = await prisma.device.findMany({
    where: { serviceId: { in: serviceIds } },
    select: { id: true, userId: true, clientId: true },
  });
  const userIds = devices.map((d) => d.userId);
  await prisma.deviceAuthorization.deleteMany({
    where: { serviceId: { in: serviceIds } },
  });
  await prisma.device.deleteMany({ where: { serviceId: { in: serviceIds } } });
  await prisma.accessToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.organizationMember.deleteMany({
    where: { userId: { in: userIds } },
  });
  await prisma.auditLogEntry.deleteMany({
    where: {
      OR: [{ userId: { in: userIds } }, { writerUserId: { in: userIds } }],
    },
  });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.oAuthClient.deleteMany({
    where: { id: { in: devices.map((d) => d.clientId) } },
  });
  await removeServices(services.map((s) => s.slug));
  await prisma.oAuthClient.deleteMany({
    where: { clientId: { in: services.map((s) => s.enrolmentClientId) } },
  });
};

/** Lets a request be polled again at once, as if its interval had passed. */
export const rewindPoll = (deviceCode: string) =>
  prisma.deviceAuthorization.updateMany({
    where: {
      deviceCodeHash: createHash("sha256").update(deviceCode).digest("hex"),
    },
    data: { lastPolledAt: new Date(Date.now() - 60_000) },
  });
