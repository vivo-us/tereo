// @module-tag unit
// @module-tag webhooks
import { EVENT_TYPES, TEST_EVENT_TYPE } from "../../definitions/eventTypes.js";
import { BUCKETS } from "../../definitions/buckets.js";
import { describe, expect, it } from "vitest";
import {
  RENAMED_BUCKETS,
  RENAMED_EVENT_TYPES,
} from "../../definitions/renamedEventTypes.js";
import {
  CORE_RESERVED_NAMESPACES,
  CORE_SERVICE,
} from "../../definitions/coreService.js";

const eventTypes = EVENT_TYPES.map((e) => e.eventType);
const buckets = BUCKETS.map((b) => b.bucketName);

// Declared first in 0.10, under their final names: nothing to rename from.
const NEW_IN_THIS_RELEASE = [
  "tereo.auth.organization.invite-created",
  "tereo.auth.organization.invite-accepted",
  "tereo.auth.organization.invite-declined",
  "tereo.auth.organization.invite-revoked",
  "tereo.auth.organization.invite-expired",
];

const mapsOnto = (table: Readonly<Record<string, string>>, names: string[]) => {
  const olds = Object.keys(table);
  const news = Object.values(table);
  expect(news.filter((name) => !names.includes(name))).toEqual([]);
  expect(new Set(news).size).toBe(news.length);
  expect(
    names.filter(
      (name) => !news.includes(name) && !NEW_IN_THIS_RELEASE.includes(name)
    )
  ).toEqual([]);
  expect(olds.filter((name) => names.includes(name))).toEqual([]);
};

describe("renamed event types and buckets", () => {
  it("names every core event type tereo.…", () => {
    expect(eventTypes.filter((name) => !name.startsWith("tereo."))).toEqual([]);
    expect(TEST_EVENT_TYPE).toBe("tereo.webhooks.test");
  });

  it("names every core bucket tereo-…", () => {
    expect(buckets.filter((name) => !name.startsWith("tereo-"))).toEqual([]);
  });

  it("maps every old event type onto a declared one, one to one", () => {
    mapsOnto(RENAMED_EVENT_TYPES, eventTypes);
    expect(Object.keys(RENAMED_EVENT_TYPES)).toHaveLength(113);
  });

  it("maps every old bucket onto a declared one, one to one", () => {
    mapsOnto(RENAMED_BUCKETS, buckets);
    expect(RENAMED_BUCKETS).toEqual({
      "auth-service-user-photos": "tereo-user-photos",
      "auth-service-branding": "tereo-branding",
    });
  });

  it("keeps the rest of each name after the new prefix", () => {
    const prefixes: [string, string][] = [
      ["auth.", "tereo.auth."],
      ["file-service.", "tereo.files."],
      ["webhook.", "tereo.webhooks."],
      ["core.", "tereo."],
      ["notification.", "tereo.notifications."],
    ];
    const wrong = Object.entries(RENAMED_EVENT_TYPES).filter(([old, now]) => {
      const pair = prefixes.find(([from]) => old.startsWith(from));
      return !pair || now !== pair[1] + old.slice(pair[0].length);
    });
    expect(wrong).toEqual([]);
  });

  it("reserves only tereo and admin, and core's namespace is tereo", () => {
    expect([...CORE_RESERVED_NAMESPACES]).toEqual(["tereo", "admin"]);
    expect(CORE_SERVICE.namespace).toBe("tereo");
  });

  it("gives every event type but the test one a read permission", () => {
    expect(
      EVENT_TYPES.filter(
        (e) => e.eventType !== TEST_EVENT_TYPE && !e.readPermission
      ).map((e) => e.eventType)
    ).toEqual([]);
  });
});
