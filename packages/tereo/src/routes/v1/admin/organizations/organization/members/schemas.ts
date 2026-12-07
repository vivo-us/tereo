import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { z } from "zod";

export const ListMembersQuerySchema = createCursorQuerySchema({
  sortFields: { email: "user.email", createdAt: "createdAt" },
  defaultSort: "email",
  defaultDir: "asc",
});

export const AddMemberSchema = z.strictObject({
  userId: z.guid(),
  memberRole: z.enum(["owner", "admin", "member"]).default("member"),
});

export type AddMemberInput = z.infer<typeof AddMemberSchema>;
