// Claude Code 가 터미널에 띄운 허락·질문 창을 읽고 거기에 답한다(O-120).
// relay 를 다시 켜면 붙잡아 둔 hook 연결이 끊기고, Claude 는 제 창에서 기다린다(2.1.358 실측: kill -9 뒤에도 창은 그대로다).
// 그 물음의 카드를 창에 답하는 카드로 잇는다. 화면의 창이 그 물음이라고 확인될 때만 키를 누르고, 누를 줄에 커서가 선 것을 본 뒤에만 Enter 를 친다.
import type { AskAnswers, AskQuestion, PermRequest } from "@otto/shared";
import { t as tr } from "./i18n.ts";

export interface DialogRow {
  /** 번호 없는 줄(Next · Submit)은 null */
  n: number | null;
  text: string;
  cursor: boolean;
  /** 여럿 고르기의 네모. 없으면 null */
  checked: boolean | null;
}
export interface ClaudeDialog {
  /** 창의 글(고르는 줄 포함) — 빈칸과 테두리를 뺀 것 */
  body: string;
  rows: DialogRow[];
}

const norm = (s: string) => s.replace(/[\s│╌─]+/g, "");
const ROW = /^\s*(❯)?\s*(\d+)\.\s+(?:\[(.)\]\s+)?(\S.*?)\s*$/;
const PLAIN_ROW = /^\s*(❯)?\s+(Next|Submit)\s*$/;

/** 화면 맨 아래의 창. 없으면 null */
export function parseDialog(screen: string): ClaudeDialog | null {
  const all = screen.trimEnd().split("\n");
  if (!/\besc to cancel\b/i.test(all.slice(-3).join(" "))) return null;
  const top = all.findLastIndex((l) => /^\s*─{20,}\s*$/.test(l));
  const lines = all.slice(top + 1);
  // 고르는 줄은 미리 보기(╌ 사이)의 뒤에만 있다. 명령 글 속의 「1. Yes」 를 줄로 읽지 않는다
  const tail = lines.slice(lines.findLastIndex((l) => /^\s*╌{20,}/.test(l)) + 1);
  let rows: DialogRow[] = [];
  for (const l of tail) {
    const m = ROW.exec(l);
    if (m) {
      const n = Number(m[2]);
      if (n === 1) rows = [];
      if (n === rows.length + 1) rows.push({ n, text: m[4]!, cursor: !!m[1], checked: m[3] === undefined ? null : m[3] !== " " });
      continue;
    }
    const p = PLAIN_ROW.exec(l);
    if (p && rows.length) rows.push({ n: null, text: p[2]!, cursor: !!p[1], checked: null });
  }
  return rows.length ? { body: norm(lines.join("\n")), rows } : null;
}

/** 긴 글은 화면에서 잘릴 수 있다: 짧으면 전부, 길면 앞이나 뒤가 보이면 된다 */
function shows(body: string, text: string): boolean {
  const n = norm(text.replace(/…$/, ""));
  if (!n) return false;
  return n.length <= 200 ? body.includes(n) : body.includes(n.slice(0, 150)) || (!text.endsWith("…") && body.includes(n.slice(-150)));
}
const str = (v: unknown) => (typeof v === "string" ? v : "");
/** 고친 글의 앞 몇 줄 — 같은 파일의 다른 고치기와 가른다 */
const heads = (v: unknown) =>
  str(v)
    .split("\n")
    .map((l) => norm(l).slice(0, 30))
    .filter((l) => l.length >= 3)
    .slice(0, 3);

const isSubmitPage = (d: ClaudeDialog) => d.rows[0]?.text === "Submit answers";
const questionShown = (d: ClaudeDialog, qs: readonly AskQuestion[]) => (isSubmitPage(d) ? undefined : qs.find((q) => d.body.includes(norm(q.question)) && q.options.every((o) => d.body.includes(norm(o.label)))));

/** 이 창이 그 물음인가 */
export function dialogIs(d: ClaudeDialog, r: Pick<PermRequest, "toolName" | "toolInput" | "questions">): boolean {
  const i = r.toolInput;
  if (r.questions) return isSubmitPage(d) ? r.questions.every((q) => d.body.includes(norm(`${q.header ?? ""}:`))) : !!questionShown(d, r.questions);
  if (r.toolName === "ExitPlanMode") return d.rows.some((x) => PLAN_YES.test(x.text));
  if (typeof i.command === "string") return shows(d.body, i.command);
  const file = str(i.file_path) || str(i.notebook_path);
  if (file) {
    const lines = [...heads(i.new_string), ...heads(i.content), ...heads(i.new_source)];
    return d.body.includes(norm(file.split("/").at(-1)!)) && (lines.length ? lines : heads(i.old_string)).every((l) => d.body.includes(l));
  }
  if (typeof i.url === "string") return shows(d.body, i.url);
  const values = Object.values(i).filter((v): v is string => typeof v === "string" && norm(v).length >= 3);
  return d.body.includes(norm(r.toolName.split("__").at(-1)!)) && (!values.length || values.some((v) => shows(d.body, v)));
}

const PLAN_YES = /^Yes, manually approve edits$/i;
/** 이번만 허락하는 줄. 「다시 묻지 않기」·「자동 모드로」 는 고르지 않는다 */
const yesRow = (d: ClaudeDialog, r: Pick<PermRequest, "toolName">) => d.rows.findIndex((x) => (r.toolName === "ExitPlanMode" ? PLAN_YES : /^Yes$/).test(x.text));

/** 이 창에 카드로 답할 수 있나 */
export const canAnswer = (d: ClaudeDialog, r: Pick<PermRequest, "toolName" | "questions">): boolean => !!r.questions || yesRow(d, r) >= 0;

export class DialogError extends Error {}

export interface DialogIo {
  read(): Promise<string>;
  keys(keys: string[]): Promise<void>;
  text(s: string): Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const NAV_MAX = 40;

/** 창에 답한다. 창이 그 물음이 아니면 아무것도 누르지 않고 던진다. limitMs 안에 끝내지 못해도 던진다(core 는 10초 기다린다) */
export async function answerDialog(io: DialogIo, r: PermRequest, behavior: "allow" | "deny", answers?: AskAnswers, o: { stepMs?: number; limitMs?: number } = {}): Promise<void> {
  const step = o.stepMs ?? 100;
  const until = Date.now() + (o.limitMs ?? 8_000);
  const now = async (): Promise<ClaudeDialog> => {
    if (Date.now() > until) throw new DialogError(tr("relay.askSlow"));
    const d = parseDialog(await io.read());
    if (!d || !dialogIs(d, r)) throw new DialogError(tr("relay.askGone"));
    return d;
  };
  /** 화면이 한 번 달라질 때까지(그대로면 마지막 것) */
  const press = async (key: string, before: ClaudeDialog, same: (d: ClaudeDialog) => boolean): Promise<void> => {
    await io.keys([key]);
    for (let n = 0; n < 5; n++) {
      await sleep(step);
      const d = parseDialog(await io.read());
      if (!d || !same(d) || JSON.stringify(d.rows) !== JSON.stringify(before.rows)) return;
    }
  };
  /** 커서를 그 줄로. 끝나면 거기 선 창을 돌려준다 */
  const goto = async (find: (d: ClaudeDialog) => number, same: (d: ClaudeDialog) => boolean = () => true): Promise<ClaudeDialog> => {
    for (let n = 0; n < NAV_MAX; n++) {
      const d = await now();
      if (!same(d)) throw new DialogError(tr("relay.askGone"));
      const want = find(d);
      const at = d.rows.findIndex((x) => x.cursor);
      if (want < 0 || at < 0) throw new DialogError(tr("relay.askUnknown"));
      if (at === want) return d;
      await press(at < want ? "down" : "up", d, same);
    }
    throw new DialogError(tr("relay.askUnknown"));
  };
  /** 답을 넣은 뒤 그 창이 사라졌나 */
  const gone = async (was: ClaudeDialog): Promise<void> => {
    for (let n = 0; n < 20; n++) {
      await sleep(step);
      const d = parseDialog(await io.read());
      if (!d || d.body !== was.body) return;
    }
    throw new DialogError(tr("relay.askStuck"));
  };

  if (behavior === "deny") {
    const d = await now();
    const no = d.rows.findIndex((x) => /^No\b/.test(x.text));
    if (r.questions || no < 0) {
      await io.keys(["esc"]);
      return gone(d);
    }
    const at = await goto((x) => x.rows.findIndex((y) => /^No\b/.test(y.text)));
    await io.keys(["enter"]);
    return gone(at);
  }
  if (!r.questions) {
    const at = await goto((d) => yesRow(d, r));
    await io.keys(["enter"]);
    return gone(at);
  }

  // 질문: 첫 질문으로 가서 차례로. 사용자가 터미널에서 먼저 골라 둔 것이 있어도 카드의 답으로 맞춘다
  const qs = r.questions;
  if (!answers || qs.some((q) => !answers[q.question])) throw new DialogError(tr("relay.askUnknown"));
  for (let n = 0; questionShown(await now(), qs) !== qs[0]; n++) {
    if (n > qs.length) throw new DialogError(tr("relay.askUnknown"));
    await io.keys(["left"]);
    await sleep(step * 2);
  }
  for (const q of qs) {
    const here = (d: ClaudeDialog) => questionShown(d, qs) === q;
    const labels = q.options.map((x) => x.label);
    const { picks, free } = splitAnswer(answers[q.question]!, labels, q.multiSelect);
    const other = labels.length;
    /** 직접 쓴 글: 마지막 번호 줄에 치고 그 글이 줄에 보이는지 본다 */
    const type = async () => {
      const d = await goto(() => other, here);
      if (!/^Type something/i.test(d.rows[other]!.text)) {
        if (norm(d.rows[other]!.text) === norm(free!)) return;
        throw new DialogError(tr("relay.askUnknown"));
      }
      await io.text(free!);
      for (let n = 0; ; n++) {
        await sleep(step);
        const x = await now();
        const shown = norm(x.rows[other]?.text ?? "");
        if (here(x) && x.rows[other]?.cursor && shown.length > 0 && norm(free!).startsWith(shown.slice(0, 60))) return;
        if (n > 10) throw new DialogError(tr("relay.askUnknown"));
      }
    };
    let last: ClaudeDialog;
    if (q.multiSelect) {
      for (let k = 0; k < labels.length; k++) {
        const on = picks.includes(k);
        if ((await now()).rows[k]?.checked === on) continue;
        await press("space", await goto(() => k, here), here);
        if ((await now()).rows[k]?.checked !== on) throw new DialogError(tr("relay.askUnknown"));
      }
      if (free) await type();
      else if ((await now()).rows[other]?.checked) throw new DialogError(tr("relay.askUnknown"));
      last = await goto((d) => d.rows.findIndex((x) => x.n === null), here);
    } else if (free) {
      await type();
      last = await now();
    } else last = await goto(() => picks[0]!, here);
    await io.keys(["enter"]);
    await gone(last);
  }
  if (qs.length > 1) {
    const at = await goto(() => 0, isSubmitPage);
    await io.keys(["enter"]);
    await gone(at);
  }
}

/** 답 글(보기 이름을 ", " 로 이음, 직접 쓴 글이 섞일 수 있음) → 고른 보기 번호와 직접 쓴 글 */
export function splitAnswer(answer: string, labels: readonly string[], multi: boolean): { picks: number[]; free: string | null } {
  const whole = labels.indexOf(answer);
  if (whole >= 0) return { picks: [whole], free: null };
  if (!multi) return { picks: [], free: oneLine(answer) };
  const picks: number[] = [];
  let rest = answer;
  // 이름 안에 쉼표가 있을 수 있어 긴 이름부터 맞춘다
  const byLength = labels.map((l, k) => ({ l, k })).sort((a, b) => b.l.length - a.l.length);
  for (;;) {
    const hit = byLength.find(({ l, k }) => !picks.includes(k) && (rest === l || rest.startsWith(`${l}, `)));
    if (!hit) break;
    picks.push(hit.k);
    rest = rest.slice(hit.l.length).replace(/^, /, "");
    if (!rest) break;
  }
  return { picks: picks.sort((a, b) => a - b), free: rest ? oneLine(rest) : null };
}
/** 줄바꿈은 창에서 Enter 가 된다 */
const oneLine = (s: string) => s.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
