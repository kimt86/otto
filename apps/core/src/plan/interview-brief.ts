// 계획 인터뷰 데이터 요약(O-28, docs/ref/plan-interview-research-2.md §3 「개인 데이터로 질문 짚기」).
// 인터뷰를 시작할 때 한 번 OTTO 기록을 읽어(읽기만) 영역마다 짧은 사실 몇 줄을 만든다. 인터뷰어는 이 줄로 기억 단서를 준다
// (「운동 기록을 보면 지난 4주에 6번이었어요. 제가 본 게 맞나요?」 — Reflection Companion 의 데이터로 짚은 질문).
// - 출처(source)를 늘 붙인다. 인터뷰어는 출처를 밝히고, 화면은 질문 밑에 작게 보인다.
// - 일기·안경 대화는 민감 자료다. 내용은 읽지 않고 편수만 센다(sensitive). 인용은 사용자에게 먼저 묻는다.
// - 값싸게: SQL 몇 번, 사실은 영역마다 3줄 안, 모델에는 이 줄만 넘긴다(기록 원문을 넘기지 않음).
// - 숫자는 사실 줄 안에만 있다. 모델 정리 문장의 숫자 검사(exceedsUser)는 이 글도 「사용자가 본 숫자」로 받는다.
import type { DatabaseSync } from "node:sqlite";
import { language, t } from "../i18n.ts";

export interface BriefFact {
  /** 영역(건강·돈·일·가족·배움·마음·취미·놀이) */
  area: string;
  /** 사실 한 줄(숫자·날짜 포함) */
  text: string;
  /** 출처 이름(「운동 기록」「가계부」 …) */
  source: string;
  /** 민감 자료(일기) — 내용은 묻기 전에 꺼내지 않는다 */
  sensitive?: boolean;
}

export interface DataBrief {
  /** 만든 날(한국 날짜) */
  on: string;
  facts: BriefFact[];
}

// 영역 이름(area)은 저장·비교하는 값이라 한국어 그대로 둔다(i18n-ignore 표지). 사실 글(text)·출처(source)는 주인 언어로 —
// 영어 글도 interview-rules 의 숫자 꺼내기(주 X회꼴·월급 밖 수입 …)가 읽도록 정규식에 영어 꼴을 함께 둔다.
const FAMILY_RE = /(가족|아이|애들|아들|딸|아내|와이프|남편|부모|엄마|아빠|어머니|아버지|장모|장인|시댁|처가|생일|기념일|어린이집|유치원|학교|학부모|돌잔치)/;
const SALARY_RE = /(월급|급여|상여|보너스|연봉)/;

/** YYYY-MM-DD 에서 n 일 앞 */
export function daysBefore(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** 앞 달(1일~말일) */
function lastMonth(day: string): { start: string; end: string; label: string } {
  const y = Number(day.slice(0, 4));
  const m = Number(day.slice(5, 7));
  const py = m === 1 ? y - 1 : y;
  const pm = m === 1 ? 12 : m - 1;
  const end = new Date(Date.UTC(py, pm, 0)).toISOString().slice(0, 10);
  return { start: `${py}-${String(pm).padStart(2, "0")}-01`, end, label: t("coreWork.planChatMonthNames").split("|")[pm - 1]! };
}

const md = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
/** 원 → 「312만 원」「8,500원」(en: 「₩3.1M」「₩8.5K」) */
export function won(n: number): string {
  // 「만 원」 단위는 한국어만. 영어는 짧은 꼴(₩1.5M·₩8.5K) — 사실 글의 첫 마디를 쉼표로 자르므로(head) 자리 쉼표를 쓰지 않는다
  if (language() !== "ko") return t("coreWork.planChatWon", { n: new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(Math.round(n)) });
  if (n >= 10_000) return t("coreWork.planChatWonMan", { n: Math.round(n / 10_000).toLocaleString("ko-KR") });
  return t("coreWork.planChatWon", { n: Math.round(n).toLocaleString("ko-KR") });
}
const km = (m: number): string => `${(Math.round(m / 100) / 10).toFixed(1)}km`;

function tableExists(db: DatabaseSync, name: string): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
}

type Row = Record<string, unknown>;
const all = (db: DatabaseSync, sql: string, ...p: (string | number)[]): Row[] => db.prepare(sql).all(...p) as Row[];
const one = (db: DatabaseSync, sql: string, ...p: (string | number)[]): Row | undefined => db.prepare(sql).get(...p) as Row | undefined;
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);

/** 운동 이름(other 의 제목 · run 은 러닝 · weight 는 웨이트) */
function workoutName(kind: string, title: string): string {
  if (kind === "run") return t("coreWork.planChatWorkoutRun");
  if (kind === "weight") return t("coreWork.planChatWorkoutWeight");
  const tt = title.trim();
  return tt ? tt.slice(0, 12) : t("coreWork.planChatWorkoutOther");
}

function health(db: DatabaseSync, on: string): BriefFact[] {
  if (!tableExists(db, "rec_workout")) return [];
  const out: BriefFact[] = [];
  const from28 = daysBefore(on, 27);
  const rows = all(db, "SELECT date, kind, title FROM rec_workout WHERE kind != 'body' AND date BETWEEN ? AND ? ORDER BY date", from28, on);
  const prev = num(one(db, "SELECT COUNT(*) AS n FROM rec_workout WHERE kind != 'body' AND date BETWEEN ? AND ?", daysBefore(on, 55), daysBefore(on, 28))?.n);
  if (rows.length) {
    const by = new Map<string, number>();
    for (const r of rows) by.set(workoutName(String(r.kind), String(r.title ?? "")), (by.get(workoutName(String(r.kind), String(r.title ?? ""))) ?? 0) + 1);
    const parts = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`);
    const last = String(rows[rows.length - 1]!.date);
    out.push({
      area: "건강", // i18n-ignore — 영역 이름(저장·비교 값)
      text: t("coreWork.planChatBriefWorkouts", {
        count: rows.length,
        parts: parts.join(language() === "ko" ? "·" : ", "),
        rate: (rows.length / 4).toFixed(1).replace(/\.0$/, ""),
        last: md(last),
        prev,
      }),
      source: t("coreWork.planChatSrcWorkout"),
    });
  } else {
    const last = one(db, "SELECT date FROM rec_workout WHERE kind != 'body' AND date <= ? ORDER BY date DESC LIMIT 1", on);
    out.push({
      area: "건강", // i18n-ignore — 영역 이름(저장·비교 값)
      text: last ? t("coreWork.planChatBriefNoWorkouts4w", { last: md(String(last.date)) }) : t("coreWork.planChatBriefNoWorkouts"),
      source: t("coreWork.planChatSrcWorkout"),
    });
  }
  const best = one(db, "SELECT date, distance_m FROM rec_workout WHERE kind = 'run' AND distance_m > 0 AND date BETWEEN ? AND ? ORDER BY distance_m DESC LIMIT 1", daysBefore(on, 89), on);
  // i18n-ignore — 영역 이름(저장·비교 값)
  if (best) out.push({ area: "건강", text: t("coreWork.planChatBriefLongestRun", { day: md(String(best.date)), km: km(num(best.distance_m)) }), source: t("coreWork.planChatSrcWorkout") });
  const body = all(
    db,
    "SELECT date, json_extract(metrics_json, '$.weightKg') AS w FROM rec_workout WHERE kind = 'body' AND json_extract(metrics_json, '$.weightKg') IS NOT NULL AND date BETWEEN ? AND ? ORDER BY date",
    daysBefore(on, 179),
    on,
  );
  if (body.length >= 2) {
    const a = body[0]!;
    const b = body[body.length - 1]!;
    // i18n-ignore — 영역 이름(저장·비교 값)
    out.push({ area: "건강", text: t("coreWork.planChatBriefWeight", { from: md(String(a.date)), fromKg: num(a.w), to: md(String(b.date)), toKg: num(b.w), count: body.length }), source: t("coreWork.planChatSrcBody") });
    // i18n-ignore — 영역 이름(저장·비교 값)
  } else if (body.length === 1) out.push({ area: "건강", text: t("coreWork.planChatBriefWeightOnce", { day: md(String(body[0]!.date)), kg: num(body[0]!.w) }), source: t("coreWork.planChatSrcBody") });
  return out;
}

function hobby(db: DatabaseSync, on: string): BriefFact[] {
  if (!tableExists(db, "rec_workout")) return [];
  const rows = all(db, "SELECT title, COUNT(*) AS n, MAX(date) AS last FROM rec_workout WHERE kind = 'other' AND title != '' AND date BETWEEN ? AND ? GROUP BY title ORDER BY n DESC LIMIT 2", daysBefore(on, 89), on);
  // i18n-ignore — 영역 이름(저장·비교 값)
  return rows.map((r) => ({ area: "취미·놀이", text: t("coreWork.planChatBriefHobby", { title: String(r.title).slice(0, 12), count: num(r.n), last: md(String(r.last)) }), source: t("coreWork.planChatSrcWorkout") }));
}

function money(db: DatabaseSync, on: string): BriefFact[] {
  if (!tableExists(db, "rec_ledger")) return [];
  const out: BriefFact[] = [];
  const lm = lastMonth(on);
  const tot = one(db, "SELECT COALESCE(SUM(amount),0) AS s, COUNT(*) AS n FROM rec_ledger WHERE kind = 'expense' AND currency = 'KRW' AND date BETWEEN ? AND ?", lm.start, lm.end);
  if (tot && num(tot.n) > 0) {
    const top = one(
      db,
      "SELECT category, SUM(amount) AS s FROM rec_ledger WHERE kind = 'expense' AND currency = 'KRW' AND category != '' AND date BETWEEN ? AND ? GROUP BY category ORDER BY s DESC LIMIT 1",
      lm.start,
      lm.end,
    );
    const topText = top ? t("coreWork.planChatBriefSpendTop", { category: String(top.category), amount: won(num(top.s)) }) : "";
    // i18n-ignore — 영역 이름(저장·비교 값)
    out.push({ area: "돈", text: t("coreWork.planChatBriefSpend", { month: lm.label, total: won(num(tot.s)), count: num(tot.n), top: topText }), source: t("coreWork.planChatSrcLedger") });
    const big = one(db, "SELECT date, amount, category, memo FROM rec_ledger WHERE kind = 'expense' AND currency = 'KRW' AND date BETWEEN ? AND ? ORDER BY amount DESC LIMIT 1", lm.start, lm.end);
    if (big)
      out.push({
        area: "돈", // i18n-ignore — 영역 이름(저장·비교 값)
        text: t("coreWork.planChatBriefBiggest", { month: lm.label, day: md(String(big.date)), what: String(big.memo || big.category).slice(0, 14), amount: won(num(big.amount)) }),
        source: t("coreWork.planChatSrcLedger"),
      });
  }
  const inc = all(db, "SELECT category, memo, amount FROM rec_ledger WHERE kind = 'income' AND currency = 'KRW' AND date BETWEEN ? AND ?", daysBefore(on, 89), on);
  const side = inc.filter((r) => !SALARY_RE.test(`${String(r.category)} ${String(r.memo)}`));
  // 메모가 있으면 무엇으로 번 돈인지까지(O-28 검토 — 메모에 「블로그 광고·중고 판매」가 있는데 「어떤 일로 생긴 돈이었어요?」를 물었다)
  const memos = [...new Set(side.map((r) => String(r.memo || "").trim()).filter(Boolean))].slice(0, 3);
  if (inc.length)
    out.push({
      area: "돈", // i18n-ignore — 영역 이름(저장·비교 값)
      text: t("coreWork.planChatBriefSideIncome", {
        count: side.length,
        sum: side.length ? ` ${won(side.reduce((a, r) => a + num(r.amount), 0))}` : "",
        memo: memos.length ? t("coreWork.planChatBriefMemo", { memos: memos.join(language() === "ko" ? "·" : ", ") }) : "",
      }),
      source: t("coreWork.planChatSrcLedger"),
    });
  return out;
}

function work(db: DatabaseSync, on: string): BriefFact[] {
  const out: BriefFact[] = [];
  if (tableExists(db, "rec_calendar")) {
    const n = num(one(db, "SELECT COUNT(*) AS n FROM rec_calendar WHERE date BETWEEN ? AND ?", daysBefore(on, 13), on)?.n);
    // i18n-ignore — 영역 이름(저장·비교 값)
    if (n) out.push({ area: "일", text: t("coreWork.planChatBriefCalendar", { count: n }), source: t("coreWork.planChatSrcCalendar") });
  }
  if (tableExists(db, "todos")) {
    const open = num(one(db, "SELECT COUNT(*) AS n FROM todos WHERE status = 'open'")?.n);
    const old = num(one(db, "SELECT COUNT(*) AS n FROM todos WHERE status = 'open' AND substr(created_at,1,10) <= ?", daysBefore(on, 21))?.n);
    const done = num(one(db, "SELECT COUNT(*) AS n FROM todos WHERE status = 'done' AND substr(done_at,1,10) BETWEEN ? AND ?", daysBefore(on, 13), on)?.n);
    // i18n-ignore — 영역 이름(저장·비교 값)
    if (open || done) out.push({ area: "일", text: t("coreWork.planChatBriefTodos", { open, old, done }), source: t("coreWork.planChatSrcTodos") });
  }
  return out;
}

function family(db: DatabaseSync, on: string): BriefFact[] {
  if (!tableExists(db, "rec_calendar")) return [];
  const rows = all(db, "SELECT date, title FROM rec_calendar WHERE date BETWEEN ? AND ? ORDER BY date DESC", daysBefore(on, 59), on).filter((r) => FAMILY_RE.test(String(r.title)));
  if (!rows.length) return [];
  const ex = rows.slice(0, 2).map((r) => `${md(String(r.date))} ${String(r.title).slice(0, 14)}`);
  // i18n-ignore — 영역 이름(저장·비교 값)
  return [{ area: "가족", text: t("coreWork.planChatBriefFamily", { count: rows.length, examples: ex.join(", ") }), source: t("coreWork.planChatSrcCalendar") }];
}

function learning(db: DatabaseSync, on: string): BriefFact[] {
  if (!tableExists(db, "rec_reading")) return [];
  const y = on.slice(0, 4);
  const done = num(one(db, "SELECT COUNT(*) AS n FROM rec_reading WHERE status = 'done' AND substr(COALESCE(finished,''),1,4) = ?", y)?.n);
  const now = one(db, "SELECT title FROM rec_reading WHERE status = 'reading' ORDER BY COALESCE(started,'') DESC LIMIT 1");
  if (!done && !now) return [];
  const reading = now ? t("coreWork.planChatBriefReadingNow", { title: String(now.title).slice(0, 16) }) : "";
  // i18n-ignore — 영역 이름(저장·비교 값)
  return [{ area: "배움", text: t("coreWork.planChatBriefBooks", { count: done, reading }), source: t("coreWork.planChatSrcReading") }];
}

function mind(db: DatabaseSync, on: string): BriefFact[] {
  if (!tableExists(db, "rec_diary")) return [];
  const n = num(one(db, "SELECT COUNT(*) AS n FROM rec_diary WHERE date BETWEEN ? AND ?", daysBefore(on, 29), on)?.n);
  if (!n) return [];
  // 내용·기분 낱말은 읽지 않는다 — 편수만(민감 자료, research-2 §3 ③)
  // i18n-ignore — 영역 이름(저장·비교 값)
  return [{ area: "마음", text: t("coreWork.planChatBriefDiary", { count: n }), source: t("coreWork.planChatSrcDiary"), sensitive: true }];
}

/** 지금 해 목표와 진척(지난 목표 — 돌아보기 재료) */
export interface BriefGoal {
  text: string;
  progress: string;
}

function goals(list: BriefGoal[]): BriefFact[] {
  // i18n-ignore — 영역 이름(저장·비교 값)
  return list.slice(0, 4).map((g) => ({ area: "지난 목표", text: t("coreWork.planChatBriefGoal", { text: g.text.slice(0, 40), progress: g.progress }), source: t("coreWork.planChatSrcPlan") }));
}

/** 인터뷰 시작 때 한 번. 실패한 갈래는 빼고 나머지를 낸다(요약이 없어도 인터뷰는 돈다) */
export function buildBrief(db: DatabaseSync, on: string, yearGoals: BriefGoal[] = []): DataBrief {
  const facts: BriefFact[] = [];
  for (const f of [health, hobby, money, work, family, learning, mind]) {
    try {
      facts.push(...f(db, on));
    } catch {
      // 표 모양이 다르면 그 갈래만 건너뛴다
    }
  }
  facts.push(...goals(yearGoals));
  return { on, facts };
}

/** 「없음」 사실(기록이 없다는 줄) — 데이터로 짚는 질문에 쓰지 않는다. 영어 글은 「No …」로 시작한다 */
export const isEmptyFact = (text: string): boolean => /없어요|없음|^No /.test(text);

/** 영역 하나의 사실(영역 이름이 다르면 비슷한 이름도 — 「취미」 → 취미·놀이) */
export function factsFor(b: DataBrief | null | undefined, area: string): BriefFact[] {
  if (!b) return [];
  const a = area.replace(/\s/g, "");
  return b.facts.filter((f) => f.area === area || f.area.split("·").some((p) => a.includes(p)) || a.split("·").some((p) => p && f.area.includes(p)));
}

/** 모델·숫자 검사에 넘길 글 한 덩이 */
export function briefText(b: DataBrief | null | undefined): string {
  return b ? b.facts.map((f) => `[${f.area}·${f.source}] ${f.text}`).join("\n") : "";
}

/** 영역 고르기 첫 질문의 한 줄(영역마다 사실 하나씩, 셋까지) */
export function briefHeadline(b: DataBrief | null | undefined): { line: string; sources: string[] } | null {
  if (!b) return null;
  const picks: BriefFact[] = [];
  // i18n-ignore — 영역 이름(저장·비교 값)
  for (const area of ["건강", "돈", "일", "가족", "취미·놀이", "배움"]) {
    const f = b.facts.find((x) => x.area === area && !x.sensitive && !isEmptyFact(x.text));
    if (f) picks.push(f);
    if (picks.length >= 3) break;
  }
  if (!picks.length) return null;
  return { line: picks.map((f) => f.text.split(/[,(]/)[0]!.trim()).join(" · "), sources: [...new Set(picks.map((f) => f.source))] };
}
