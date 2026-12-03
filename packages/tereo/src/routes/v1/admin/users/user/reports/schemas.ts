import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { BooleanFlagSchema } from "../../../groups/schemas.js";
import { z } from "zod";

export const UserReportsQuerySchema = createCursorQuerySchema({
  sortFields: { email: "email", depth: "depth" },
  defaultSort: "email",
  defaultDir: "asc",
});

/** The list's own filter, read beside the paging parameters. */
export const UserReportsFiltersSchema = z.object({
  transitive: BooleanFlagSchema.default(false),
});
