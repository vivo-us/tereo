import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { pgText } from "../../../../utils/pgInput.js";
import { z } from "zod";

export const ListAccountOrganizationsQuerySchema = createCursorQuerySchema({
  filters: {
    q: {
      description:
        "Case-insensitive match on name or slug, 2 to 100 characters (`400` otherwise).",
      operators: ["equals"],
      schema: pgText().trim().min(2).max(100),
      toWhere: ({ equals }) => ({
        OR: [
          { name: { contains: equals, mode: "insensitive" } },
          { slug: { contains: equals, mode: "insensitive" } },
        ],
      }),
    },
  },
  sortFields: { name: "name", slug: "slug" },
  defaultSort: "name",
  defaultDir: "asc",
});

/** The bare `search` it was before it was `filter[q]`: refused. */
export const AccountOrganizationsSearchSchema = z.object({
  search: z.undefined({ error: "Use filter[q]" }).optional(),
});
