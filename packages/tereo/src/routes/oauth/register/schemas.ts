import { z } from "zod";

// RFC 7591 section 2, restricted to what a device may say: Tereo sets
// everything else itself, and refuses any other field.
export const DeviceRegistrationSchema = z.strictObject({
  client_name: z.string().trim().min(1).max(100),
  jwks: z.strictObject({
    keys: z.array(z.record(z.string(), z.unknown())).min(1).max(2),
  }),
  token_endpoint_auth_method: z.literal("private_key_jwt"),
  grant_types: z.tuple([z.literal("client_credentials")]),
  software_id: z.string().trim().min(1).max(255).optional(),
  software_version: z.string().trim().min(1).max(64).optional(),
});

export type DeviceRegistration = z.infer<typeof DeviceRegistrationSchema>;
