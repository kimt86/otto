import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { Root } from "./root.tsx";
import { checkAfterReload, dropFreshParam } from "./version.ts";
// 글꼴은 이 앱 안에 둔 것만(바깥 CDN 없음, 셋 다 SIL OFL 1.1 — public/fonts/*-LICENSE.txt, docs/design.md §2.2).
// 셋 다 글자 범위별 조각 woff2 라 화면에 나온 글자의 조각만 받는다.
// Noto Serif KR: 한글 명조(표제·OTTO 문장) · Newsreader: 로마자·숫자 명조(큰 숫자·날짜) · Wanted Sans: 고딕(본문·조작).
import "@fontsource-variable/noto-serif-kr/wght.css";
import "@fontsource-variable/newsreader/opsz.css";
import "wanted-sans/fonts/webfonts/variable/split/WantedSansVariable.css";
// 디자인 토큰·글자 단계·움직임·바탕·부품(design/). 그다음 임시 다리 — 낡은 변수 이름 → 새 토큰, 낡은 전역 규칙과 「상자 없음」 덮개.
// 화면 단위가 다 옮기면 legacy 셋을 지운다(docs/design.md §8).
import "./design/design.css";
import "./design/legacy-vars.css";
import "./design/legacy/legacy.css";
import "./design/legacy/legacy-cover.css";

registerSW({ immediate: true });
// 「업데이트」로 다시 연 주소의 표지(?fresh=)를 지운다(version.ts FRESH_PARAM)
dropFreshParam();
// 「업데이트」로 다시 열었는데 화면 버전이 그대로면 한 번만 스스로 「완전히 새로 받기」(version.ts)
checkAfterReload();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
