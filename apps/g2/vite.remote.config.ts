// 서버 판 빌드(0.4.0~ 껍데기용): main.ts 를 한 파일 모듈(dist-remote/app.js)로 + 설명(remote.json: 판·sha256·바이트).
// core 가 /g2/app/* 로 내준다(페어링한 기기만). SDK 는 넣지 않고 껍데기 것을 쓴다(src/sdk-shim.ts).
//   pnpm --filter @otto/g2 run build:remote
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { BUILD } from "./vite.config.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "dist-remote");

function remoteMeta(): Plugin {
  return {
    name: "otto-g2-remote-meta",
    closeBundle() {
      const code = readFileSync(path.join(OUT, "app.js"));
      const meta = { ...BUILD, sha256: createHash("sha256").update(code).digest("hex"), bytes: code.length };
      writeFileSync(path.join(OUT, "remote.json"), `${JSON.stringify(meta)}\n`);
    },
  };
}

export default defineConfig({
  define: { __G2_BUILD__: JSON.stringify(BUILD) },
  resolve: { alias: { "@evenrealities/even_hub_sdk": path.join(here, "src/sdk-shim.ts") } },
  plugins: [remoteMeta()],
  build: {
    target: "esnext",
    outDir: OUT,
    emptyOutDir: true,
    // lib 모드는 es 출력을 줄이지 않아(307KB) 일반 빌드에 진입점만 main.ts 로
    rollupOptions: { input: path.join(here, "src/main.ts"), output: { format: "es", entryFileNames: "app.js", inlineDynamicImports: true } },
    minify: true,
  },
});
