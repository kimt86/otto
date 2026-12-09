// OTTO 줄 하나로 모든 길 — docs/design.md §4.2 「줄 하나로 모든 길」(O-20).
// 순서:
//   1. `#이름 …` 이면 시키기(POST /api/projects/:id/dispatch — 고르기만 하고 확신이면 5초 셈, dispatch-model.ts DispatchFlow).
//   2. 그 밖은 먼저 말 명령 규칙(POST /api/commands, via:"input"). 읽었으면 바로 실행하고 영수증에 되돌리기(POST /api/commands/:id/undo).
//   3. 못 읽었고 뜻 칩이 「적기」면 기록 한 줄(POST /api/records/line → 되돌리기 POST /api/records/line/:id/undo).
//      뜻 칩이 「할 일」이면 할 일 한 줄(POST /api/todos → 되돌리기 DELETE /api/todos/:id) — 추천값, docs/open-items/D1-F2.md.
//   4. 나머지는 대화(CHAT_SHEET_EVENT → chat-sheet.tsx 가 /api/threads·/api/otto 쪽으로), 지금 화면이 맥락.
// 뜻 칩의 미리 읽기는 화면 규칙(readIntent): 물음표·물음 말끝 → 묻기, `#` → 시키기, 금액·끼니·운동 낱말 → 적기, 「~해 줘」·날짜+할 일 낱말 → 할 일.
// 기본 칩은 자리를 따른다(placeIntent): 기록 = 적기, 작업실 프로젝트 방 = 시키기, 그 밖 = 묻기.
// 줄에 직접 친 글은 「오토야」 없이도 쓰기를 바로 실행한다(명령 API 에 wake:true). 되돌릴 수 없는 일만 core 가 먼저 묻는다(O-14).
import { AuthError, call } from "../api.ts";
import { commandsApi, type CommandOutcome } from "../heard/commands.tsx";
import { isDispatchText, projectIdOf, splitDispatch } from "../projects/dispatch-model.ts";
import { dispatchTo, type DispatchReply } from "../projects/projects-api.ts";
import { recordsApi, type LineSendResult } from "../records/records-api.ts";
import type { Route } from "../nav.ts";
import { askContext, openChatSheet, type AskContext, type ChatSheetOpen } from "./line-events.ts";

/** 뜻 칩 넷 */
export type Intent = "write" | "todo" | "ask" | "order";
export const INTENTS: readonly { id: Intent; label: string }[] = [
  { id: "write", label: "적기" },
  { id: "todo", label: "할 일" },
  { id: "ask", label: "묻기" },
  { id: "order", label: "시키기" },
];
export const intentLabel = (i: Intent): string => INTENTS.find((x) => x.id === i)!.label;

/** 자리가 정하는 기본 칩: 기록 = 적기, 작업실 프로젝트 방 = 시키기, 그 밖 = 묻기 */
export function placeIntent(r: Route): Intent {
  if (r.view === "tab" && r.tab === "records") return "write";
  if (r.view === "tab" && r.tab === "workshop" && r.path[0] === "projects" && r.path.length >= 2) return "order";
  return "ask";
}

const MONEY = /(\d[\d,]*\s*(원|만\s*원|천\s*원|만원|천원)|₩\s*\d)/;
const MEAL = /(아침|점심|저녁|간식|야식|브런치)\s*\S|먹었|마셨/;
const BODY = /(\d+(\.\d+)?\s*(km|㎞|킬로|분|회|세트|kg))|달렸|뛰었|걸었|운동|헬스|스쿼트|벤치/;
const DIARY = /^(일기|메모|기록)\s*[:：]/;
const QUESTION = /[?？]\s*$|(뭐야|뭐지|뭐였|얼마야|얼마지|얼마였|언제야|어디야|어때|있어\?|할까|될까|몇\s*(개|번|시|분|원)|알려\s*줘|보여\s*줘)\s*[.!]?\s*$/;
const TODO = /(해야\s*(해|돼|함|지)|하기\s*$|챙기기|사기\s*$|보내기\s*$|까지\s*\S+|^할\s*일\s*[:：]?)|(오늘|내일|모레|다음\s*주|[월화수목금토일]요일)\s.*(하기|사기|보내기|전화|예약|제출|마감)/;
const ORDER = /(해\s*줘|해\s*주세요|해\s*줄래|만들어\s*줘|고쳐\s*줘|정리해\s*줘|돌려\s*줘|올려\s*줘)\s*[.!]?\s*$/;

/**
 * 뜻 칩 미리 읽기(화면 규칙, 순수). 글이 비었거나 규칙에 안 걸리면 base(자리 기본 칩).
 * 우선순위: `#` → 시키기 · 물음 → 묻기 · 「일기:」·금액·끼니·운동 → 적기 · 할 일 꼴 → 할 일 · 「~해 줘」 → 시키기(작업실) / 묻기(그 밖).
 */
export function readIntent(text: string, base: Intent): Intent {
  const t = text.trim();
  if (!t) return base;
  if (/^[#＃]\S/.test(t)) return "order";
  if (QUESTION.test(t)) return "ask";
  if (DIARY.test(t) || MONEY.test(t) || MEAL.test(t) || BODY.test(t)) return "write";
  if (TODO.test(t)) return "todo";
  if (ORDER.test(t)) return base === "order" ? "order" : "ask";
  return base;
}

/** 기록 자리 갈래 미리보기(화면 규칙): 「점심 김치찌개 12,000원」 → 먹은 것 · 점심 김치찌개 / 돈 · 식비 12,000 */
export type Branch = { grain: "money" | "food" | "body" | "words"; label: string; text: string };
const GRAIN_LABEL: Record<Branch["grain"], string> = { money: "돈", food: "먹은 것", body: "몸", words: "글" };
export function previewBranches(text: string): Branch[] {
  const t = text.trim();
  if (!t) return [];
  const out: Branch[] = [];
  const money = t.match(/(\d[\d,]*)\s*(만\s*원|천\s*원|원)/);
  const meal = t.match(/(아침|점심|저녁|간식|야식|브런치)/);
  const rest = t
    .replace(/(\d[\d,]*)\s*(만\s*원|천\s*원|원)/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (meal) out.push({ grain: "food", label: GRAIN_LABEL.food, text: rest });
  if (money) {
    const unit = money[2]!.replace(/\s/g, "");
    const n = Number(money[1]!.replace(/,/g, "")) * (unit === "만원" ? 10_000 : unit === "천원" ? 1_000 : 1);
    out.push({ grain: "money", label: GRAIN_LABEL.money, text: `${meal ? "식비 " : ""}${n.toLocaleString("ko-KR")}` });
  }
  if (!out.length && BODY.test(t)) out.push({ grain: "body", label: GRAIN_LABEL.body, text: t });
  if (!out.length && DIARY.test(t)) out.push({ grain: "words", label: GRAIN_LABEL.words, text: t.replace(DIARY, "").trim() });
  return out;
}

/** 영수증 되돌리기 꼬리표 */
export type Undo = { kind: "command"; id: number } | { kind: "line"; id: number } | { kind: "todo"; id: number };

/** 한 번 보낸 결과 — 데스크가 상태(receipt·countdown·answering)로 그린다 */
export type LineOutcome =
  /** 시키기: 고르기 시작함(상태는 DispatchFlow 가 알린다). 프로젝트 key·이름·시킬 글 */
  | { kind: "dispatch"; key: string; name: string; body: string }
  /** 쓰기를 했다: 영수증 한 줄(되돌리기) */
  | { kind: "receipt"; what: string; where?: string; undo?: Undo; open?: string }
  /** 읽기 답(명령 규칙이 읽은 것 — 일정 보기 등): 대화 시트 없이 영수증 자리에 답 한 줄 */
  | { kind: "answer"; text: string }
  /** 확인이 필요한 쓰기(core 가 asked) — 대화에서 이어 간다 */
  | { kind: "asked"; text: string }
  /** 실패 — 인주 「확인 필요 · 다시」 */
  | { kind: "fail"; text: string }
  /** 대화로 넘김 */
  | { kind: "chat"; open: ChatSheetOpen };

/** 길 고르기가 부르는 것(시험은 가짜를 넣는다). 기본은 진짜 API */
export interface LineDeps {
  command: (text: string) => Promise<CommandOutcome>;
  recordLine: (text: string) => Promise<LineSendResult>;
  todo: (title: string) => Promise<{ todo: { id: number; title: string }; created: boolean }>;
  chat: (d: ChatSheetOpen) => void;
}

export const lineApi = {
  command: (text: string) => commandsApi.handle(text),
  recordLine: (text: string) => recordsApi.sendLine(text, "text"),
  todo: (title: string) => call<{ todo: { id: number; title: string }; created: boolean }>("/api/todos", { method: "POST", body: JSON.stringify({ title }) }),
  undoCommand: (id: number) => commandsApi.undo(id),
  undoLine: (id: number) => recordsApi.undoLine(id),
  undoTodo: (id: number) => call<{ ok: true }>(`/api/todos/${id}`, { method: "DELETE" }),
  dispatch: (key: string, text: string, o: { dryRun?: boolean }) => dispatchTo(key, text, o),
};

export const realDeps: LineDeps = {
  command: lineApi.command,
  recordLine: lineApi.recordLine,
  todo: lineApi.todo,
  chat: (d) => void openChatSheet(d),
};

/** 「#이름 …」 → 프로젝트 key(id, 모르면 이름 그대로)·이름·시킬 글. 시키기 글이 아니면 null */
export function dispatchTarget(text: string, projects: { id: string; name: string; archivedAt: string | null }[]): { key: string; name: string; body: string } | null {
  if (!isDispatchText(text)) return null;
  const sp = splitDispatch(
    text,
    projects.map((p) => p.name),
  );
  if (!sp) return null;
  return { key: projectIdOf(sp.name, projects) ?? sp.name, ...sp };
}

/** 명령 결과 → 영수증(되돌릴 수 있으면 undo). 못 읽었으면 null */
export function commandReceipt(o: CommandOutcome): LineOutcome | null {
  if (o.status === "unknown" || o.status === "agent" || o.status === "nothing") return null;
  if (o.status === "read") return { kind: "answer", text: o.text || o.notice };
  if (o.status === "asked") return { kind: "asked", text: o.notice };
  if (o.status === "failed") return { kind: "fail", text: o.notice };
  const run = o.run;
  return { kind: "receipt", what: o.notice, ...(run && run.status === "done" && run.reversible ? { undo: { kind: "command", id: run.id } as Undo } : {}) };
}

/** 기록 한 줄 결과 → 영수증 「돈·먹은 것에 넣었어요」 */
export function lineReceipt(r: LineSendResult): LineOutcome {
  if (!r.ok) return { kind: "fail", text: r.notice || "어디에 넣을지 못 알아들었어요" };
  return { kind: "receipt", what: r.notice || "기록에 넣었어요", undo: { kind: "line", id: r.line.id }, open: "#/records" };
}

/**
 * 줄 하나 보내기. 네 길 가운데 하나로 가고 결과를 돌려준다(시키기는 고르기를 시작만 — 셈·후보는 DispatchFlow).
 * 예외는 그대로 던진다(로그인 만료 등) — 데스크가 「확인 필요」로 바꾼다.
 */
export async function routeLine(
  text: string,
  o: { intent: Intent; route: Route; projects: { id: string; name: string; archivedAt: string | null }[]},
  deps: LineDeps = realDeps,
): Promise<LineOutcome | null> {
  const t = text.trim();
  if (!t) return null;
  const context: AskContext = askContext(o.route);
  // 1. 시키기
  const d = dispatchTarget(t, o.projects);
  if (d) return { kind: "dispatch", ...d };
  // 2. 말 명령 규칙(묻기 칩이어도 먼저 — 「내일 3시 치과」는 묻기 자리에서도 바로 넣는다)
  let cmd: CommandOutcome | null = null;
  try {
    cmd = await deps.command(t);
  } catch (e) {
    // 명령 API 가 없거나 잠깐 실패하면 다음 길로(로그인 만료는 위로)
    if (e instanceof AuthError) throw e;
    cmd = null;
  }
  const fromCmd = cmd ? commandReceipt(cmd) : null;
  if (fromCmd) return fromCmd;
  // 3. 적기·할 일
  if (o.intent === "write") return lineReceipt(await deps.recordLine(t));
  if (o.intent === "todo") {
    const r = await deps.todo(t);
    return { kind: "receipt", what: `할 일 「${r.todo.title}」 넣었어요`, undo: { kind: "todo", id: r.todo.id }, open: "#/today" };
  }
  // 4. 대화
  const open: ChatSheetOpen = { text: t, context, routed: true };
  deps.chat(open);
  return { kind: "chat", open };
}

/** 영수증 되돌리기 — 맞는 되돌리기 API 를 부른다. 결과 알림 글 */
export async function undoReceipt(u: Undo, api: Pick<typeof lineApi, "undoCommand" | "undoLine" | "undoTodo"> = lineApi): Promise<string> {
  if (u.kind === "command") return (await api.undoCommand(u.id)).notice || "되돌렸어요";
  if (u.kind === "line") return (await api.undoLine(u.id)).notice || "되돌렸어요";
  await api.undoTodo(u.id);
  return "할 일을 지웠어요";
}

/** DispatchReply 를 시험이 쓰도록 다시 내보낸다 */
export type { DispatchReply };
