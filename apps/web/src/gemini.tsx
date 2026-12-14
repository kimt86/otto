// 제미나이 사용량(O-53) — Google 구독의 5시간·주간 한도. 값의 꼴이 Claude 사용량과 같아 같은 모델(usageRing)과 부품을 쓴다.
import { useEffect, useState } from "react";
import { api, type GeminiStatus } from "./api.ts";
import { t as tt, useT } from "./i18n.ts";
import { usageRing, type RingModel } from "./usage.ts";
import "./higgsfield.css";

export interface GeminiModel {
  ring: RingModel;
  /** 「5시간 2% · 7일 1%」 */
  value: string;
  /** 「초기화 12:01 · 일 7:00」(창 차례대로). 한쪽만 알면 「초기화 7일 일 7:00」. 모르면 "" */
  reset: string;
  /** 한 칸이라도 80% 이상 */
  low: boolean;
}

/** 쓰지 않는 서버이거나 아직 안 왔으면 null — 줄을 그리지 않는다 */
export function geminiModel(s: GeminiStatus | null, now: number): GeminiModel | null {
  if (!s?.available) return null;
  // 이번에 못 읽었어도 앞 값은 그대로 두고 기준 시각으로 알린다
  const r = usageRing({ fiveHour: s.fiveHour, noFiveHour: s.noFiveHour, sevenDay: s.sevenDay, at: s.at }, { now, failed: false });
  const clocks = r.windows.filter((w) => w.short);
  const all = clocks.length === r.windows.length;
  const known = r.windows.some((w) => w.percent !== null);
  return {
    ring: s.failed ? { ...r, time: [r.time, tt("workshop.geminiFailed")].filter(Boolean).join(" · ") } : r,
    value: known ? r.windows.map((w) => `${w.label} ${w.text}`).join(" · ") : s.refreshing ? tt("workshop.geminiReading") : tt("workshop.higgsNotYet"),
    reset: clocks.length ? tt("workshop.usageResetsList", { clocks: clocks.map((w) => (all ? w.short! : `${w.label} ${w.short}`)).join(" · ") }) : "",
    low: r.windows.some((w) => w.stage === "warn" || w.stage === "stop"),
  };
}

/** 열려 있는 동안 5분마다 읽는다. core 가 새로 읽는 중이면 6초 뒤 한 번 더 묻는다 */
export function useGemini(): GeminiStatus | null {
  const [s, setS] = useState<GeminiStatus | null>(null);
  useEffect(() => {
    let alive = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      clearTimeout(again);
      api
        .gemini()
        .then((x) => {
          if (!alive) return;
          setS(x);
          if (x.refreshing) again = setTimeout(load, 6_000);
        })
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 5 * 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      clearTimeout(again);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  return s;
}

/** 작업실 사용량 머리의 한 줄(힉스필드 줄과 같은 꼴) */
export function GeminiLine({ m }: { m: GeminiModel }) {
  const t = useT();
  const resets = m.ring.windows.filter((w) => w.resetAt).map((w) => t("workshop.usageWinResetsAt", { label: w.label, when: w.resetAt! }));
  return (
    <p className="t-caption higgs-line" title={[...resets, m.ring.time].filter(Boolean).join(" · ")}>
      <span className="t-label higgs-line__name">{t("workshop.geminiName")}</span>
      <span className={m.low ? "t-seal" : undefined}>{m.value}</span>
      {m.reset && <span>{m.reset}</span>}
    </p>
  );
}
