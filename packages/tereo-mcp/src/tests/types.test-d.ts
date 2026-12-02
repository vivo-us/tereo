import { createTestClient, startStubCore } from "../testing.js";
import { describe, expectTypeOf, it } from "vitest";
import type { ToolError } from "../index.js";
import type { z } from "zod";
import {
  createTereoMcp,
  type StaticTool,
  type TereoMcp,
  type TereoMcpOptions,
} from "../index.js";

type HandlerInput<T extends { handler: (...args: never[]) => unknown }> =
  Parameters<T["handler"]>[0];

describe("public types", () => {
  it("createTereoMcp takes options and returns a TereoMcp", () => {
    expectTypeOf(createTereoMcp).parameter(0).toEqualTypeOf<TereoMcpOptions>();
    expectTypeOf(createTereoMcp).returns.toEqualTypeOf<TereoMcp>();
  });

  it("define infers handler input from a zod schema", () => {
    type Input = z.ZodObject<{ id: z.ZodString }>;
    expectTypeOf<HandlerInput<StaticTool<Input>>>().toEqualTypeOf<{
      id: string;
    }>();
  });

  it("a tool without input gets no input, not any", () => {
    expectTypeOf<HandlerInput<StaticTool<undefined>>>().not.toBeAny();
    expectTypeOf<
      HandlerInput<StaticTool<undefined>>
    >().toEqualTypeOf<undefined>();
  });

  it("ToolError is an Error", () => {
    expectTypeOf<ToolError>().toExtend<Error>();
  });

  it("the testing entry starts a stub core and a test client", () => {
    expectTypeOf(startStubCore).returns.resolves.toHaveProperty("coreUrl");
    expectTypeOf(startStubCore).returns.resolves.toHaveProperty("close");
    expectTypeOf(createTestClient).parameter(0).toEqualTypeOf<TereoMcp>();
    expectTypeOf(createTestClient).returns.resolves.toHaveProperty("client");
  });
});
