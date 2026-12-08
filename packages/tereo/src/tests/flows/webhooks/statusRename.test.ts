// @module-tag int
// @module-tag webhooks
import { prisma } from "../../../utils/db/prisma.js";
import { describe, it, expect } from "vitest";

// The statuses are lowercase in the database as well as in the API.

const labels = async (type: string) =>
  (
    await prisma.$queryRawUnsafe<{ label: string }[]>(
      `SELECT unnest(enum_range(NULL::webhooks.${type}))::text AS label`
    )
  ).map((r) => r.label);

describe("webhook status enums", () => {
  it("names the endpoint statuses in lowercase", async () => {
    expect(await labels("webhook_endpoint_status")).toEqual([
      "active",
      "paused",
      "disabled",
    ]);
  });

  it("names the delivery statuses in lowercase", async () => {
    expect(await labels("webhook_delivery_status")).toEqual([
      "pending",
      "success",
      "failed",
    ]);
  });
});
