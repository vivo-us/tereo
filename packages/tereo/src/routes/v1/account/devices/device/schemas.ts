import { z } from "zod";

export const DeviceParamsSchema = z.object({ deviceId: z.guid() });

export const RenameDeviceSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
});
