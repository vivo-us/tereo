import { createCursorQuerySchema } from "../../../../../../utils/parseQueryString.js";
import { emailDomain, emailSchema } from "../../../../../../utils/email.js";
import { z } from "zod";

const SERVICE_ACCOUNT_DOMAIN = "services.tereo.internal";

export const CreateInviteSchema = z.strictObject({
  email: emailSchema.refine(
    (email) => emailDomain(email) !== SERVICE_ACCOUNT_DOMAIN,
    "This domain is reserved for service accounts"
  ),
  role: z.enum(["owner", "admin", "member"]),
});

export type CreateInviteInput = z.infer<typeof CreateInviteSchema>;

export const ListInvitesQuerySchema = createCursorQuerySchema({
  filters: {
    status: {
      description: "The invite's status.",
      operators: ["equals", "in"],
      schema: z.enum([
        "pending",
        "accepted",
        "declined",
        "revoked",
        "expired",
        "replaced",
      ]),
    },
    email: {
      description: "The invited address.",
      operators: ["contains", "equals"],
      schema: z.string(),
    },
    role: {
      description: "The organization role offered.",
      operators: ["equals", "in"],
      schema: z.enum(["owner", "admin", "member"]),
    },
  },
  sortFields: { createdAt: "createdAt", email: "email" },
  defaultSort: "createdAt",
  defaultDir: "desc",
});
