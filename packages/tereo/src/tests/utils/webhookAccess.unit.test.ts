// @module-tag unit
// @module-tag webhooks
import { isFileEvent } from "../../utils/webhookAccess.js";
import { describe, expect, it } from "vitest";
import {
  currentEventType,
  withEventType,
} from "../../definitions/renamedEventTypes.js";

// Delivery history keeps the names events were sent under, so an event
// recorded under an old core name must be checked, and resent, as the event
// it is now.

describe("event types by their current name", () => {
  it("treats an old core file event as a file event", () => {
    expect(isFileEvent("file-service.object.created")).toBe(true);
    expect(isFileEvent("tereo.files.object.created")).toBe(true);
    expect(isFileEvent("file-service.thing.happened")).toBe(false);
    expect(isFileEvent("tereo.auth.user.created")).toBe(false);
  });

  it("maps only old core names", () => {
    expect(currentEventType("auth.group.created")).toBe(
      "tereo.auth.group.created"
    );
    expect(currentEventType("webhook.test")).toBe("tereo.webhooks.test");
    expect(currentEventType("zz.item.created")).toBe("zz.item.created");
  });

  it("sends a retried old delivery's payload under the new name", () => {
    const payload = { id: "d1", eventType: "auth.user.created", data: {} };
    expect(withEventType(payload, "tereo.auth.user.created")).toEqual({
      ...payload,
      eventType: "tereo.auth.user.created",
    });
    expect(withEventType(payload, "auth.user.created")).toBe(payload);
    expect(withEventType("raw", "tereo.auth.user.created")).toBe("raw");
  });
});
