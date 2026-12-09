import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests: pure domain logic, no database. Integration tests use vitest.integration.config.ts.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "src/**/*.test.ts"],
    passWithNoTests: true,
    // Several tests generate a whole synthetic network (180 days, 12 facilities) in memory, which
    // takes a few seconds and more on shared CI runners.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "src/**/*.tsx"],
      reporter: ["text", "json-summary", "html"],
    },
  },
});
