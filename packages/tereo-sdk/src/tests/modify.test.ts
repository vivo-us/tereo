import { readModifyWrite } from "../utils/modify.js";
import { describe, expect, it, vi } from "vitest";
import { RequestError } from "../utils/errors.js";

interface Doc {
  name: string;
}

const stale = () =>
  new RequestError("T_0001", "stale", {
    httpStatus: 412,
    coreCode: "precondition_failed",
  });

/** A resource whose versions are `versions`, read one per `get`. */
const resource = (...versions: Array<Doc & { version: string }>) => {
  let reads = 0;
  return {
    get: vi.fn(async () => versions[Math.min(reads++, versions.length - 1)]),
    update: vi.fn(async (changes: Partial<Doc>, _: { ifMatch: string }) => ({
      name: "unset",
      ...changes,
      version: '"new"',
    })),
  };
};

describe("readModifyWrite", () => {
  it("writes the change under the ETag read, and returns the result", async () => {
    const r = resource({ name: " a ", version: '"v1"' });
    const result = await readModifyWrite(r, (doc) => ({
      name: doc.name.trim(),
    }));
    expect(r.update).toHaveBeenCalledOnce();
    expect(r.update).toHaveBeenCalledWith({ name: "a" }, { ifMatch: '"v1"' });
    expect(result).toEqual({ name: "a", version: '"new"' });
  });

  it("on a 412, reads again and reruns the change on the fresh version", async () => {
    const r = resource(
      { name: "old", version: '"v1"' },
      { name: "new", version: '"v2"' }
    );
    r.update.mockRejectedValueOnce(stale());
    const seen: string[] = [];
    await readModifyWrite(r, async (doc) => {
      seen.push(doc.name);
      return { name: `${doc.name}!` };
    });
    expect(seen).toEqual(["old", "new"]);
    expect(r.update).toHaveBeenLastCalledWith(
      { name: "new!" },
      { ifMatch: '"v2"' }
    );
  });

  it("throws the last 412 once the attempts run out", async () => {
    const r = resource({ name: "a", version: '"v1"' });
    const last = stale();
    r.update
      .mockRejectedValueOnce(stale())
      .mockRejectedValueOnce(stale())
      .mockRejectedValueOnce(last);
    await expect(
      readModifyWrite(r, () => ({ name: "b" }), { attempts: 3 })
    ).rejects.toBe(last);
    expect(r.get).toHaveBeenCalledTimes(3);
    expect(r.update).toHaveBeenCalledTimes(3);
  });

  it("tries 4 times by default", async () => {
    const r = resource({ name: "a", version: '"v1"' });
    r.update.mockRejectedValue(stale());
    await expect(readModifyWrite(r, () => ({ name: "b" }))).rejects.toThrow(
      "stale"
    );
    expect(r.update).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["a 403", new RequestError("T", "no", { httpStatus: 403 })],
    [
      "a 412 other than precondition_failed",
      new RequestError("T", "no", { httpStatus: 412, coreCode: "other" }),
    ],
    ["a 428", new RequestError("T", "no", { httpStatus: 428 })],
    ["a network failure", new Error("ECONNRESET")],
  ])("does not retry %s", async (_name, error) => {
    const r = resource({ name: "a", version: '"v1"' });
    r.update.mockRejectedValueOnce(error);
    await expect(readModifyWrite(r, () => ({ name: "b" }))).rejects.toBe(error);
    expect(r.update).toHaveBeenCalledOnce();
  });

  it("does not retry when the read fails", async () => {
    const r = resource({ name: "a", version: '"v1"' });
    r.get.mockRejectedValueOnce(stale());
    await expect(readModifyWrite(r, () => ({ name: "b" }))).rejects.toThrow();
    expect(r.get).toHaveBeenCalledOnce();
  });

  it.each([undefined, null])(
    "skips the write when the change is %s, returning the version read",
    async (none) => {
      const r = resource({ name: "a", version: '"v1"' });
      const result = await readModifyWrite(r, () => none);
      expect(r.update).not.toHaveBeenCalled();
      expect(result).toEqual({ name: "a", version: '"v1"' });
    }
  );
});
