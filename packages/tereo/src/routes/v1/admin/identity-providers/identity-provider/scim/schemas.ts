import { z } from "zod";

export const GroupsTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("none") }),
  z.strictObject({ kind: z.literal("global") }),
  z.strictObject({ kind: z.literal("organization"), organizationId: z.guid() }),
]);

// `isActive` is required to create the connection; on an update, omitting it
// leaves the state as it is.
export const PutScimConnectionSchema = z.strictObject({
  isActive: z.boolean().optional(),
  groupsTarget: GroupsTargetSchema.optional(),
});

export type PutScimConnectionInput = z.infer<typeof PutScimConnectionSchema>;
