import { createCursorQuerySchema } from "../../../../../../../utils/parseQueryString.js";
import { z } from "zod";

export const ListGrantsQuerySchema = createCursorQuerySchema({
  sortFields: { grantedAt: "grantedAt", email: "user.email" },
  defaultSort: "grantedAt",
  defaultDir: "asc",
});

export const GrantsClientParamsSchema = z.object({ id: z.guid() });

export const AddGrantSchema = z.object({ userId: z.guid() }).strict();
