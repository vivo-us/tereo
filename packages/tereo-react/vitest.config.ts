import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    dedupe: ["react", "react-dom", "@tanstack/react-query"],
  },
  test: {
    globals: true,
    typecheck: {
      include: ["src/tests/**/*.test-d.ts"],
      tsconfig: "./tsconfig.json",
    },
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
