import { passwordSchema } from "../admin/users/schemas.js";
import { z } from "zod";

export const InspectPasswordSetupSchema = z.strictObject({
  token: z.string().min(1).max(128),
});

export const SetPasswordSchema = z.strictObject({
  token: z.string().min(1).max(128),
  password: passwordSchema,
});
