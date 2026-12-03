import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { BooleanFlagSchema } from "../../../groups/schemas.js";
import { z } from "zod";

export const UserGroupsQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt", name: "name" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});

/** The list's own filter, read beside the paging parameters. */
export const UserGroupsFiltersSchema = z.object({
  includeArchived: BooleanFlagSchema.default(false),
});
