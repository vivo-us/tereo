// @module-tag unit
// @module-tag webhooks
import { EVENT_TYPES } from "../../definitions/eventTypes.js";
import { BUCKETS } from "../../definitions/buckets.js";
import { describe, expect, it } from "vitest";

// Core's event types and buckets live under `tereo`; an app service may not
// declare that namespace, so a name without it is not core's.

describe("event type and bucket names", () => {
  it("names every core event type under tereo", () => {
    expect(
      EVENT_TYPES.filter((e) => !e.eventType.startsWith("tereo.")).map(
        (e) => e.eventType
      )
    ).toEqual([]);
  });

  it("names every core bucket under tereo", () => {
    expect(
      BUCKETS.filter((b) => !b.bucketName.startsWith("tereo-")).map(
        (b) => b.bucketName
      )
    ).toEqual([]);
  });
});
