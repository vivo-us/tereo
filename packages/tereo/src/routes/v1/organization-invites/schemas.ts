import { passwordSchema } from "../admin/users/schemas.js";
import { z } from "zod";

const token = z.string().min(1).max(128);

export const InviteTokenSchema = z.strictObject({ token });

/** Accepting while signed in: the account is the caller's own. */
export const AcceptSignedInSchema = InviteTokenSchema;

/** Accepting with no account: the person creates it. */
export const AcceptNewPersonSchema = z.strictObject({
  token,
  name: z.string().trim().min(1).max(100),
  password: passwordSchema,
});
