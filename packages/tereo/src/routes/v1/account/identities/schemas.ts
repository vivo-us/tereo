import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { z } from "zod";

export const StartLinkSchema = z.strictObject({
  provider: z.string().min(1).max(50),
});

export const ListAccountIdentitiesQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});
