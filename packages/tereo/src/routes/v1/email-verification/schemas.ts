import { z } from "zod";

export const EmailVerificationTokenSchema = z.strictObject({
  token: z.string().min(1).max(128),
});
