import { z } from "zod";

export const SetReportsToSchema = z.strictObject({ userId: z.guid() });
