import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    typecheck: {
      include: ["src/tests/**/*.test-d.ts"],
      tsconfig: "./tsconfig.json",
    },
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
