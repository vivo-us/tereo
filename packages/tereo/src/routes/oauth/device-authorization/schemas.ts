import { MAX_CLIENT_ID_LENGTH, MAX_SCOPE_LENGTH } from "../utils.js";
import { z } from "zod";

// RFC 8628 section 3.1, with Tereo's extensions: what the device says about
// itself, shown to the approver as reported by the device, and the device a
// re-enrolment is for.
export const DeviceAuthorizationRequestSchema = z.object({
  client_id: z.string().min(1).max(MAX_CLIENT_ID_LENGTH),
  // Accepted and ignored: a device's rights are its roles.
  scope: z.string().max(MAX_SCOPE_LENGTH).optional(),
  device_name: z.string().trim().min(1).max(100).optional(),
  device_description: z.string().trim().max(500).optional(),
  // As at registration (RFC 7591 section 2), early, for the approver.
  software_id: z.string().trim().min(1).max(255).optional(),
  software_version: z.string().trim().min(1).max(64).optional(),
  device_id: z.guid().optional(),
});

export type DeviceAuthorizationRequest = z.infer<
  typeof DeviceAuthorizationRequestSchema
>;
