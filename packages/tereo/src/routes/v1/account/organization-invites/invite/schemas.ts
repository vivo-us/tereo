import { z } from "zod";

export const MyInviteParamsSchema = z.object({ inviteId: z.guid() });
