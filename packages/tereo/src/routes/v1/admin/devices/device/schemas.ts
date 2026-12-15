import { z } from "zod";

export const DeviceParamsSchema = z.object({ deviceId: z.guid() });

export const AdminRenameDeviceSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});

export const MoveDeviceSchema = z.strictObject({
  owner: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("user"), userId: z.guid() }),
    z.strictObject({ type: z.literal("organization") }),
  ]),
  history: z.enum(["keep", "purge"]),
  // Only for a move from a person to the organization.
  keepKey: z.boolean().default(false),
});

export type MoveDeviceInput = z.infer<typeof MoveDeviceSchema>;
