import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { z } from "zod";

export const GroupSlugSchema = z
  .string()
  .regex(
    /^[a-z0-9-]{1,100}$/,
    "Slug must be 1-100 lowercase letters, digits or hyphens"
  );
export const GroupNameSchema = z.string().min(1).max(255);
export const GroupDescriptionSchema = z.string().max(500).nullable();

// Strict parse: z.coerce.boolean() would treat "false" as true.
export const BooleanFlagSchema = z
  .enum(["true", "false"])
  .transform((v) => v === "true");

export const ListGroupsQuerySchema = createCursorQuerySchema({
  allowTotal: true,
  sortFields: { createdAt: "createdAt", name: "name" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});

/** The group list's own filters, read beside the paging parameters. */
export const ListGroupsFiltersSchema = z.object({
  organizationId: z.union([z.literal("global"), z.guid()]).optional(),
  definitionSource: z.enum(["local", "provisioned", "scim"]).optional(),
  includeArchived: BooleanFlagSchema.default(false),
  q: z.string().min(1).max(255).optional(),
});

/** Read before the rest of the body: who may create depends on it. */
export const CreateGroupScopeSchema = z.object({
  organizationId: z.guid().nullish(),
});

export const CreateGroupSchema = z
  .object({
    organizationId: z.guid().nullish(),
    slug: GroupSlugSchema,
    name: GroupNameSchema,
    description: GroupDescriptionSchema.optional(),
    roleIds: z.array(z.guid()).max(100).optional(),
  })
  .strict();

export type ListGroupsQuery = z.infer<typeof ListGroupsQuerySchema>;
export type CreateGroupBody = z.infer<typeof CreateGroupSchema>;
