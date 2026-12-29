import { describe, expectTypeOf, it } from "vitest";
import {
  hasPermission,
  TereoAuthProvider,
  useAuth,
  type AuthState,
  type PermissionRequirement,
  type TereoEvent,
} from "../index.js";

describe("public types", () => {
  it("TereoEvent is the closed set of event types", () => {
    expectTypeOf<TereoEvent["type"]>().toEqualTypeOf<
      | "permissions"
      | "organization"
      | "session-revoked"
      | "devices"
      | "reconnected"
    >();
  });

  it("useAuth returns AuthState", () => {
    expectTypeOf(useAuth).returns.toEqualTypeOf<AuthState>();
  });

  it("hasPermission answers a boolean", () => {
    expectTypeOf(hasPermission).parameters.toEqualTypeOf<
      [string[], PermissionRequirement]
    >();
    expectTypeOf(hasPermission).returns.toEqualTypeOf<boolean>();
  });

  it("TereoAuthProvider is a component", () => {
    expectTypeOf(TereoAuthProvider).toBeFunction();
  });
});
