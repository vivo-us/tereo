import { createCursorQuerySchema } from "../../../../../../../utils/parseQueryString.js";

export const ListSkippedMembersQuerySchema = createCursorQuerySchema({
  sortFields: { skippedAt: "createdAt" },
  defaultSort: "skippedAt",
  defaultDir: "asc",
});
