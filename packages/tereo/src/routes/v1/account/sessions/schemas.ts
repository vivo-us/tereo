import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { z } from "zod";

// The body is optional; Express leaves `req.body` undefined without one.
export const RevokeAllSessionsSchema = z
  .strictObject({ includeCurrentSession: z.boolean().default(false) })
  .default({ includeCurrentSession: false });

/** The caller's live sessions, newest first by default, as they were listed. */
export const ListSessionsQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt", expiresAt: "expiresAt" },
  defaultSort: "createdAt",
  defaultDir: "desc",
});

/** The list's own flag, read beside the paging parameters. */
export const ListSessionsFiltersSchema = z.object({
  // Leaves out the session the request's token belongs to.
  excludeCurrent: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});
