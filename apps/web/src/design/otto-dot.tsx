// OTTO 표식 「인주 점」 — docs/design.md §2.5. 꽉 찬 인주 원 하나(도장 한 점). 워드마크는 명조 대문자 OTTO.
// 상태: idle 숨쉼 · typing 점 옆 1px 줄이 커서처럼 깜박 · listening 점 옆 줄이 파형 · thinking 줄이 그려졌다 지워짐
//       · done 점이 한 번 톡 · countdown 점 둘레 고리가 5초 동안 한 바퀴 지워짐.
import type { CSSProperties } from "react";

export type OttoState = "idle" | "typing" | "listening" | "thinking" | "done" | "countdown";

const SAY: Record<OttoState, string> = {
  idle: "OTTO",
  typing: "OTTO · 적는 중",
  listening: "OTTO · 듣는 중",
  thinking: "OTTO · 생각하는 중",
  done: "OTTO · 끝남",
  countdown: "OTTO · 곧 보냄",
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

/** 워드마크: 명조 대문자 OTTO, 자간 +0.12em. dot 이면 앞에 인주 점 */
export function Wordmark({ dot = true }: { dot?: boolean }) {
  return (
    <span className="d-wordmark">
      {dot && <span className="d-wordmark__dot" aria-hidden="true" />}
      OTTO
    </span>
  );
}
