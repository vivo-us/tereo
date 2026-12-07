import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";

export const ListMyInvitesQuerySchema = createCursorQuerySchema({
  filters: {},
  sortFields: { createdAt: "createdAt" },
  defaultSort: "createdAt",
  defaultDir: "desc",
});
