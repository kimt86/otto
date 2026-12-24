import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vite.config.ts";

export default mergeConfig(base, defineConfig({ test: { globalSetup: ["../../scripts/test-tmp.mjs"] } }));
