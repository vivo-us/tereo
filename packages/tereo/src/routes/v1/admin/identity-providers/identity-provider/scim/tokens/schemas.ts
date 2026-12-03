import { createCursorQuerySchema } from "../../../../../../../utils/parseQueryString.js";

export const ListScimTokensQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});
