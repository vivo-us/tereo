import { CORE_AUDIENCE } from "../../definitions/index.js";
import { withTransaction } from "../transaction.js";
import { generateAccessToken } from "../tokens.js";
import type { DeviceRow } from "../db/devices.js";
import { parseDevicePolicy } from "./policy.js";
import { logTokenIssued } from "../audit.js";
import { OAuth2Error } from "../errors.js";
import { ownerOf } from "./lifecycle.js";
import db from "../db/index.js";

const refused = (description: string) =>
  new OAuth2Error("unauthorized_client", description);

/**
 * 400 `unauthorized_client` for a device refused for its own status, which
 * the body names in `tereo_device_status` (RFC 6749 section 5.2 allows
 * extra members) so a client knows to stop or to re-enrol.
 */
export const refusedForStatus = (
  status: "revoked" | "reenrolment_required"
) => {
  const err = refused(
    status === "revoked" ? "The device is revoked" : "The device must re-enrol"
  );
  err.details = { tereo_device_status: status };
  return err;
};

/**
 * Issues a device's access token (client_credentials, after its assertion
 * verified): an `at+jwt` naming its client, for its organization, with the
 * `tereo_device` claim and its service's lifetime. Refused unless the device
 * is active, its service and organization are, and a user-owned device's
 * owner is active and still a member. Checked holding the organization's and
 * owner's rows shared, so a deactivation in flight either is seen here or
 * revokes the token minted.
 */
export const issueDeviceAccessToken = async (
  device: DeviceRow
): Promise<{ token: string; expiresIn: number }> => {
  const policy = parseDevicePolicy(device.service.devicePolicy);
  if (!policy || !device.service.isActive) {
    throw refused("The device's service no longer enrols devices");
  }
  if (device.status !== "active") throw refusedForStatus(device.status);

  const permissions = await db.roles.getUserPermissions(
    device.userId,
    device.organizationId
  );
  // As a service account's: core joins the audience when its rights reach
  // core's own areas.
  const audience = permissions.some((p) => p.startsWith("tereo."))
    ? [device.service.slug, CORE_AUDIENCE]
    : [device.service.slug];

  const minted = await withTransaction(async (tx) => {
    await db.organizations.lockForTokenIssue(device.organizationId, tx);
    if (device.ownerUserId) {
      await db.users.lockForTokenIssue(device.ownerUserId, tx);
    }
    const current = await db.devices.getById(device.id, tx);
    if (current.status !== "active") throw refusedForStatus(current.status);
    if (!current.user.isActive) throw refused("The device is not active");
    if (!current.organization.isActive || current.organization.archivedAt) {
      throw refused("The device's organization is inactive");
    }
    if (current.ownerType === "user") {
      const ownerId = current.ownerUserId!;
      if (
        !current.ownerUser?.isActive ||
        !(await db.organizations.isActiveMember(
          ownerId,
          current.organizationId,
          undefined,
          tx
        ))
      ) {
        throw refused(
          "The device's owner is inactive or no longer a member of its organization"
        );
      }
    }

    const expiresIn = policy.accessTokenTtlSeconds;
    const { token, jti, expiresAt } = generateAccessToken({
      expiresIn,
      subject: current.client.clientId,
      clientId: current.client.clientId,
      scopes: [],
      audience,
      organizationId: current.organizationId,
      device: {
        id: current.id,
        service: current.service.slug,
        owner: ownerOf(current),
      },
    });
    await db.accessTokens.create(
      {
        jti,
        clientId: current.clientId,
        userId: current.userId,
        authCodeId: null,
        refreshTokenId: null,
        scopes: [],
        expiresAt,
        organizationId: current.organizationId,
      },
      tx
    );
    logTokenIssued(
      current.client.clientId,
      undefined,
      "client_credentials",
      [],
      jti
    );
    return { token, expiresIn };
  });

  await db.devices.touchLastSeen(device.id);
  return minted;
};
