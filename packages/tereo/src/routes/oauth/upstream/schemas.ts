import { createCursorQuerySchema } from "../../../utils/parseQueryString.js";

export const ListUpstreamProvidersQuerySchema = createCursorQuerySchema({
  sortFields: { displayName: "displayName" },
  defaultSort: "displayName",
  defaultDir: "asc",
});
