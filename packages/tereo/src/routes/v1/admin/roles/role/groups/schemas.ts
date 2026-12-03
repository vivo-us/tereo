import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";

export const ListRoleGroupsQuerySchema = createCursorQuerySchema({
  sortFields: { name: "name", createdAt: "createdAt" },
  defaultSort: "name",
  defaultDir: "asc",
});
