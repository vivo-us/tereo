import { z } from "zod";
import {
  AudienceSchema,
  GrantTypeEnum,
  ClientTypeEnum,
  ScopeSchema,
  UriSchema,
} from "../schemas.js";

export const UpdateClientSchema = z.strictObject({
  name: z.string().min(1).max(100).optional(),
  clientType: ClientTypeEnum.optional(),
  redirectUris: z.array(UriSchema).max(50).optional(),
  postLogoutRedirectUris: z.array(UriSchema).max(50).optional(),
  scopes: z.array(ScopeSchema).max(100).optional(),
  grantTypes: z.array(GrantTypeEnum).min(1).optional(),
  ownerId: z.guid().optional(),
  consentRequired: z.boolean().optional(),
  audience: AudienceSchema.optional(),
  // true: users' tokens from this client may open core's socket for permission and session signals without a core scope.
  liveEvents: z.boolean().optional(),
  // true: redirect and post-logout URIs may be one-label wildcards (`https://*.preview.example.com/callback`), for development clients.
  wildcardRedirectUris: z.boolean().optional(),
});

export type UpdateClientInput = z.infer<typeof UpdateClientSchema>;
