import { createCursorQuerySchema } from "../../../../utils/parseQueryString.js";
import { z } from "zod";

export const DeviceStatusSchema = z.enum([
  "active",
  "reenrolment_required",
  "revoked",
]);

export const ListOwnDevicesQuerySchema = createCursorQuerySchema({
  filters: {
    status: { operators: ["equals", "in"], schema: DeviceStatusSchema },
  },
  sortFields: { createdAt: "createdAt", name: "name" },
  defaultSort: "createdAt",
});
