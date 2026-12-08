import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import { Root } from "./root.tsx";
import { checkAfterReload, dropFreshParam } from "./version.ts";
// 글꼴은 이 앱 안에 둔 것만(바깥 CDN 없음, 둘 다 SIL OFL 1.1 — public/fonts/*-LICENSE.txt).
// Pretendard: 글자 범위별로 나눈 파일이라 화면에 나온 글자의 조각만 받는다. Gowun Batang: OTTO 말(명조).
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource/gowun-batang/400.css";
import "@fontsource/gowun-batang/700.css";
import "./styles.css";
import "./color-themes.css";
import "./ui/ui.css";
// OTTO 대화 시트·대화 부품 모양(모모 momo.css — U18)
import "./otto.css";
// 뒤 단위(U17·U18·U19…)가 자기 화면의 css 를 여기 더한다.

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
