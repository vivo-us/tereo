import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { z } from "zod";

export const CreateIdentityInviteSchema = z.object({
  providerId: z.guid(),
});

export const ListIdentityInvitesQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt", expiresAt: "expiresAt" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});
