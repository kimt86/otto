import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { globalSetup: ["../../scripts/test-tmp.mjs"], include: ["src/**/*.test.ts"], setupFiles: ["src/test-setup.ts"] },
});
