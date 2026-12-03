import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";

export const ListRoleUsersQuerySchema = createCursorQuerySchema({
  sortFields: { email: "user.email", assignedAt: "createdAt" },
  defaultSort: "email",
  defaultDir: "asc",
});
