// 진행 줄·완료 줄(1차 A+C, 원문 3.4절): 세션에게 말하는 줄 바로 위 caption 한 줄(J1-2 — 띠 바탕·단추 상자 없음).
//   진행 줄: 앞 글자(· ✢ ✳ ✶ ✻ ✽ 를 120ms 마다, reduced-motion 이면 멈춤, 인주) · 동사… · 경과 시간 · 토큰 · 낱말 「멈추기」
//   (키보드 Esc 는 입력 줄에서 그대로 — 글로 적지 않는다)
//   경과 시간: 같은 작업 동안 기준점(live.ts nextAnchor)을 지키고, 그 기준의 초가 바뀌는 때에 맞춰 다시 그려 1초마다 1씩 늘린다(뒤로 가지 않음).
//   대신 보이는 띠(화면을 못 읽을 때·읽었지만 진행 줄이 없는데 세션은 작업 중일 때): 점 · 작업 중… · 마지막 지시 뒤 경과
//   — 모양이 다르고 마우스를 올리면 까닭.
//   완료 줄: 흐리게 `✻ Baked · 55초` (6초 — use-live.ts).
// 장비에서 온 글(동사·토큰)은 React 글자(textContent)로만 넣는다 — HTML 로 넣지 않는다.
import { useEffect, useRef, useState } from "react";
import type { LiveState } from "../api.ts";
import { WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { bandText, doneText, fallbackTitle, nextAnchor, SPIN_GLYPHS, SPIN_MS, type Band, type ElapsedAnchor } from "./live.ts";

function reducedMotion(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 돌아가는 앞 글자 */
function Spinner() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    const t = setInterval(() => setI((n) => (n + 1) % SPIN_GLYPHS.length), SPIN_MS);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="ccs-live__glyph" aria-hidden="true">
      {SPIN_GLYPHS[i]}
    </span>
  );
}

/** 기준점의 초가 바뀌는 때(at + k초)마다 다시 그린다 — 아무 때나 1초 간격이면 경계 근처에서 0·2씩 걸을 수 있어서 */
function useAnchorTick(a: ElapsedAnchor | null): void {
  const [, setN] = useState(0);
  const at = a?.at;
  useEffect(() => {
    if (at === undefined) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const into = (((Date.now() - at) % 1000) + 1000) % 1000;
      t = setTimeout(() => {
        setN((n) => n + 1);
        arm();
      }, 1000 - into + 15);
    };
    arm();
    return () => clearTimeout(t);
  }, [at]);
}

export function LiveBand({ band, canStop, stopping, onStop }: { band: Band; canStop: boolean; stopping: boolean; onStop: () => void }) {
  // 같은 작업 동안 기준점을 지킨다(새 응답마다 옮기지 않음 — nextAnchor). 같은 입력이면 같은 값이라 두 번 그려도 된다
  const t = useT();
  const anchor = useRef<ElapsedAnchor | null>(null);
  anchor.current = nextAnchor(anchor.current, band);
  useAnchorTick(anchor.current);
  const bt = bandText(band, Date.now(), anchor.current);
  const fallback = band.kind === "fallback";
  return (
    <div className={`ccs-live${fallback ? " ccs-live--fallback" : ""}`} role="status" title={fallback ? fallbackTitle(band) : undefined} data-live={band.kind} data-source={fallback ? band.source : undefined}>
      {fallback ? <span className="ccs-live__pulse" aria-hidden="true" /> : <Spinner />}
      <span className="ccs-live__text">
        <span className="ccs-live__verb">{bt.main}</span>
        {bt.elapsed && <span className="ccs-live__elapsed">{bt.elapsed}</span>}
        {bt.tokens && <span className="ccs-live__tokens">· {bt.tokens}</span>}
      </span>
      {canStop && (
        <span className="ccs-live__stop">
          <WordLink label={stopping ? t("session.liveBandStopping") : t("session.liveBandStop")} ariaLabel={t("session.liveBandStopAria")} onClick={onStop} disabled={stopping} />
        </span>
      )}
    </div>
  );
}

export function DoneLine({ done }: { done: NonNullable<LiveState["done"]> }) {
  const t = useT();
  return (
    <p className="ccs-live-done" role="status" title={done.at ? t("session.liveBandDoneAt", { at: done.at }) : undefined}>
      {doneText(done)}
    </p>
  );
}
