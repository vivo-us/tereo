import { z } from "zod";

export const ClientParamsSchema = z.object({
  clientId: z.string().min(1).max(64),
});
