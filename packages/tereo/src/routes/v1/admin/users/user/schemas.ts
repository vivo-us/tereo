import { createCursorQuerySchema } from "../../../../../utils/parseQueryString.js";
import { emailSchema } from "../../../../../utils/email.js";
import { passwordSchema } from "../schemas.js";
import { z } from "zod";

export const UpdateUserSchema = z.strictObject({
  email: emailSchema.optional(),
  password: passwordSchema.optional(),
  name: z.string().max(100).optional(),
  isActive: z.boolean().optional(),
  rateLimitPerSecond: z
    .number()
    .int()
    .min(1)
    .max(100_000)
    .nullable()
    .optional(),
});

export const UserIdParamSchema = z.object({
  id: z.guid(),
});

export const SetUserRolesSchema = z.strictObject({
  roleIds: z.array(z.guid()).max(100),
});

/** A user's live sessions, newest first by default, as they were listed. */
export const ListUserSessionsQuerySchema = createCursorQuerySchema({
  sortFields: { createdAt: "createdAt", expiresAt: "expiresAt" },
  defaultSort: "createdAt",
  defaultDir: "desc",
});

export const RevokeSessionSchema = z.strictObject({
  sessionId: z.guid(),
});

// prefault: a DELETE sent without a body leaves req.body undefined.
export const RevokeAllSessionsSchema = z
  .strictObject({
    includeCurrentSession: z.boolean().optional().default(false),
  })
  .prefault({});

export type UpdateUserInput = z.infer<typeof UpdateUserSchema>;
export type SetUserRolesInput = z.infer<typeof SetUserRolesSchema>;
export type RevokeSessionInput = z.infer<typeof RevokeSessionSchema>;
