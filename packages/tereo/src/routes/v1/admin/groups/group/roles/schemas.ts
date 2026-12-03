import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { z } from "zod";

export const ListGroupRolesQuerySchema = createCursorQuerySchema({
  sortFields: { name: "name" },
  defaultSort: "name",
  defaultDir: "asc",
});

export const SetGroupRolesSchema = z
  .object({
    roleIds: z.array(z.guid()).max(100),
  })
  .strict();
