import { issueGuestPasswordSetupLink } from "../requests/auth/guests/index.js";
import { presignObjectUrl } from "../requests/files/presign/index.js";
import { createShare } from "../requests/files/shares/index.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { handleRequest } = vi.hoisted(() => ({ handleRequest: vi.fn() }));

vi.mock("../handler.js", () => ({
  getHandler: () => ({ handleRequest }),
  purgeServiceToken: vi.fn(),
  CORE_CLIENT: "core",
  CORE_ONCE_CLIENT: "core:once",
  CORE_PUBLIC_CLIENT: "core:public",
}));

const sentKey = () =>
  (handleRequest.mock.calls[0][0] as { headers?: Record<string, string> })
    .headers?.["Idempotency-Key"];

beforeEach(() => {
  handleRequest.mockReset();
  handleRequest.mockResolvedValue({ data: {}, headers: {} });
});

describe("automatic Idempotency-Key on a POST whose answer core never stores", () => {
  it("is left off a presign, which a retry may run again", async () => {
    await presignObjectUrl("b", "o");
    expect(sentKey()).toBeUndefined();
  });

  it("is left off a guest's password-setup link, which a retry may issue again", async () => {
    await issueGuestPasswordSetupLink("u", { notify: false });
    expect(sentKey()).toBeUndefined();
  });

  it("stays on a create a repeat would duplicate", async () => {
    await createShare("b", { kind: "OBJECT", objectId: "o" });
    expect(sentKey()).toMatch(/^[0-9a-f-]{36}$/);
  });
});
