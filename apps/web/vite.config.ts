import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { woff2Only } from "./src/woff2-only.ts";

// 빌드 버전: 커밋 + 빌드 시각. 화면에 넣고(__APP_BUILD__), 같은 값을 dist/version.json 으로도 내보낸다.
// 앱은 서버의 version.json 과 자기 값을 비교해 다르면 "업데이트" 를 띄운다(version.ts).
const git = (cmd: string) => {
  try {
    return execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
};
const BUILD = { sha: git("rev-parse --short HEAD") || "dev", dirty: git("status --porcelain").length > 0, builtAt: new Date().toISOString() };

function versionFile(): Plugin {
  return {
    name: "otto-version",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: `${JSON.stringify(BUILD)}\n` });
    },
  };
}

export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
  // 글꼴은 woff2 만 낸다(woff2Only — @fontsource 의 옛 woff 대체 파일을 빼서 dist 17.4MB → 10.5MB, 리디자인 S2c).
  // 글꼴 조각은 작아도 파일로(data: 로 CSS 에 넣으면 CSP font-src 'self' 에 막힌다 — 계획.md 서버 계약 9)
  build: { assetsInlineLimit: (file) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined) },
  plugins: [
    woff2Only(),
    react(),
    versionFile(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon-180.png", "icons/icon.svg", "icons/favicon-32.png", "icons/favicon-16.png", "icons/badge-96.png"],
      manifest: {
        name: "OTTO",
        short_name: "OTTO",
        description: "1인 전용 라이프 비서",
        lang: "ko",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#E6E7E2",
        theme_color: "#E6E7E2",
        // 아이콘 주소 끝 ?v=: 11-09 로고를 바꿨는데 주소가 같아 설치된 앱이 옛 아이콘을 계속 썼다(11-14 사용자 「웹앱 아이콘은 최신 아이콘으로 안 바꾸니?」).
        // 그림을 바꾸면 이 값도 바꾼다(index.html 의 apple-touch-icon·icon, public/push-sw.js 의 icon·badge 도 같이).
        // 그림 원본은 docs/brand/(O-35 「여는 따옴」), PNG 는 python3 docs/brand/render.py 로 굽는다.
        icons: [
          { src: "/icons/icon-192.png?v=20261211", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png?v=20261211", sizes: "512x512", type: "image/png" },
          // 마스크 아이콘은 따로(O-35): 표식이 가운데 60% 안이라 안드로이드 원형 자르기(안전 영역 지름 80%)에 잘리지 않는다
          { src: "/icons/icon-maskable-512.png?v=20261211", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        // 홈 화면 아이콘 길게 누르기 바로가기 — OTTO 다섯 탭 가운데 네 개(모모의 나날로그 바로가기는 O-15 로 없어짐)
        shortcuts: [
          { name: "오늘", url: "/#/today", icons: [{ src: "/icons/icon-192.png?v=20261211", sizes: "192x192", type: "image/png" }] },
          { name: "계획", url: "/#/plan", icons: [{ src: "/icons/icon-192.png?v=20261211", sizes: "192x192", type: "image/png" }] },
          { name: "기록", url: "/#/records", icons: [{ src: "/icons/icon-192.png?v=20261211", sizes: "192x192", type: "image/png" }] },
          { name: "작업실", url: "/#/workshop", icons: [{ src: "/icons/icon-192.png?v=20261211", sizes: "192x192", type: "image/png" }] },
        ],
      },
      workbox: {
        // 웹 푸시 수신·알림 클릭 처리 (public/push-sw.js)
        importScripts: ["/push-sw.js"],
        // 배포본의 첫 묶음은 1.5MB 지만 시험(NODE_ENV=test)은 react 를 개발판으로 묶어 2MiB(기본 한도)를 넘는다(O-120)
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // API·SSE 는 절대 캐시하지 않는다. 앱 껍데기만 오프라인 캐시.
        navigateFallback: "/index.html",
        // ?fresh= 는 「업데이트」 뒤 다시 열기 — 캐시의 옛 index.html 말고 서버에서(version.ts FRESH_PARAM, 11-12 「2번 눌러야 적용」)
        // /v/ 는 파일 탭 열쇠 보기(O-24 — core 가 내는 격리된 HTML). 앱 껍데기로 바꿔 내면 안 된다
        navigateFallbackDenylist: [/^\/api\//, /^\/cdn-cgi\//, /^\/v\//, /[?&]fresh=/],
        // 글꼴 조각(이름에 해시가 붙은 /assets/*.woff2)은 처음 받을 때 담아 두고 다시 쓴다. 미리 다 받지는 않는다(조각이 많다).
        runtimeCaching: [
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/assets\/.+\.woff2?$/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "fonts", expiration: { maxEntries: 300, maxAgeSeconds: 60 * 60 * 24 * 365 } },
          },
        ],
      },
    }),
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:8800", changeOrigin: false } },
  },
});
