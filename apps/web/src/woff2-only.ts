// 빌드 설정(vite.config.ts)에서 쓰는 Vite 플러그인 — 앱 번들에는 들어가지 않는다.
// @fontsource 글꼴 CSS 는 조각마다 `url(…woff2) format('woff2'), url(…woff) format('woff')` 두 벌을 적어 둬서 Vite 가 옛 woff 도 함께 낸다
// (S1 빌드: dist 17.4MB 중 woff 376개·6.9MB — 요즘 브라우저는 woff2 만 받는다). CSS 를 읽을 때 woff 대체 줄을 지워 woff2 만 내게 한다.
import type { Plugin } from "vite";

/** `, url(….woff) format('woff')` 를 지운다(woff2 는 그대로) */
export const stripWoff = (css: string) => css.replace(/,\s*url\(\s*(['"]?)[^)'"]*\.woff\1\s*\)\s*format\((['"])woff\2\)/g, "");

export function woff2Only(): Plugin {
  return {
    name: "otto-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]@fontsource[\\/].+\.css(\?.*)?$/.test(id)) return null;
      return { code: stripWoff(code), map: null };
    },
  };
}
