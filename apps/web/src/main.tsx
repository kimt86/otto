import { setOwnerTimeZone } from "@otto/shared/tz";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { Root } from "./root.tsx";
import { rememberSunPlace, startDaylight } from "./ui/daylight.ts";
import { watchSystemTheme } from "./ui/theme.ts";
import { checkAfterReload, dropFreshParam } from "./version.ts";
// 글꼴은 이 앱 안에 둔 것만(바깥 CDN 없음, 셋 다 SIL OFL 1.1 — public/fonts/*-LICENSE.txt, docs/design.md §2.2).
// 셋 다 글자 범위별 조각 woff2 라 화면에 나온 글자의 조각만 받는다.
// Noto Serif KR: 한글 명조(표제·OTTO 문장) · Newsreader: 로마자·숫자 명조(큰 숫자·날짜) · Wanted Sans: 고딕(본문·조작).
import "@fontsource-variable/noto-serif-kr/wght.css";
import "@fontsource-variable/newsreader/opsz.css";
import "wanted-sans/fonts/webfonts/variable/split/WantedSansVariable.css";
// 디자인 토큰·글자 단계·움직임·바탕·부품(design/). 옛 전역 CSS(모모 styles.css 를 옮긴 것)와 옛 변수 다리는 D2-9 에서 지웠다.
import "./design/design.css";
import "./ui/kit.css";

// 주인 시간대(O-51 ②-2a): 지난번 /api/auth/state 로 받아 둔 값(root.tsx 가 otto.tz 에 넣는다)을 첫 그리기 전에 넣는다 — 없으면 기본 Asia/Seoul
try {
  setOwnerTimeZone(localStorage.getItem("otto.tz"));
} catch {
  // 저장소를 못 읽으면 기본 시간대
}
// 「시간 따라」 해 자리를 그 시간대로 써 둔다(다음 첫 그리기의 public/theme.js 가 읽는다)
rememberSunPlace();

registerSW({ immediate: true });
// 앱이 열린 채 시스템 밝은·어두운이 바뀌면 색 전이 없이 한 번에 칠한다(ui/theme.ts holdThemeFlip, J3-5)
watchSystemTheme();
// 「시간 따라」(기본, O-44): 분마다 주인 자리(시간대의 대표 도시, 기본 서울) 해 고도로 종이·먹 토큰을 옮긴다(React 를 거치지 않고 <html> 변수만)
startDaylight();
// 「업데이트」로 다시 연 주소의 표지(?fresh=)를 지운다(version.ts FRESH_PARAM)
dropFreshParam();
// 「업데이트」로 다시 열었는데 화면 버전이 그대로면 한 번만 스스로 「완전히 새로 받기」(version.ts)
checkAfterReload();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
