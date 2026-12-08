import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

// 플러그인 버전: app.json 의 version + 커밋 + 빌드 시각. hello 에 실어 보내고(OTTO 웹에 보임), dist/version.json 으로도 내보낸다.
// core 는 apps/g2/dist/version.json(마지막으로 만든 설치 파일)과 비교해 오래된 플러그인이면 "다시 설치하세요"를 띄운다.
const git = (cmd: string) => {
  try {
    return execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
};
const manifest = JSON.parse(readFileSync(new URL("./app.json", import.meta.url), "utf8")) as { version: string };
export const BUILD = { version: manifest.version, sha: git("rev-parse --short HEAD") || "dev", dirty: git("status --porcelain").length > 0, builtAt: new Date().toISOString() };

function versionFile(): Plugin {
  return {
    name: "otto-g2-version",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify(BUILD)}\n` });
    },
  };
}

// 폰이 개발 서버에 붙을 수 있게(QR 로컬 테스트) 모든 주소에서 듣는다. 웹앱(5173)과 겹치지 않게 5174.
export default defineConfig({
  define: { __G2_BUILD__: JSON.stringify(BUILD) },
  plugins: [versionFile()],
  server: { host: true, port: 5174 },
  build: { target: "esnext" },
});
