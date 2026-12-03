import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";

export const ListUserIdentitiesQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});
