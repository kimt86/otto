// 돌아보기 — 전체 화면 지면(#/plan/review/<week|month>/<시작일>, docs/design.md §5.2). 자료는 review-api.ts.
// 네 걸음(위에 4칸 눈금): ① 한 것(OTTO 초안을 편지처럼, 고칠 수 있음) ② 못 이룬 목표마다 「이어가기 · 줄이기 · 내려놓기」(OTTO 권함에 점선 밑줄)
//   ③ 다음 목표(이어가기·줄이기로 놓인 것, 안 닿은 것 한 마디, 달이면 보관 권함) ④ 알게 된 것(누르면 「기억함」). 끝에 주 단추 「이대로 닫기」.
// 중간 보기(review.early — 기간 마지막 날 전)면 고르기·기억·닫기 없이 낱말이 흐리게 놓이고 「N일 남았어요」 한 마디.
// 몸(ReviewBody)은 상태 없는 부품 — 시험은 정적 그림 + reviewActions 로 본다.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Button, Field, Icon, Lead, OttoDot, WordLink, WordLinks } from "../design/index.ts";
import { language, t, useT } from "../i18n.ts";
import { dayWord } from "./altitude.ts";
import { monthWord, PLAN_HASH, reviewHash } from "./plan-model.ts";
import { reviewApi, type Choice, type MissedGoal, type PendingReview, type Review, type ReviewApi, type ReviewLevel } from "./review-api.ts";
import "./plan.css";

export const CHOICE_TEXT: Record<Choice, string> = {
  get carry() {
    return t("plan.choiceCarry");
  },
  get shrink() {
    return t("plan.choiceShrink");
  },
  get drop() {
    return t("plan.letGo");
  },
};
const CHOICE_DONE: Record<Choice, string> = {
  get carry() {
    return t("plan.choseCarry");
  },
  get shrink() {
    return t("plan.choseShrink");
  },
  get drop() {
    return t("plan.dropped");
  },
};
const LEVEL_WORD: Record<ReviewLevel, string> = {
  get week() {
    return t("plan.weekWord");
  },
  get month() {
    return t("plan.monthWord");
  },
};
/** 네 걸음 이름(지금 언어로) */
export const reviewSteps = (): readonly string[] => [t("plan.stepDone"), t("plan.stepMissed"), t("plan.stepNext"), t("plan.stepLearned")];

/** 중간 보기인가 — 응답 맨 위 칸 먼저, 없으면 초안 칸 */
export const isEarly = (r: Review): boolean => r.status !== "done" && (r.early ?? r.draft.early ?? false);
/** 보관한 프로젝트 id(누른 뒤 「보관했어요」) */
export type ArchivedMap = Record<string, true>;
/** 줄이기 입력 칸 상태: 목표 id → 입력 글(칸이 열려 있으면 키가 있음) */
export type ShrinkMap = Record<string, string>;

/** 줄인 값 읽기: 1 이상 정수이고 지금 목표보다 작아야 함. 아니면 null */
export function parseShrink(text: string, goal: Pick<MissedGoal, "target">): number | null {
  const n = Number(text.trim());
  if (text.trim() === "" || !Number.isInteger(n) || n < 1) return null;
  if (goal.target !== null && n >= goal.target) return null;
  return n;
}

/** 편지에 놓을 글: 내가 고친 글(note)이 있으면 그것, 없으면 OTTO 가 쓰는 편지(letterOf) */
export const letterText = (r: Review, note: string, today?: string): string => (note.trim() ? note : letterOf(r, today));

/** 받침(끝 글자): 끝 괄호 덧말은 떼고 본다. 숫자는 읽는 소리로(1·3·6·7·8·0 받침 있음), 그 밖(로마자 등)은 없음 */
export function endsWithBatchim(text: string): boolean {
  const t = text.trim().replace(/\s*\([^)]*\)$/, "").replace(/[」』"'.!?\s]+$/, "");
  const ch = t.charCodeAt(t.length - 1);
  if (ch >= 0xac00 && ch <= 0xd7a3) return (ch - 0xac00) % 28 !== 0;
  const c = t[t.length - 1] ?? "";
  if (/[0-9]/.test(c)) return "013678".includes(c);
  return false;
}
// ── 편지의 한국어 문법(받침 따라 붙는 말·고유어 셈) — 일부러 한국어. 영어는 아래 *En 짝을 쓴다 ──
const topic = (w: string) => (endsWithBatchim(w) ? "은" : "는"); // i18n-ignore
const object = (w: string) => (endsWithBatchim(w) ? "을" : "를"); // i18n-ignore

const NATIVE = ["", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"]; // i18n-ignore
/** 세는 말 앞 꼴(한 번 · 두 편 · 세 장) */
const NATIVE_MOD = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"]; // i18n-ignore
const COUNTERS = new Set(["번", "편", "개", "권", "장", "끼", "곳", "명"]); // i18n-ignore
/** 남은·모자란 양: 세는 말이면 「두 번」, 잰 단위면 「12.5km」, 없으면 고유어(열까지) */
const amountKo = (n: number, unit: string): string => {
  const v = Math.round(n * 10) / 10;
  const small = Number.isInteger(v) && v >= 1 && v <= 10;
  if (unit && COUNTERS.has(unit)) return small ? `${NATIVE_MOD[v]} ${unit}` : `${v.toLocaleString("ko-KR")}${unit}`;
  if (unit) return `${v.toLocaleString("ko-KR")}${unit}`;
  return small ? NATIVE[v]! : `${v}개`; // i18n-ignore
};
/** 영어 양: 「2 runs」 대신 단위를 그대로 붙인다(「12.5 km」 · 「2」) */
const amountEn = (n: number, unit: string): string => {
  const v = (Math.round(n * 10) / 10).toLocaleString("en-US");
  return unit ? `${v} ${unit}` : v;
};
const amount = (n: number, unit: string): string => (language() === "ko" ? amountKo(n, unit) : amountEn(n, unit));
/** 「A」, 「B」와 「C」 — 마지막 둘은 와/과로 잇는다 */
const joinAndKo = (xs: string[]): string => {
  if (xs.length < 2) return xs.join("");
  const head = xs.slice(0, -1);
  const prev = head[head.length - 1]!;
  return `${head.join(", ")}${endsWithBatchim(prev.replace(/[「」]/g, "")) ? "과" : "와"} ${xs[xs.length - 1]}`; // i18n-ignore
};
/** “A”, “B” and “C” */
const joinAndEn = (xs: string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ${t("plan.and")} ${xs[xs.length - 1]}`);
/** 편지 속 목표 이름: 한국어는 「목표」+은/는, 영어는 “goal” */
const quoteTopic = (s: string): string => (language() === "ko" ? `「${s}」${topic(s)}` : `“${s}”`);
type DoneGoal = Review["draft"]["done"]["goals"][number];

/** 진척 글 「3/4」 · 「12.4/50km」 · 「12,000/300,000원」 읽기. 「끝냄」·「?/2」처럼 못 읽으면 null */
export function parseProgress(text: string): { current: number; target: number; unit: string } | null {
  const m = /^\s*([\d.,]+)\s*\/\s*([\d.,]+)\s*(\S*)\s*$/.exec(text);
  if (!m) return null;
  const current = Number(m[1]!.replace(/,/g, ""));
  const target = Number(m[2]!.replace(/,/g, ""));
  return Number.isFinite(current) && Number.isFinite(target) ? { current, target, unit: m[3] ?? "" } : null;
}

/** 정말 이룬 목표인가: 센 값이 있으면 목표값 이상일 때만(「2/3」은 손으로 끝냄을 눌렀어도 이룬 것이 아님).
 *  못 읽는 진척(체크 목표 「끝냄」)과 「원」 목표(쓰는 돈 상한 — 목표값 이하가 이룸일 수 있다)는 core 판단을 믿는다 */
export function reachedGoal(g: Pick<DoneGoal, "progress">): boolean {
  const p = parseProgress(g.progress);
  if (!p || p.unit === "원") return true; // i18n-ignore — core 진척 글의 단위 값
  return p.current >= p.target;
}

/** 못 미친 채 끝낸 목표의 모자란 양 단위: 진척 글 단위(km·시간), 없으면 목표 글의 세는 말(「러닝 3번」 → 번) */
const shortUnit = (g: DoneGoal, p: { target: number; unit: string }): string => {
  if (p.unit) return p.unit;
  const m = new RegExp(`${p.target}\\s*([${[...COUNTERS].join("")}])`).exec(g.text);
  return m?.[1] ?? "";
};

/** 낫표 안이 이 글자 수 이하면 「…」+조사 전체를 한 덩어리로(폰 lead 한 줄 ≈ 18자라 넘치지 않는다) */
const GLUE_WHOLE = 14;

/** 낫표 묶음 + 조사를 줄바꿈 없는 덩어리로 가른다 — 「책 한 권 끝내기」 뒤에서 줄이 바뀌어 다음 줄이 「를」로 시작하지 않게.
 *  낫표 안이 짧으면(GLUE_WHOLE 이하) 「…」+조사 전체, 길면 낫표 안 마지막 낱말 + 」 + 조사만 묶어 좁은 폭에서도 넘치지 않는다.
 *  덩어리(glue)는 화면에서 white-space: nowrap span 이 된다.
 *  (U+2060 WORD JOINER 는 Chrome 의 keep-all 에서 」 뒤 끊김을 막지 못했다 — 2026-12-09 390px 스크린샷) */
export function glueParticles(text: string): { text: string; glue: boolean }[] {
  const out: { text: string; glue: boolean }[] = [];
  const re = /「([^」]*)」[가-힣]+/g;
  let at = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const inner = m[1]!;
    const cut = inner.length <= GLUE_WHOLE ? m.index : m.index + 1 + inner.lastIndexOf(" ") + 1;
    if (cut > at) out.push({ text: text.slice(at, cut), glue: false });
    out.push({ text: text.slice(cut, m.index + m[0].length), glue: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), glue: false });
  return out;
}

/** 편지에 못 이룬 목표를 몇 개까지 문장으로 쓰나(나머지는 ② 장에) */
const LETTER_MISSED = 3;

/** 오늘(브라우저 날짜) YYYY-MM-DD */
const localToday = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const addDaysIso = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 그 기간을 부르는 말: 「이번 주」 · 「지난 주」 · 그보다 앞이면 「그 주」(달도 같게) */
export function periodWord(r: Pick<Review, "level" | "periodStart" | "periodEnd">, today: string = localToday()): string {
  const w = LEVEL_WORD[r.level];
  if (today >= r.periodStart && today <= r.periodEnd) return t("plan.periodThis", { w });
  if (today > r.periodEnd) {
    const prevEnd = r.level === "week" ? addDaysIso(today, -7) : addDaysIso(`${today.slice(0, 8)}01`, -1);
    if (r.periodEnd >= (r.level === "week" ? addDaysIso(prevEnd, -6) : `${prevEnd.slice(0, 8)}01`) && r.periodStart <= prevEnd) return t("plan.periodLast", { w });
    return t("plan.periodThat", { w });
  }
  return t("plan.periodThis", { w });
}

/** OTTO 가 쓰는 편지(규칙 글 — 모델 없음). 쌍점 나열·「0개」 없이 문장으로: 남은 날 → 이룬 것 → 못 이룬 것(남은·모자란 양) → 맺음.
 *  끝낸 할 일·기록 수는 편지 아래 caption 줄에만 둔다(같은 숫자를 두 번 말하지 않게) */
export function letterOf(r: Review, today?: string): string {
  const d = r.draft;
  const early = isEarly(r);
  const daysLeft = r.daysLeft ?? d.daysLeft ?? 0;
  const word = periodWord(r, today);
  const paras: string[] = [];
  const head: string[] = [];
  const ko = language() === "ko";
  if (early) head.push(t("plan.letterDaysLeft", { days: dayWord(daysLeft) }));
  // 이룬 목표는 센 값이 목표값 이상인 것만 — 표의 솔색(이룸)과 같은 조건(reachedGoal)
  const reached = d.done.goals.filter(reachedGoal);
  const won = reached.map((g) => (ko ? `「${g.text}」` : `“${g.text}”`));
  if (won.length) {
    const last = reached[reached.length - 1]!.text;
    head.push(t("plan.letterWon", { list: ko ? `${joinAndKo(won)}${object(last)}` : joinAndEn(won) }));
  }
  if (head.length) paras.push(head.join(" "));
  // 끝냄으로 두었지만 목표값에 못 미친 것 — 이뤘다고 하지 않고 모자란 양을 말한다
  const short = d.done.goals.flatMap((g) => {
    const p = reachedGoal(g) ? null : parseProgress(g.progress);
    return p ? [t("plan.letterEndedShort", { q: quoteTopic(g.text), amount: amount(p.target - p.current, shortUnit(g, p)) })] : [];
  });
  const miss = d.missed.slice(0, LETTER_MISSED).map((m) => {
    const q = quoteTopic(m.text);
    if (m.decided) return m.decided.choice === "carry" ? t("plan.letterCarry", { q }) : m.decided.choice === "shrink" ? t("plan.letterShrink", { q }) : t("plan.letterDropped", { q });
    if (!m.measurable || m.current === null || m.target === null) return early ? t("plan.letterNotYet", { q }) : t("plan.letterUnfinished", { q });
    const gap = m.target - m.current;
    if (gap <= 0) return t("plan.letterOver", { q });
    return early ? t("plan.letterToGo", { q, amount: amount(gap, m.unit ?? "") }) : t("plan.letterFellShort", { q, amount: amount(gap, m.unit ?? "") });
  });
  const more = d.missed.length - LETTER_MISSED;
  // i18n-ignore — 「나머지 둘은」: 고유어 셈 + 받침 따라 붙는 말(영어는 숫자)
  if (more > 0) miss.push(t("plan.letterMore", { rest: ko ? `${NATIVE[more] ?? `${more}개`}${endsWithBatchim(NATIVE[more] ?? "개") ? "은" : "는"}` : String(more) }));
  if (short.length || miss.length) paras.push([...short, ...miss].join(" "));
  if (!paras.length) return d.done.todos > 0 || d.done.records.length > 0 ? t("plan.letterNoGoalsButWork", { word }) : t("plan.letterNothing", { word });
  if (early) paras.push(r.level === "week" ? t("plan.letterLaterWeek") : t("plan.letterLaterMonth"));
  else if (r.status !== "done" && d.missed.some((m) => !m.decided)) paras.push(d.missed.length > 1 ? t("plan.letterDecideEach") : t("plan.letterDecideOne"));
  return paras.join("\n");
}

/** 편지 머리 한 줄: 「12월 둘째 주에게」. 그 달 1일이 든 주가 첫째 주 — 11.30–12.6 은 12월 첫째 주 */
export function letterTo(r: Review): string {
  if (r.level === "month") return t("plan.toMonth", { month: monthLong(Number(r.periodStart.slice(5, 7))) });
  const end = addDaysIso(r.periodStart, 6);
  // 주 안에 다음 달 1일이 들면 그 달의 첫째 주
  if (end.slice(5, 7) !== r.periodStart.slice(5, 7)) return t("plan.toWeek", { month: monthLong(Number(end.slice(5, 7))), nth: nthWord(0) });
  const m = Number(r.periodStart.slice(5, 7));
  // 주는 월~일. 그 달 1일의 요일(월 = 0)
  const first = (new Date(`${r.periodStart.slice(0, 8)}01T00:00:00Z`).getUTCDay() + 6) % 7;
  const nth = Math.floor((Number(r.periodStart.slice(8, 10)) - 1 + first) / 7);
  return t("plan.toWeek", { month: monthLong(m), nth: nthWord(nth) });
}
/** 달 이름(편지 머리 — 영어는 긴 이름 「December」) */
const monthLong = (m: number): string => t("plan.monthsLong").split(",")[m - 1] ?? monthWord(m);
/** 몇째(0 = 첫째) */
const nthWord = (i: number): string => t("plan.nths").split(",")[i] ?? String(i + 1);

const md = (d: string) => `${Number(d.slice(5, 7))}.${Number(d.slice(8, 10))}`;

export interface ReviewActions {
  /** 이어가기·내려놓기 — 바로 API */
  choose(goal: MissedGoal, choice: "carry" | "drop"): Promise<void>;
  /** 줄이기 칸 열기(기본값 = 권하는 줄인 값) */
  openShrink(goal: MissedGoal): void;
  setShrink(goalId: string, text: string): void;
  /** 줄이기 확인 — 줄인 값 읽은 뒤 API */
  shrink(goal: MissedGoal): Promise<void>;
  saveLearning(key: string): Promise<void>;
  setNote(text: string): void;
  finish(): Promise<void>;
  /** 보관 권함 줄의 「보관」 — 프로젝트 보관 API 한 번 */
  archive(projectId: string): Promise<void>;
}

export function reviewActions(
  api: Pick<ReviewApi, "decide" | "saveLearning" | "finish" | "archiveProject">,
  o: {
    get: () => { review: Review | null; shrink: ShrinkMap; note: string; archived?: ArchivedMap };
    setReview: (r: Review) => void;
    setArchived?: (m: ArchivedMap) => void;
    setShrink: (m: ShrinkMap) => void;
    setNote: (t: string) => void;
    setBusy: (b: boolean) => void;
    onError: (e: unknown) => void;
  },
): ReviewActions {
  const run = async (f: (r: Review) => Promise<{ review: Review }>) => {
    const r = o.get().review;
    if (!r || r.status === "done" || isEarly(r)) return;
    o.setBusy(true);
    try {
      o.setReview((await f(r)).review);
    } catch (e) {
      o.onError(e);
    } finally {
      o.setBusy(false);
    }
  };
  const closeShrink = (id: string) => {
    const rest = { ...o.get().shrink };
    delete rest[id];
    o.setShrink(rest);
  };
  return {
    choose: (g, choice) =>
      run(async (r) => {
        const out = await api.decide(r.id, g.id, choice);
        closeShrink(g.id);
        return out;
      }),
    openShrink: (g) => o.setShrink({ ...o.get().shrink, [g.id]: g.shrinkTo !== null ? String(g.shrinkTo) : "" }),
    setShrink: (id, text) => o.setShrink({ ...o.get().shrink, [id]: text }),
    shrink: async (g) => {
      const n = parseShrink(o.get().shrink[g.id] ?? "", g);
      if (n === null) return;
      await run(async (r) => {
        const out = await api.decide(r.id, g.id, "shrink", n);
        closeShrink(g.id);
        return out;
      });
    },
    saveLearning: (key) => run((r) => api.saveLearning(r.id, key)),
    setNote: o.setNote,
    finish: () => run((r) => api.finish(r.id, o.get().note.trim() || undefined)),
    // 보관은 돌아보기 상태(중간 보기·끝냄)와 상관없이 — 프로젝트 일
    archive: async (projectId) => {
      const s = o.get();
      if (!s.review || s.archived?.[projectId]) return;
      o.setBusy(true);
      try {
        await api.archiveProject(projectId);
        o.setArchived?.({ ...(o.get().archived ?? {}), [projectId]: true });
      } catch (e) {
        o.onError(e);
      } finally {
        o.setBusy(false);
      }
    },
  };
}

// ── 전체 화면 틀(돌아보기·인터뷰가 같이 쓴다) ─────────────────────────────

/** 전체 화면 지면: 위 한 줄(← 계획 · 가운데 눈금 · 오른쪽 caption) + 본문 + 아래 발 */
export function FullPage({
  label,
  ticks,
  at,
  onTick,
  right,
  children,
  foot,
  center = false,
}: {
  label: string;
  /** 눈금 칸 이름들(4칸 눈금) — 없으면 그리지 않는다 */
  ticks?: readonly string[];
  at?: number;
  onTick?: (i: number) => void;
  right?: React.ReactNode;
  children: React.ReactNode;
  foot?: React.ReactNode;
  /** 본문을 화면 가운데에(인터뷰 질문) */
  center?: boolean;
}) {
  const t = useT();
  const page = (
    <div className="plan-full" role="dialog" aria-modal="true" aria-label={label}>
      <header className="plan-full__top">
        <a className="plan-full__back t-ui" href={PLAN_HASH}>
          <Icon name="back" size={18} />
          {t("plan.plan")}
        </a>
        {!ticks && <span aria-hidden="true" />}
        {ticks && (
          <ol className="plan-ticks" aria-label={t("plan.steps")}>
            {ticks.map((x, i) => (
              <li key={x}>
                <button
                  type="button"
                  className={`plan-ticks__tick${i === at ? " plan-ticks__tick--on" : ""}${at !== undefined && i < at ? " plan-ticks__tick--past" : ""}`}
                  aria-current={i === at ? "step" : undefined}
                  aria-label={`${i + 1}. ${x}`}
                  onClick={() => onTick?.(i)}
                >
                  <i />
                </button>
              </li>
            ))}
          </ol>
        )}
        <span className="plan-full__right t-caption">{right}</span>
      </header>
      <div className={`plan-full__page${center ? " plan-full__page--center" : ""}`}>{children}</div>
      {foot && <footer className="plan-full__foot">{foot}</footer>}
    </div>
  );
  // 본문 단은 view-transition-name 으로 쌓임 맥락이 갈려 데스크 아래에 깔린다 — 문서 맨 위로 띄운다(DOM 없는 시험은 제자리)
  return typeof document === "undefined" ? page : createPortal(page, document.body);
}

// ── 걸음마다 ─────────────────────────────

function Missed({ g, shrink, done, early, busy, act }: { g: MissedGoal; shrink: ShrinkMap; done: boolean; early: boolean; busy: boolean; act: ReviewActions }) {
  const t = useT();
  const open = g.id in shrink && !g.decided && !early;
  return (
    <li className="plan-rv-missed" data-missed={g.id}>
      <p className="t-lead plan-rv-missed__text">{g.text}</p>
      <p className="t-caption plan-rv-missed__progress">{g.why || g.progress}</p>
      {g.decided ? (
        <p className="t-ui plan-rv-missed__decided" data-decided={g.decided.choice}>
          <span className="plan-rv-dot" aria-hidden="true" />
          {CHOICE_DONE[g.decided.choice]}
          {g.decided.target !== undefined ? ` — ${g.decided.target}` : ""}
        </p>
      ) : (
        <WordLinks
          className="plan-rv-choices"
          items={(g.choices.length ? g.choices : early ? (["carry", "shrink", "drop"] as Choice[]) : []).map((c) => ({
            label: CHOICE_TEXT[c],
            suggested: c === g.recommend,
            disabled: done || busy || early,
            ...(c === g.recommend ? { ariaLabel: t("plan.ottoSuggests", { label: CHOICE_TEXT[c] }) } : {}),
            onClick: () => (c === "shrink" ? act.openShrink(g) : void act.choose(g, c)),
          }))}
        />
      )}
      {open && (
        <div className="plan-rv-shrink" data-shrink={g.id}>
          <Field label={t("plan.shrunkValue")} type="number" inputMode="numeric" value={shrink[g.id] ?? ""} onChange={(x) => act.setShrink(g.id, x)} onSubmit={() => void act.shrink(g)} />
          <WordLinks items={[{ label: t("plan.shrinkTo"), seal: true, disabled: busy || parseShrink(shrink[g.id] ?? "", g) === null, onClick: () => void act.shrink(g) }]} />
        </div>
      )}
    </li>
  );
}

export interface ReviewUi {
  step: number;
  /** 편지를 고치는 중 */
  writing: boolean;
}

export interface ReviewBodyProps {
  review: Review | null;
  shrink: ShrinkMap;
  note: string;
  busy?: boolean;
  act: ReviewActions;
  pending?: PendingReview[];
  archived?: ArchivedMap;
  ui?: ReviewUi;
  setUi?: (u: ReviewUi) => void;
  /** 오늘(시험용) — 「이번 주」·「지난 주」를 가른다 */
  today?: string;
}

export function ReviewBody({ review, shrink, note, busy = false, act, pending = [], archived = {}, ui = { step: 0, writing: false }, setUi = () => {}, today = localToday() }: ReviewBodyProps) {
  const t = useT();
  const STEPS = reviewSteps();
  if (!review) return <FullPage label={t("plan.review")} ticks={STEPS}>{null}</FullPage>;
  const d = review.draft;
  const done = review.status === "done";
  const early = isEarly(review);
  const daysLeft = review.daysLeft ?? d.daysLeft ?? 0;
  const word = LEVEL_WORD[review.level];
  const step = Math.max(0, Math.min(3, ui.step));
  const go = (i: number) => setUi({ step: Math.max(0, Math.min(3, i)), writing: false });
  const pword = periodWord(review, today);
  const eyebrow = `${t("plan.rvEyebrow", { word: pword, range: `${md(review.periodStart)} – ${md(review.periodEnd)}` })}${early ? t("plan.rvEarly", { days: dayWord(daysLeft) }) : ""}`;
  const letter = letterText(review, done ? "" : note, today);
  const facts = [...(d.done.todos > 0 ? [t("plan.doneTodos", { count: d.done.todos })] : []), ...d.done.records.map((r) => `${r.label} ${r.count}`)];

  let body: React.ReactNode;
  if (step === 0)
    body = (
      <section className="plan-rv-step" data-step="done" data-sec="done">
        {pending.length > 0 && (
          <WordLinks className="plan-rv-pending" items={pending.map((p) => ({ label: t("plan.finishPending", { w: LEVEL_WORD[p.level] }), href: reviewHash(p.level, p.periodStart) ?? PLAN_HASH, dot: true }))} />
        )}
        <h1 className="t-title plan-rv-title">{STEPS[0]}</h1>
        <article className="plan-letter" data-letter>
          <p className="t-label plan-letter__to">{letterTo(review)}</p>
          {ui.writing && !done ? (
            <Field label={t("plan.editLetter")} hideLabel serif multiline autoFocus value={letter} onChange={(x) => act.setNote(x)} />
          ) : (
            <div className="plan-letter__body">
              {letter.split(/\n+/).map((p, i) => (
                <p key={i} className="t-lead">
                  {glueParticles(p).map((seg, j) =>
                    seg.glue ? (
                      <span key={j} className="plan-letter__glue">
                        {seg.text}
                      </span>
                    ) : (
                      seg.text
                    ),
                  )}
                </p>
              ))}
            </div>
          )}
          <p className="plan-letter__sign t-caption">
            <OttoDot size={8} label="" /> OTTO
          </p>
          {!done && <WordLinks items={[ui.writing ? { label: t("plan.doneEditing"), onClick: () => setUi({ ...ui, writing: false }) } : { label: t("plan.edit"), onClick: () => setUi({ ...ui, writing: true }) }]} />}
        </article>
        {(d.done.goals.length > 0 || facts.length > 0) && (
          <div className="plan-rv-facts">
            {d.done.goals.map((g) => {
              const ok = reachedGoal(g);
              return (
                <p key={g.id} className="t-body plan-rv-fact" data-done-goal={g.id} data-reached={ok ? "" : undefined}>
                  <span className="plan-rv-fact__text">{g.text}</span>
                  <span className={`plan-rv-fact__num${ok ? " plan-rv-fact__num--reached" : ""}`}>{g.progress}</span>
                </p>
              );
            })}
            {facts.length > 0 && <p className="t-caption plan-rv-facts__line">{facts.join(" · ")}</p>}
          </div>
        )}
      </section>
    );
  else if (step === 1)
    body = (
      <section className="plan-rv-step" data-step="missed" data-sec="missed">
        <h1 className="t-title plan-rv-title">{early ? t("plan.stillMissed") : STEPS[1]}</h1>
        {d.missed.length === 0 ? (
          <Lead>{[t("plan.noMissed"), t("plan.allReached", { word: pword })]}</Lead>
        ) : (
          <ul className="plan-rv-list">
            {d.missed.map((g) => (
              <Missed key={g.id} g={g} shrink={shrink} done={done} early={early} busy={busy} act={act} />
            ))}
          </ul>
        )}
        {early && d.missed.length > 0 && <p className="t-caption plan-rv-note">{review.level === "week" ? t("plan.pickLaterWeek") : t("plan.pickLaterMonth")}</p>}
        {!early && !done && d.missed.some((g) => !g.decided) && <p className="t-caption plan-rv-note plan-rv-missed__rec">{t("plan.dottedIsSuggested")}</p>}
      </section>
    );
  else if (step === 2)
    body = (
      <section className="plan-rv-step" data-step="next" data-sec="next">
        <h1 className="t-title plan-rv-title">{t("plan.nextPeriod", { w: word })}</h1>
        {d.next.length > 0 ? (
          <ul className="plan-rv-list">
            {d.next.map((n) => (
              <li key={n.fromId} className="plan-rv-next" data-next={n.fromId}>
                <p className="t-lead">{n.text}</p>
                <p className="t-caption">
                  {CHOICE_TEXT[n.choice]}
                  {n.target !== null ? ` · ${n.target}` : ""}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="t-body t-ink-2 plan-rv-note">{t("plan.nextEmpty")}</p>
        )}
        <WordLinks items={[{ label: t("plan.addNextGoals", { w: word }), href: PLAN_HASH }]} />
        {d.untouched.line && (
          <div className="plan-rv-untouched" data-untouched>
            <Lead>{d.untouched.line}</Lead>
          </div>
        )}
        {review.level === "month" && d.archive.length > 0 && (
          <div className="plan-rv-archive" data-sec="archive">
            <p className="t-label">{t("plan.quietProjects")}</p>
            {d.archive.map((p) => (
              <p key={p.projectId} className="plan-rv-archive__row" data-archive={p.projectId}>
                <span className="t-body">{p.name}</span>
                <span className="t-caption">{t("plan.quietDays", { count: p.quietDays })}</span>
                {archived[p.projectId] ? (
                  <span className="t-caption plan-rv-archive__done" data-archived>
                    {t("plan.archivedShort")}
                  </span>
                ) : (
                  <WordLink label={t("plan.archive")} disabled={busy} onClick={() => void act.archive(p.projectId)} />
                )}
              </p>
            ))}
          </div>
        )}
      </section>
    );
  else
    body = (
      <section className="plan-rv-step" data-step="learnings" data-sec="learnings">
        <h1 className="t-title plan-rv-title">{STEPS[3]}</h1>
        {d.learnings.length === 0 ? (
          <p className="t-body t-ink-2 plan-rv-note">{t("plan.noLearnings", { word: pword })}</p>
        ) : (
          <ul className="plan-rv-list">
            {d.learnings.map((l) => {
              const saved = l.factId !== null || l.key in review.decisions.learnings;
              return (
                <li key={l.key} className="plan-rv-learning" data-learning={l.key}>
                  <button type="button" className="plan-rv-learning__line" disabled={saved || done || early || busy} onClick={() => void act.saveLearning(l.key)} data-save-learning>
                    <span className="t-lead">{l.text}</span>
                    <span className={`t-label plan-rv-learning__state${saved ? " plan-rv-learning__state--saved" : ""}`} data-saved={saved ? "" : undefined}>
                      {saved ? t("plan.remembered") : early || done ? "" : t("plan.remember")}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {done && (
          <div data-finished>
            <Lead>{[t("plan.reviewFinished"), review.note ? t("plan.leftNote", { note: review.note }) : undefined]}</Lead>
          </div>
        )}
      </section>
    );

  const foot = (
    <>
      {step > 0 ? <WordLink label={`← ${STEPS[step - 1]}`} onClick={() => go(step - 1)} /> : <span />}
      {step < 3 ? (
        <WordLink label={`${STEPS[step + 1]} →`} onClick={() => go(step + 1)} />
      ) : done ? (
        <WordLink label={t("plan.seePlan")} href={PLAN_HASH} />
      ) : early ? (
        <WordLink label={t("plan.toPlan")} href={PLAN_HASH} />
      ) : (
        <span data-finish>
          <Button busy={busy} onClick={() => void act.finish()}>
            {t("plan.closeAsIs")}
          </Button>
        </span>
      )}
    </>
  );
  return (
    <FullPage label={t("plan.review")} ticks={STEPS} at={step} onTick={go} right={`${step + 1} / 4`} foot={foot}>
      <div className="plan-rv" data-review={review.level} data-status={review.status} style={{ "--step": step } as CSSProperties}>
        <p className="t-label plan-rv__eyebrow">{eyebrow}</p>
        <div className="plan-rv__step" key={step}>
          {body}
        </div>
      </div>
    </FullPage>
  );
}

export function ReviewScreen({ level, date, onError = () => {}, api = reviewApi }: { level: ReviewLevel; date?: string; onError?: (e: unknown) => void; api?: ReviewApi }) {
  const [review, setReview] = useState<Review | null>(null);
  const [shrink, setShrink] = useState<ShrinkMap>({});
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingReview[]>([]);
  const [archived, setArchived] = useState<ArchivedMap>({});
  const [ui, setUi] = useState<ReviewUi>({ step: 0, writing: false });
  const err = useRef(onError);
  err.current = onError;
  const state = useRef({ review, shrink, note, archived });
  state.current = { review, shrink, note, archived };
  const act = useMemo(
    () =>
      reviewActions(api, {
        get: () => state.current,
        setReview: (r) => {
          state.current = { ...state.current, review: r };
          setReview(r);
        },
        setShrink: (m) => {
          state.current = { ...state.current, shrink: m };
          setShrink(m);
        },
        setNote: (t) => {
          state.current = { ...state.current, note: t };
          setNote(t);
        },
        setArchived: (m) => {
          state.current = { ...state.current, archived: m };
          setArchived(m);
        },
        setBusy,
        onError: (e) => err.current(e),
      }),
    [api],
  );
  useEffect(() => {
    let live = true;
    setReview(null);
    setPending([]);
    setUi({ step: 0, writing: false });
    api
      .open(level, date)
      .then((r) => {
        if (!live) return;
        setReview(r.review);
        setNote(r.review.note);
        setPending(r.pending ?? []);
      })
      .catch((e) => err.current(e));
    return () => {
      live = false;
    };
  }, [api, level, date]);
  return <ReviewBody review={review} shrink={shrink} note={note} busy={busy} act={act} pending={pending} archived={archived} ui={ui} setUi={setUi} />;
}
