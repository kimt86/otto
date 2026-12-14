// OTTO 표식 「인주 점」 — docs/design.md §2.5. 꽉 찬 인주 원 하나(도장 한 점). 워드마크는 따옴표 잠금 조합 ❛TT❛(O-36).
// 상태: idle 숨쉼 · typing 점 옆 1px 줄이 커서처럼 깜박 · listening 점 옆 줄이 파형 · thinking 줄이 그려졌다 지워짐
//       · done 점이 한 번 톡 · countdown 점 둘레 고리가 5초 동안 한 바퀴 지워짐.
import type { CSSProperties } from "react";
import { t } from "../i18n.ts";

export type OttoState = "idle" | "typing" | "listening" | "thinking" | "done" | "countdown";

const SAY: Record<OttoState, string> = {
  idle: "OTTO",
  get typing() { return t("common.ottoTyping"); },
  get listening() { return t("common.ottoListening"); },
  get thinking() { return t("common.ottoThinking"); },
  get done() { return t("common.ottoDone"); },
  get countdown() { return t("common.ottoCountdown"); },
};

export function OttoDot({
  state = "idle",
  size = 14,
  label,
  countdownMs = 5000,
  square = false,
}: {
  state?: OttoState;
  size?: number;
  /** 화면 읽기용 이름. 없으면 상태 이름, 빈 글이면 꾸밈 */
  label?: string;
  countdownMs?: number;
  /** 세션에게 말하는 줄: 점이 네모 ■ 로(§5.4) */
  square?: boolean;
}) {
  const name = label ?? SAY[state];
  const style = { "--dot": `${size}px`, "--count": `${countdownMs}ms` } as CSSProperties;
  const withLine = state === "typing" || state === "listening" || state === "thinking";
  return (
    <span
      className={`d-otto${square ? " d-otto--square" : ""}`}
      data-state={state}
      style={style}
      role={name ? "img" : undefined}
      aria-label={name || undefined}
      aria-hidden={name ? undefined : true}
    >
      <span className="d-otto__dot" />
      {state === "countdown" && (
        <svg className="d-otto__ring" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" pathLength="100" />
        </svg>
      )}
      {withLine && (
        <span className="d-otto__line" aria-hidden="true">
          {state === "listening" ? (
            <>
              <i />
              <i />
              <i />
              <i />
              <i />
            </>
          ) : (
            <i />
          )}
        </span>
      )}
    </span>
  );
}

// 잠금 조합 ❛TT❛(O-35·O-36): 워드마크 OTTO 의 두 O 를 여는 따옴표로 그린 것. 원본 docs/brand/otto-lockup-*.svg(158×64 판, 글자는 translate(8 16) 안 0..142×0..40).
// 여기서는 판 여백을 걷어 viewBox 0 0 142 40 으로 딱 맞춘다. 먹(따옴·T)은 currentColor, 닫는 O 는 var(--seal) — 밝은·어두운 테마가 토큰을 따른다.
const QUOTE = "M0 26C0 13 8 4 22 0L25 6C19 8 15.5 10 14 12A14 14 0 1 1 0 26Z";
const T = "M35 0h34v11h-1.6c-.6-4.6-2.6-7-7.4-7.4h-3.5v30.4c0 2.6 1 3.6 4.5 4v2h-18v-2c3.5-.4 4.5-1.4 4.5-4v-30.4h-3.5c-4.8.4-6.8 2.8-7.4 7.4h-1.6z";

/** 워드마크: 따옴표 잠금 조합 ❛TT❛(화면 읽기 이름 「OTTO」). 높이는 CSS(.d-wordmark — 기본 22px, T 의 가는 획이 2px 쯤) */
export function Wordmark() {
  return (
    <svg className="d-wordmark" viewBox="0 0 142 40" role="img" aria-label="OTTO" focusable="false">
      <path fill="currentColor" d={QUOTE} />
      <path fill="currentColor" d={T} />
      <path fill="currentColor" d={T} transform="translate(38 0)" />
      <path className="d-wordmark__seal" d={QUOTE} transform="translate(114 0)" />
    </svg>
  );
}
