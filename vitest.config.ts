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
  },
});
