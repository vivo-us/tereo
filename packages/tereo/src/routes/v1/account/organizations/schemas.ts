import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { pgText } from "../../../../utils/pgInput.js";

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
