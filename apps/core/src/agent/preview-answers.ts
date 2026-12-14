// 미리 보기 답(J1-6, 2026-12-09): 가짜 데이터로 「OTTO 가 어떻게 답하나」를 보이게 하는 지어낸 답 한 길.
//   - 켜지는 때: 시험 모드(OTTO_TEST_MODE=1)이거나 데이터 폴더 이름이 preview 로 시작하고, Claude 열쇠(CLAUDE_CODE_OAUTH_TOKEN)가 없을 때.
//     열쇠가 있으면 진짜 모델이 가짜 데이터를 읽고 답한다. 운영 데이터 폴더(data/)에서는 켜지지 않는다.
//   - 화면의 제안 문장(shell/margin-column.tsx SUGGEST)에만 답한다. 숫자는 가짜 DB 에서 그 자리에서 센다(못 세면 지어낸 값).
//   - 그 밖의 말은 열쇠 없는 진짜 SDK 와 같은 실패(「Not logged in · Please run /login」, API 오류로 끝난 턴)로 끝낸다 — 화면의 「확인 필요」 길을 그대로 보인다.
//   - 쓰기가 붙은 답(할 일 넣기)은 말 명령 서비스(wakeWrite)로 진짜 넣어 영수증 줄의 「되돌리기」가 정말 된다.
import { localDay } from "@otto/shared/tz";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Query, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { Config } from "../config.ts";
import type { QueryFn } from "./session.ts";
import { hasBrain } from "../brain/router.ts";
import { language, t, tIn } from "../i18n.ts";

/** 열쇠 없는 SDK 가 답 자리에 넣는 글(화면은 이 글을 보이지 않고 「확인 필요」 한 줄로 바꾼다) */
export const NOT_LOGGED_IN = "Not logged in · Please run /login";

export function previewAnswersOn(cfg: Pick<Config, "testMode" | "dataDir" | "claudeOauthToken">): boolean {
  // 대화 두뇌가 있으면 지어낸 답을 쓰지 않는다(O-51 ②-1 — Claude 토큰만 보지 않음)
  if (hasBrain(cfg, "chat")) return false;
  return cfg.testMode || path.basename(path.resolve(cfg.dataDir)).startsWith("preview");
}

/** 지어낸 답 하나: 문장들 + (있으면) 진짜로 넣을 할 일 하나 */
export interface PreviewReply {
  text: string;
  /** when: 영수증에 보일 때(「내일 08:00」) */
  todo?: { title: string; dueDate: string; dueTime?: string; when: string };
}

/** 물음 맞추기: 공백·끝 문장부호를 떼고 비교 */
export const normQuestion = (s: string): string => s.replace(/\s+/g, "").replace(/[?？.!。~]+$/u, "");

const won = (n: number): string => {
  const v = Math.round(n);
  // 영어는 「₩214,500」(만 단위는 한국어만)
  if (language() !== "ko") return t("coreAgent.won", { n: v.toLocaleString("en-US") });
  if (v >= 10_000) {
    const man = Math.floor(v / 10_000);
    const rest = Math.round((v % 10_000) / 100) * 100;
    return rest ? t("coreAgent.wonManRest", { man, rest: rest.toLocaleString("ko-KR") }) : t("coreAgent.wonMan", { man });
  }
  return t("coreAgent.won", { n: v.toLocaleString("ko-KR") });
};

/** 한국 날짜(YYYY-MM-DD), 오늘에서 n 날 */
export const kstDay = (now: number, n = 0): string => new Date(Date.parse(`${localDay(now)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** 가짜 DB 를 읽어 답에 넣을 숫자. 표가 없거나 읽기가 실패하면 null(답은 지어낸 값으로) */
export class PreviewLook {
  private readonly db: DatabaseSync | null;
  private readonly now: () => number;
  constructor(db: DatabaseSync | null, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  private one<T>(sql: string, ...args: (string | number)[]): T | null {
    if (!this.db) return null;
    try {
      return (this.db.prepare(sql).get(...args) as T | undefined) ?? null;
    } catch {
      return null;
    }
  }
  private all<T>(sql: string, ...args: (string | number)[]): T[] {
    if (!this.db) return [];
    try {
      return this.db.prepare(sql).all(...args) as T[];
    } catch {
      return [];
    }
  }

  today(n = 0): string {
    return kstDay(this.now(), n);
  }

  /** 이번 달(1일~오늘) 식비 합·건수·가장 큰 한 건 */
  food(month = this.today().slice(0, 7), until = this.today()): { sum: number; count: number; top: { memo: string; amount: number } | null } | null {
    const r = this.one<{ sum: number | null; count: number }>(
      // i18n-ignore — 가짜 DB 의 분류 값(데이터)
      "SELECT SUM(amount) AS sum, COUNT(*) AS count FROM rec_ledger WHERE kind = 'expense' AND category = '식비' AND date >= ? AND date <= ?",
      `${month}-01`,
      until,
    );
    if (!r || !r.count) return null;
    const top = this.one<{ memo: string; amount: number }>(
      // i18n-ignore — 가짜 DB 의 분류 값(데이터)
      "SELECT memo, amount FROM rec_ledger WHERE kind = 'expense' AND category = '식비' AND date >= ? AND date <= ? ORDER BY amount DESC LIMIT 1",
      `${month}-01`,
      until,
    );
    return { sum: r.sum ?? 0, count: r.count, top };
  }

  /** 이번 달 지출 합(1일~오늘)과 지난달 같은 날까지의 합 */
  monthVsLast(): { now: number; last: number; topCat: string | null } | null {
    const t = this.today();
    const d = new Date(`${t}T00:00:00Z`);
    const lastMonth = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const lastUntil = `${lastMonth}-${t.slice(8, 10)}`;
    const sum = (from: string, to: string) =>
      this.one<{ v: number | null }>("SELECT SUM(amount) AS v FROM rec_ledger WHERE kind = 'expense' AND date >= ? AND date <= ?", from, to)?.v ?? null;
    const a = sum(`${t.slice(0, 7)}-01`, t);
    const b = sum(`${lastMonth}-01`, lastUntil);
    if (a === null || b === null) return null;
    const cat = this.one<{ category: string }>(
      "SELECT category FROM rec_ledger WHERE kind = 'expense' AND date >= ? AND date <= ? GROUP BY category ORDER BY SUM(amount) DESC LIMIT 1",
      `${t.slice(0, 7)}-01`,
      t,
    );
    return { now: a, last: b, topCat: cat?.category ?? null };
  }

  /** 이번 주(월~오늘) 운동: 번수·달린 거리(km) */
  workoutsThisWeek(): { count: number; runs: number; km: number } | null {
    const t = this.today();
    const dow = (new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7; // 월 = 0
    const from = kstDay(this.now(), -dow);
    const r = this.one<{ count: number; runs: number; m: number | null }>(
      "SELECT COUNT(*) AS count, SUM(CASE WHEN kind = 'run' THEN 1 ELSE 0 END) AS runs, SUM(CASE WHEN kind = 'run' THEN distance_m END) AS m FROM rec_workout WHERE date >= ? AND date <= ?",
      from,
      t,
    );
    if (!r) return null;
    return { count: r.count, runs: r.runs ?? 0, km: Math.round((r.m ?? 0) / 100) / 10 };
  }

  /** 오늘 달리기: 번수·거리(km) — J5-1 「오늘 몇 km 뛰었지?」 */
  runsToday(): { runs: number; km: number } | null {
    const r = this.one<{ runs: number; m: number | null }>("SELECT COUNT(*) AS runs, SUM(distance_m) AS m FROM rec_workout WHERE kind = 'run' AND date = ?", this.today());
    if (!r) return null;
    return { runs: r.runs, km: Math.round((r.m ?? 0) / 100) / 10 };
  }

  /** 오늘 열린 할 일(시각 있는 것 먼저) */
  todosToday(): { title: string; dueTime: string | null }[] {
    return this.all<{ title: string; due_time: string | null }>(
      "SELECT title, due_time FROM todos WHERE status = 'open' AND due_date = ? ORDER BY due_time IS NULL, due_time, sort LIMIT 5",
      this.today(),
    ).map((r) => ({ title: r.title, dueTime: r.due_time }));
  }

  /** 마감이 지난 열린 할 일 */
  overdue(): { title: string; dueDate: string }[] {
    return this.all<{ title: string; due_date: string }>(
      "SELECT title, due_date FROM todos WHERE status = 'open' AND due_date < ? ORDER BY due_date LIMIT 10",
      this.today(),
    ).map((r) => ({ title: r.title, dueDate: r.due_date }));
  }
}

/** 답하는 물음(웹 shell 제안 문장과 같은 글 — coreAgent.q*) */
const QUESTIONS = ["coreAgent.qFood", "coreAgent.qWorkouts", "coreAgent.qRunsWeek", "coreAgent.qRunToday", "coreAgent.qVsLastMonth", "coreAgent.qStartWith", "coreAgent.qBacklog", "coreAgent.qFreeTime", "coreAgent.qWeekGoals"] as const;

/** 제안 문장 → 지어낸 답. 모르는 물음은 null */
export function previewReply(question: string, look: PreviewLook): PreviewReply | null {
  // 물음은 두 언어 다 받는다(주인 언어와 다른 말로 쳐도) — 답은 주인 언어로
  const q = QUESTIONS.find((k) => normQuestion(question) === normQuestion(tIn("ko", k)) || normQuestion(question) === normQuestion(tIn("en", k)));
  const tomorrow = look.today(1);
  const tomorrowAt = (time: string) => t("coreAgent.aTomorrowAt", { time });
  switch (q) {
    case "coreAgent.qFood": {
      const f = look.food();
      const sum = f?.sum ?? 214_500;
      const count = f?.count ?? 23;
      // peek(답 하나)에 다 들어가게 세 문장 — 390 폭 명조 4줄 안(J1-6 다듬기)
      const top = f?.top ? t("coreAgent.aFoodTop", { memo: f.top.memo, amount: won(f.top.amount) }) : "";
      return {
        text: t("coreAgent.aFood", { sum: won(sum), count, top }),
        todo: { title: t("coreAgent.aFoodTodo"), dueDate: tomorrow, dueTime: "08:00", when: tomorrowAt("08:00") },
      };
    }
    case "coreAgent.qWorkouts": {
      const w = look.workoutsThisWeek();
      const count = w?.count ?? 3;
      const runs = w?.runs ?? 2;
      const km = w?.km ?? 11.4;
      return {
        text:
          count > 0
            ? t("coreAgent.aWorkouts", { count, runs, km, rest: count >= 3 ? t("coreAgent.aWorkoutsReached") : t("coreAgent.aWorkoutsLeft", { left: 3 - count }) })
            : t("coreAgent.aWorkoutsNone"),
      };
    }
    // J5-1: OTTO 줄에 친 물음이 기록 대신 대화로 오는 것을 미리 보기에서도 보이게(제안 문장은 아니지만 고정 예문)
    case "coreAgent.qRunsWeek": {
      const w = look.workoutsThisWeek();
      const runs = w?.runs ?? 2;
      const km = w?.km ?? 11.4;
      return {
        text:
          runs > 0
            ? t("coreAgent.aRunsWeek", { runs, km, rest: runs >= 3 ? t("coreAgent.aRunsWeekDone") : t("coreAgent.aRunsWeekLeft", { left: 3 - runs }) })
            : t("coreAgent.aRunsWeekNone"),
      };
    }
    case "coreAgent.qRunToday": {
      const r = look.runsToday();
      const runs = r?.runs ?? 0;
      return {
        text: runs > 0 ? t("coreAgent.aRunToday", { km: r!.km, split: runs > 1 ? t("coreAgent.aRunTodaySplit", { runs }) : "" }) : t("coreAgent.aRunTodayNone"),
      };
    }
    case "coreAgent.qVsLastMonth": {
      const m = look.monthVsLast();
      const now = m?.now ?? 1_284_000;
      const last = m?.last ?? 1_412_000;
      const diff = now - last;
      const cat = m?.topCat ?? t("coreAgent.foodCategory");
      return {
        text:
          t("coreAgent.aVsLastMonth", { now: won(now), last: won(last) }) +
          (diff <= 0 ? t("coreAgent.aSpentLess", { diff: won(-diff) }) : t("coreAgent.aSpentMore", { diff: won(diff) })) +
          t("coreAgent.aVsLastMonthTail", { cat }),
      };
    }
    case "coreAgent.qStartWith": {
      const list = look.todosToday();
      const first = list[0];
      const rest = list.slice(1, 3).map((x) => `${x.dueTime ? `${x.dueTime} ` : ""}${x.title}`);
      return {
        text: first
          ? t("coreAgent.aStartWith", {
              title: first.title,
              why: first.dueTime ? t("coreAgent.aStartWithDue", { time: first.dueTime }) : t("coreAgent.aStartWithNoTime"),
              next: rest.length ? t("coreAgent.aStartWithNext", { list: rest.join(", ") }) : "",
            })
          : t("coreAgent.aStartWithNone"),
      };
    }
    case "coreAgent.qBacklog": {
      const o = look.overdue();
      const names = o.slice(0, 3).map((x) => x.title);
      return {
        text: o.length
          ? t("coreAgent.aBacklog", { count: o.length, names: names.join(", "), more: o.length > 3 ? t("coreAgent.aBacklogMore") : "" })
          : t("coreAgent.aBacklogNone"),
        todo: { title: t("coreAgent.aBacklogTodo"), dueDate: tomorrow, dueTime: "09:00", when: tomorrowAt("09:00") },
      };
    }
    case "coreAgent.qFreeTime":
      return {
        text: t("coreAgent.aFreeTime"),
      };
    case "coreAgent.qWeekGoals":
      return {
        text: t("coreAgent.aWeekGoals"),
      };
    default:
      return null;
  }
}

/** 문장 단위로 가른 조각(스트리밍 흉내) */
export function chunksOf(text: string): string[] {
  return text.match(/[^.!?\n]+[.!?]*\s*|\n+/g) ?? [text];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * 지어낸 답을 흘리는 가짜 SDK. reply(물음) 가 답을 주면 문장 단위로 흘리고, 쓰기가 있으면 write(물음, 할 일)를 부른 뒤 끝낸다.
 * 답이 없으면 열쇠 없는 진짜 SDK 처럼 API 오류로 끝난 턴(result success · is_error, 글 NOT_LOGGED_IN).
 */
export function previewQuery(o: {
  reply: (question: string) => PreviewReply | null;
  write?: (question: string, todo: NonNullable<PreviewReply["todo"]>) => Promise<void>;
  /** 문장 사이 쉼(ms) */
  pauseMs?: number;
}): QueryFn {
  const pause = o.pauseMs ?? 420;
  return ({ prompt }: { prompt: AsyncIterable<SDKUserMessage> }): Query => {
    let closed = false;
    async function* gen(): AsyncGenerator<SDKMessage, void> {
      yield { type: "system", subtype: "init", model: "preview" } as unknown as SDKMessage;
      for await (const m of prompt) {
        if (closed) return;
        const c = m.message.content;
        const raw = typeof c === "string" ? c : ((c as { type: string; text?: string }[]).find((b) => b.type === "text")?.text ?? "");
        // 턴 머리(<context>·<view> 등) 뒤 마지막 문단이 사용자의 말
        const question = raw.split("\n\n").at(-1)!.trim();
        const r = o.reply(question);
        const ev = (event: unknown) => ({ type: "stream_event", event, parent_tool_use_id: null, uuid: "preview", session_id: "preview" }) as unknown as SDKMessage;
        await sleep(pause);
        if (!r) {
          yield { type: "result", subtype: "success", is_error: true, result: NOT_LOGGED_IN, total_cost_usd: 0 } as unknown as SDKMessage;
          continue;
        }
        yield ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
        for (const part of chunksOf(r.text)) {
          if (closed) return;
          yield ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: part } });
          await sleep(pause);
        }
        if (r.todo && o.write) await o.write(question, r.todo).catch(() => {});
        yield { type: "result", subtype: "success", result: r.text, total_cost_usd: 0 } as unknown as SDKMessage;
      }
    }
    const g = gen() as Query;
    g.close = () => {
      closed = true;
    };
    g.interrupt = async () => {};
    return g;
  };
}
