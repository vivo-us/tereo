import { z } from "zod";

export const transferOwnershipBodySchema = z.strictObject({
  userId: z.guid(),
});

export type TransferOwnershipBody = z.infer<typeof transferOwnershipBodySchema>;
