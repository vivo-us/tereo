import { z } from "zod";

/** Algorithms a device key may use, for registered keys, assertions and DPoP proofs. */
export const DEVICE_KEY_ALGORITHMS = ["ES256", "ES384", "ES512"] as const;
export type DeviceKeyAlgorithm = (typeof DEVICE_KEY_ALGORITHMS)[number];

export const DEVICE_OWNER_TYPES = ["user", "organization"] as const;

/**
 * A service's device enrolment policy, as provisioning stores it on the
 * service row (`device_policy`). Every field is filled: provisioning applies
 * the defaults.
 */
export const DevicePolicySchema = z.object({
  clientId: z.string(),
  name: z.string(),
  ownerTypes: z.array(z.enum(DEVICE_OWNER_TYPES)).min(1),
  selfEnrol: z.boolean(),
  enrolPermission: z.string().nullable(),
  /** Role ids, resolved from the document's names when it was applied. */
  defaultRoleIds: z.array(z.string()),
  defaultRoles: z.array(z.string()),
  maxPerOwner: z.number().int().min(1),
  idleExpiryDays: z.number().int().min(1),
  accessTokenTtlSeconds: z.number().int().min(1),
  allowedKeyAlgorithms: z.array(z.enum(DEVICE_KEY_ALGORITHMS)).min(1),
});

export type DevicePolicy = z.infer<typeof DevicePolicySchema>;

/** The stored policy, or null when the service has none (or an unreadable one). */
export const parseDevicePolicy = (value: unknown): DevicePolicy | null => {
  if (value === null || value === undefined) return null;
  const parsed = DevicePolicySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};
