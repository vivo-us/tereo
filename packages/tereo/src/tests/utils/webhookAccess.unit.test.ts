// @module-tag unit
// @module-tag webhooks
import { isFileEvent } from "../../utils/webhookAccess.js";
import { describe, expect, it } from "vitest";

describe("file events", () => {
  it("recognises core's file events by their name", () => {
    expect(isFileEvent("tereo.files.object.created")).toBe(true);
    expect(isFileEvent("tereo.auth.user.created")).toBe(false);
    expect(isFileEvent("zz.item.created")).toBe(false);
  });

  it("does not treat a pre-0.9 core name as a file event", () => {
    expect(isFileEvent("file-service.object.created")).toBe(false);
  });
});
