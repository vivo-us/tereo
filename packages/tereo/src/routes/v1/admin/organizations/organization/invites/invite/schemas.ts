import { z } from "zod";

export const InviteParamsSchema = z.object({
  id: z.guid(),
  inviteId: z.guid(),
});
