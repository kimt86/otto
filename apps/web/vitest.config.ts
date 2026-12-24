import { defineConfig } from "vitest/config";

export default defineConfig({
  // 빌드 때 vite.config.ts 가 넣는 값(version.ts 가 읽는다)의 시험용 값
  define: { __APP_BUILD__: JSON.stringify({ sha: "test", dirty: false, builtAt: "2026-12-08T00:00:00.000Z" }) },
  test: { globalSetup: ["../../scripts/test-tmp.mjs"], include: ["src/**/*.test.{ts,tsx}"], testTimeout: 15_000 },
});
