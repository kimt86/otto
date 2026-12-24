import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { globalSetup: ["../test-tmp.mjs"], include: ["**/*.test.ts"], exclude: ["**/node_modules/**"] },
});
