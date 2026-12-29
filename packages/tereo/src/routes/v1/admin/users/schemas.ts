import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { emailSchema } from "../../../../utils/email.js";
import { z } from "zod";

export const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters")
  .max(256, "Password must be at most 256 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9]/, "Password must contain at least one number")
  .regex(
    /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/,
    "Password must contain at least one special character"
  );

export const CreateUserSchema = z.strictObject({
  email: emailSchema,
  // Omitted for a user who signs in only through an identity provider.
  password: passwordSchema.optional(),
  name: z.string().max(100).optional(),
});

export type CreateUserInput = z.infer<typeof CreateUserSchema>;

const MAX_USER_IDS_PER_LOOKUP = 100;

/** Devices are left out of the list unless asked for (docs/devices.md). */
export const IncludeDevicesSchema = z.object({
  includeDevices: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .default(false),
});
export const ListUsersQuerySchema = createCursorQuerySchema({
  filters: {
    // A page of users by id, for resolving the actors a response names.
    id: {
      operators: ["equals", "in"],
      schema: z.guid(),
      maxInValues: MAX_USER_IDS_PER_LOOKUP,
    },
    // Stored emails are lower case.
    email: {
      operators: ["contains", "equals"],
      schema: z.string().trim().toLowerCase(),
    },
    name: {
      operators: ["contains", "equals"],
      schema: z.string(),
    },
    isActive: {
      operators: ["equals"],
      schema: z.boolean(),
    },
    userType: {
      operators: ["equals"],
      schema: z.enum(["human", "guest", "service_account", "device"]),
    },
    createdAt: {
      operators: ["gte", "lte"],
      schema: z.coerce.date(),
    },
  },
  sortFields: {
    id: "id",
    email: "email",
    name: "name",
    createdAt: "createdAt",
  },
  nullableSortFields: ["name"],
  defaultSort: "id",
});
