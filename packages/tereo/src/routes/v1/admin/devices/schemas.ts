import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { z } from "zod";

const DeviceStatusSchema = z.enum([
  "active",
  "reenrolment_required",
  "revoked",
]);

export const ListDevicesQuerySchema = createCursorQuerySchema({
  filters: {
    organizationId: { operators: ["equals"], schema: z.guid() },
    ownerUserId: { operators: ["equals"], schema: z.guid() },
    serviceId: { operators: ["equals"], schema: z.guid() },
    status: { operators: ["equals", "in"], schema: DeviceStatusSchema },
  },
  sortFields: {
    createdAt: "createdAt",
    name: "name",
    lastSeenAt: "lastSeenAt",
  },
  nullableSortFields: ["lastSeenAt"],
  defaultSort: "createdAt",
});

export type ListDevicesQuery = z.infer<typeof ListDevicesQuerySchema>;
