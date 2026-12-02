import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { z } from "zod";

export const ListMembersQuerySchema = createCursorQuerySchema({
  sortFields: { addedAt: "createdAt" },
  defaultSort: "addedAt",
  defaultDir: "asc",
});

export const AddMembersSchema = z
  .object({
    userIds: z.array(z.guid()).min(1).max(500),
  })
  .strict();
