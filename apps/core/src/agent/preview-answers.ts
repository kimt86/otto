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
  if (v >= 10_000) {
    const man = Math.floor(v / 10_000);
    const rest = Math.round((v % 10_000) / 100) * 100;
    return rest ? `${man}만 ${rest.toLocaleString("ko-KR")}원` : `${man}만 원`;
  }
  return `${v.toLocaleString("ko-KR")}원`;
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
      "SELECT SUM(amount) AS sum, COUNT(*) AS count FROM rec_ledger WHERE kind = 'expense' AND category = '식비' AND date >= ? AND date <= ?",
      `${month}-01`,
      until,
    );
    if (!r || !r.count) return null;
    const top = this.one<{ memo: string; amount: number }>(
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

/** 제안 문장 → 지어낸 답. 모르는 물음은 null */
export function previewReply(question: string, look: PreviewLook): PreviewReply | null {
  const q = normQuestion(question);
  const tomorrow = look.today(1);
  switch (q) {
    case normQuestion("이번 달 식비 얼마야?"): {
      const f = look.food();
      const sum = f?.sum ?? 214_500;
      const count = f?.count ?? 23;
      // peek(답 하나)에 다 들어가게 세 문장 — 390 폭 명조 4줄 안(J1-6 다듬기)
      const top = f?.top ? ` 가장 큰 건 ${f.top.memo} ${won(f.top.amount)}이에요.` : "";
      return {
        text: `이번 달 식비는 **${won(sum)}** · ${count}번이에요.${top} 내일 점심 도시락을 할 일에 넣었어요.`,
        todo: { title: "점심 도시락 싸기", dueDate: tomorrow, dueTime: "08:00", when: "내일 08:00" },
      };
    }
    case normQuestion("이번 주 운동 몇 번 했어?"): {
      const w = look.workoutsThisWeek();
      const count = w?.count ?? 3;
      const runs = w?.runs ?? 2;
      const km = w?.km ?? 11.4;
      return {
        text:
          count > 0
            ? `이번 주는 **${count}번** 움직였어요. 그중 달리기가 ${runs}번, 모두 ${km}km 예요.\n\n주 목표(주 3회)에 ${count >= 3 ? "이미 닿았어요. 남은 날은 가볍게 걷기만 해도 충분해요." : `${3 - count}번 남았어요. 내일 아침 7시가 비어 있어요.`}`
            : "이번 주는 아직 운동 기록이 없어요.\n\n주 목표(주 3회)까지 세 번 남았어요. 내일 아침 7시가 비어 있어요.",
      };
    }
    // J5-1: OTTO 줄에 친 물음이 기록 대신 대화로 오는 것을 미리 보기에서도 보이게(제안 문장은 아니지만 고정 예문)
    case normQuestion("이번 주 러닝 몇 번 했어?"): {
      const w = look.workoutsThisWeek();
      const runs = w?.runs ?? 2;
      const km = w?.km ?? 11.4;
      return {
        text:
          runs > 0
            ? `이번 주는 **${runs}번** 달렸어요. 모두 ${km}km 예요.\n\n주 목표(러닝 3번)까지 ${runs >= 3 ? "다 채웠어요." : `${3 - runs}번 남았어요.`}`
            : "이번 주는 아직 달린 기록이 없어요.\n\n주 목표(러닝 3번)까지 세 번 남았어요.",
      };
    }
    case normQuestion("오늘 몇 km 뛰었지?"): {
      const r = look.runsToday();
      const runs = r?.runs ?? 0;
      return {
        text: runs > 0 ? `오늘은 **${r!.km}km** 뛰었어요${runs > 1 ? ` · ${runs}번에 나눠서` : ""}.` : "오늘은 아직 달린 기록이 없어요.\n\n저녁 러닝을 마치면 거리를 한 줄로 적어 주세요.",
      };
    }
    case normQuestion("지난달 이맘때랑 비교해 줘"): {
      const m = look.monthVsLast();
      const now = m?.now ?? 1_284_000;
      const last = m?.last ?? 1_412_000;
      const diff = now - last;
      const cat = m?.topCat ?? "식비";
      return {
        text:
          `이번 달 지출은 오늘까지 **${won(now)}**, 지난달 같은 날까지는 ${won(last)}였어요. ` +
          (diff <= 0 ? `${won(-diff)} 덜 썼어요.` : `${won(diff)} 더 썼어요.`) +
          `\n\n가장 많이 쓴 곳은 이번에도 ${cat}예요. 지난달과 달리 큰 지출 없이 고르게 나갔어요.`,
      };
    }
    case normQuestion("오늘 뭐부터 할까요?"): {
      const list = look.todosToday();
      const first = list[0];
      const rest = list.slice(1, 3).map((t) => `${t.dueTime ? `${t.dueTime} ` : ""}${t.title}`);
      return {
        text: first
          ? `**${first.title}**부터 하세요. ${first.dueTime ? `${first.dueTime}까지라 오늘 가장 급해요.` : "오늘 마감이고 30분이면 끝나요."}\n\n${rest.length ? `그다음은 ${rest.join(", ")} 차례예요. ` : ""}오후 3시 뒤로 일정이 비어 있으니 긴 일은 그때 몰아서 하면 좋아요.`
          : "오늘 마감인 할 일은 없어요.\n\n오후 3시 뒤로 일정이 비어 있어요. 미뤄 둔 긴 일 하나를 그때 해 보면 어때요?",
      };
    }
    case normQuestion("밀린 것 정리해 줘"): {
      const o = look.overdue();
      const names = o.slice(0, 3).map((t) => t.title);
      return {
        text: o.length
          ? `마감이 지난 할 일이 **${o.length}개** 있어요. ${names.join(", ")}${o.length > 3 ? " 외" : ""}.\n\n한꺼번에 하면 지치니 내일 아침 9시에 30분을 잡아 몰아서 하도록 할 일에 넣어 둘게요. 버릴 것은 거기서 지우면 돼요.`
          : "마감이 지난 할 일은 없어요. 깔끔해요.\n\n대신 이번 주 안에 끝낼 일을 내일 아침 9시에 한 번 훑어보도록 넣어 둘게요.",
        todo: { title: "밀린 할 일 몰아서 정리", dueDate: tomorrow, dueTime: "09:00", when: "내일 09:00" },
      };
    }
    case normQuestion("오늘 일정 사이에 빈 시간은?"):
      return {
        text: "오늘은 **13:30~15:00**과 **17:00 뒤**가 비어 있어요.\n\n점심 뒤 한 시간 반은 집중하는 일에, 저녁은 운동에 쓰기 좋아요.",
      };
    case normQuestion("이번 주 목표 같이 잡자"):
      return {
        text: "좋아요. 이번 달 목표에서 이번 주 몫을 먼저 떼어 볼게요.\n\n체력은 **주 3회 달리기**, 돈은 **외식 다섯 번 이하**, 일은 **기록 화면 마무리**를 추천해요. 하나씩 고르면 이번 주 사다리에 올려 둘게요.",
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
