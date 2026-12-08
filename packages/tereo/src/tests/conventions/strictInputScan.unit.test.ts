// @module-tag unit
// @module-tag platform
/**
 * The scanner behind strictInput.unit.test.ts must fail closed: the handler
 * shapes that once slipped past it are now read, and what it cannot read
 * comes back flagged. Fixtures are strings, not routes.
 */
import { describe, expect, it } from "vitest";
import {
  parseDefinitions,
  parseRegistrations,
  unparsedExports,
} from "../support/pure/strictInputScan.js";

describe("parseDefinitions", () => {
  const names = (source: string) => parseDefinitions(source).map((d) => d.name);

  it.each([
    [
      "a return-type annotation",
      `export const h = async (req: Request, res: Response): Promise<void> => {\n  x();\n};`,
    ],
    [
      "a RequestHandler type",
      `export const h: RequestHandler = async (req, res) => {\n  x();\n};`,
    ],
    [
      "a request subtype",
      `export const h = async (req: AuthedRequest, res: Response) => {\n  x();\n};`,
    ],
    [
      "an async function",
      `export async function h(req: Request, res: Response) {\n  x();\n}`,
    ],
    ["a plain function", `export function h(req: Request) {\n  x();\n}`],
  ])("reads %s", (_label, source) => {
    expect(names(source)).toEqual(["h"]);
    expect(unparsedExports(source)).toEqual([]);
  });

  it("ends a chunk at the next top-level helper, exported or not", () => {
    const source = [
      "export const handler = async (req: Request) => {",
      "  refuseQuery(req);",
      "};",
      "const helper = (req: Request) => {",
      "  validateQuery(schema, req);",
      "};",
      "function other() {}",
    ].join("\n");
    const [handler, helper] = parseDefinitions(source);
    expect(handler.chunk).toContain("refuseQuery(");
    expect(handler.chunk).not.toContain("validateQuery(");
    expect(helper.name).toBe("helper");
  });

  it("flags an export it cannot attribute to a name", () => {
    expect(unparsedExports(`export { a, b };`)).toHaveLength(1);
    expect(unparsedExports(`export default async (req) => {};`)).toHaveLength(
      1
    );
    expect(unparsedExports(`export * from "./x.js";`)).toHaveLength(1);
  });
});

describe("parseRegistrations", () => {
  it("reads the last argument as the handler, with or without a controllers namespace", () => {
    const source = [
      `const router = Router();`,
      `router.get("/", requirePermission("x.read"), list);`,
      `router.post("/", validate(a, b), controllers.create);`,
    ].join("\n");
    expect(
      parseRegistrations(source).map((r) => [r.method, r.handler])
    ).toEqual([
      ["get", "list"],
      ["post", "create"],
    ]);
  });

  it("reads a router with any name", () => {
    const source = `const r = Router();\nr.delete("/:id", remove);`;
    expect(parseRegistrations(source)).toMatchObject([
      { receiver: "r", method: "delete", handler: "remove" },
    ]);
  });

  it("reads a registration on a receiver it did not see created, by its path argument", () => {
    const source = `import { api } from "./api.js";\napi.put("/x", change);`;
    expect(parseRegistrations(source)).toMatchObject([{ handler: "change" }]);
  });

  it("flags route() and all() chains, which it does not read", () => {
    const source = `const router = Router();\nrouter.route("/x").post(make);\nrouter.all("/y", any);`;
    const found = parseRegistrations(source);
    expect(found.map((r) => [r.method, r.handler])).toEqual([
      ["route", null],
      ["all", null],
    ]);
  });

  it("flags an inline handler, whatever follows it", () => {
    const source = `const router = Router();\nrouter.get("/", (req, res) => {\n  res.send(1);\n});`;
    expect(parseRegistrations(source)).toMatchObject([{ handler: null }]);
  });

  it("ignores comments and calls that are not routes", () => {
    const source = [
      `const router = Router();`,
      `// router.get("/old", gone);`,
      `/* router.post("/older", gone); */`,
      `const v = res.get("Content-Type");`,
    ].join("\n");
    expect(parseRegistrations(source)).toEqual([]);
  });
});
