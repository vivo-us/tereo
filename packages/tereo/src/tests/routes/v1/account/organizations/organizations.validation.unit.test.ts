// @module-tag unit
// @module-tag auth
import { ListAccountOrganizationsQuerySchema } from "../../../../../routes/v1/account/organizations/schemas.js";
import { describe, expect, it } from "vitest";

describe("GET /v1/account/organizations", () => {
  describe("ListAccountOrganizationsQuerySchema", () => {
    it("rejects a search shorter than two characters", () => {
      const result = ListAccountOrganizationsQuerySchema.safeParse({
        "filter[q]": "a",
      });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].path).toEqual(["filter[q]"]);
    });
  });
});
