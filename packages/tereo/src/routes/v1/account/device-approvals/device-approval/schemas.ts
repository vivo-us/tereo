import { z } from "zod";

export const DeviceApprovalParamsSchema = z.object({
  userCode: z.string().min(1).max(32),
});

export const DeviceApprovalQuerySchema = z.object({
  // Narrows the organizations listed to a global tereo.devices.write admin,
  // who may enrol in any of them.
  search: z.string().trim().min(1).max(100).optional(),
});

export const ApproveDeviceSchema = z.strictObject({
  // Both fixed by the device itself for a re-enrolment, and ignored then.
  organizationId: z.guid().optional(),
  owner: z
    .discriminatedUnion("type", [
      z.strictObject({ type: z.literal("user"), userId: z.guid() }),
      z.strictObject({ type: z.literal("organization") }),
    ])
    .optional(),
});

export type ApproveDeviceInput = z.infer<typeof ApproveDeviceSchema>;
