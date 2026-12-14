// 힉스필드 크레딧(O-52) — 남은 크레딧과 다음 초기화까지. 「나와 OTTO」 시트 · 설정 「계정·사용량」 · 작업실 사용량 머리가 같은 모델을 쓴다.
// 초기화 때는 core 가 지난 충전에서 셈한 예상이라 늘 「예상」이라고 쓴다. 막대는 Claude 사용량과 같은 뜻(쓴 몫)으로 자란다.
import { useEffect, useState } from "react";
import { api, type HiggsStatus } from "./api.ts";
import { clockText, resetClock, untilText } from "./usage.ts";
import { t as tt, useT } from "./i18n.ts";
import "./higgsfield.css";

/** 쓴 몫이 이만큼이면 인주(사용량의 경고 기준과 같다) */
const WARN = 80;

export interface HiggsModel {
  /** 줄 오른쪽 값: 「1,240 남음 · 5일 뒤 초기화」(폰 한 줄에 들게 큰 단위만) */
  value: string;
  /** 큰 숫자 「1,240」 — 모르면 null */
  left: string | null;
  /** 쓴 몫(%) — 채워진 양을 모르거나 그보다 많이 남았으면(따로 산 크레딧) null, 막대 없음 */
  used: number | null;
  low: boolean;
  /** 「3,000 중 1,760 씀」 */
  spent: string | null;
  /** 「12/20(일) 오후 2:10 초기화 예상 · 5일 22시간 남음」 */
  reset: string;
  /** 「15:40 기준」 + 못 읽은 까닭 */
  note: string;
}

const num = (n: number) => Math.floor(n).toLocaleString("ko-KR");

/** 화면 글(순수). 쓰지 않는 서버이거나 아직 안 왔으면 null — 줄을 그리지 않는다 */
export function higgsModel(s: HiggsStatus | null, now: number): HiggsModel | null {
  if (!s?.available) return null;
  const trouble = s.trouble === "login" ? tt("workshop.higgsTroubleLogin") : s.trouble === "failed" ? tt("workshop.higgsTroubleFailed") : null;
  if (s.credits === null) return { value: s.trouble === "login" ? tt("workshop.higgsNeedLogin") : tt("workshop.higgsNotYet"), left: null, used: null, low: false, spent: null, reset: tt("workshop.higgsResetUnknown"), note: trouble ?? "" };
  const left = num(s.credits);
  const used = s.granted && s.credits <= s.granted ? ((s.granted - s.credits) / s.granted) * 100 : null;
  const until = s.resetAt ? untilText(s.resetAt, now) : null;
  const reset = !s.resetAt ? tt("workshop.higgsResetUnknown") : until ? tt("workshop.higgsResetExpected", { when: String(resetClock(s.resetAt, now)), until }) : tt("workshop.higgsResetOverdue");
  return {
    // 큰 단위만: 「5일 22시간」 → 「5일」(untilText 의 첫 마디)
    value: [tt("workshop.higgsLeft", { left }), until && tt("workshop.higgsResetIn", { unit: until.split(" ")[0]! })].filter(Boolean).join(" · "),
    left,
    used,
    low: used !== null && used >= WARN,
    spent: used === null ? null : tt("workshop.higgsSpent", { granted: num(s.granted!), used: num(s.granted! - Math.floor(s.credits)) }),
    reset,
    note: [s.at ? tt("workshop.higgsAsOf", { at: clockText(s.at, now) }) : null, trouble].filter(Boolean).join(" · "),
  };
}

/** 열려 있는 동안 5분마다·앞으로 나올 때 읽는다(core 도 5분에 한 번만 CLI 를 부른다). 옛 core·실패면 앞 값 그대로 */
export function useHiggsfield(): HiggsStatus | null {
  const [s, setS] = useState<HiggsStatus | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      api
        .higgsfield()
        .then((x) => alive && setS(x))
        .catch(() => {});
    };
    load();
    const timer = setInterval(load, 5 * 60_000);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);
  return s;
}

/** 펼친 자리: 큰 숫자 + 쓴 몫 막대 + 초기화 */
export function HiggsDetail({ m }: { m: HiggsModel }) {
  const t = useT();
  return (
    <div className="higgs">
      {m.left !== null && (
        <p className="higgs__head">
          <span className="t-label">{t("workshop.higgsCreditsLeft")}</span>
          <span className={`higgs__num${m.low ? " t-seal" : ""}`}>{m.left}</span>
        </p>
      )}
      {m.used !== null && (
        <span className="higgs__track" role="progressbar" aria-label={t("workshop.higgsUsedAria")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(m.used)}>
          <span className={`higgs__fill${m.low ? " higgs__fill--seal" : ""}`} style={{ transform: `scaleX(${m.used / 100})` }} />
        </span>
      )}
      {m.spent && <p className="t-caption">{m.spent}</p>}
      <p className="t-caption">{m.reset}</p>
      {m.note && <p className="t-caption higgs__note">{m.note}</p>}
    </div>
  );
}

/** 작업실 사용량 머리의 한 줄 */
export function HiggsLine({ m }: { m: HiggsModel }) {
  const t = useT();
  return (
    <p className="t-caption higgs-line" title={[m.spent, m.reset, m.note].filter(Boolean).join(" · ")}>
      <span className="t-label higgs-line__name">{t("workshop.higgsName")}</span>
      <span className={m.low ? "t-seal" : undefined}>{m.value}</span>
    </p>
  );
}
