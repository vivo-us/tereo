import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { pgText } from "../../../../utils/pgInput.js";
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
  filters: {
    organizationId: {
      description:
        "An organization's id for its groups, or `global` for groups with none.",
      operators: ["equals"],
      schema: z.union([z.literal("global"), z.guid()]),
      toWhere: ({ equals }) => ({
        organizationId: equals === "global" ? null : equals,
      }),
    },
    definitionSource: {
      description:
        "`local` (made through this API), `provisioned` (declared in provisioning documents) or `scim` (pushed by an identity provider).",
      operators: ["equals", "in"],
      schema: z.enum(["local", "provisioned", "scim"]),
    },
    q: {
      description: "Case-insensitive match on slug or name.",
      operators: ["equals"],
      schema: pgText().trim().min(1).max(255),
      toWhere: ({ equals }) => ({
        OR: [
          { slug: { contains: equals, mode: "insensitive" } },
          { name: { contains: equals, mode: "insensitive" } },
        ],
      }),
    },
  },
  sortFields: { createdAt: "createdAt", name: "name" },
  defaultSort: "createdAt",
  defaultDir: "asc",
});

// The names these filters had before they were `filter[...]`: refused, so a
// client still sending one learns it instead of getting an unfiltered list.
const renamed = (to: string) => z.undefined({ error: `Use ${to}` }).optional();

/** The group list's flag, read beside the paging parameters. */
export const ListGroupsFiltersSchema = z.object({
  includeArchived: BooleanFlagSchema.default(false),
  organizationId: renamed("filter[organizationId]"),
  definitionSource: renamed("filter[definitionSource]"),
  q: renamed("filter[q]"),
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
