// Claude Code 가 저 스스로 띄운 고르기 창(O-120) — 「Autocompact now defaults to …」 같은 안내. hook 이 오지 않아 화면에는 「확인 필요」로만 남던 것을 질문 카드로 올린다.
// 저절로 고르지 않는다: 사용자가 카드에서 고른 줄에 커서가 선 것을 본 뒤에만 Enter 를 친다.
// 올리지 않는 것: 허락·질문 창(hook 이 카드를 만든다), 폴더 신뢰 창, 사용자가 연 명령 창(/model·/theme — 위 테두리가 ▔ 다).
// 2.1.358 실측: 줄에 번호가 없고(「❯ No (recommended)」) 끝줄은 「enter to confirm · esc to cancel」, 상태 파일의 waitingFor 는 dialog open.
import { randomUUID } from "node:crypto";
import { isTrustScreen, type AskAnswers, type LiveSession, type PermRequest } from "@otto/shared";
import { t as tr } from "./i18n.ts";

export interface NoticeDialog {
  /** 고르는 줄 위의 글 */
  text: string;
  rows: string[];
  at: number;
}

const RULE = /^\s*[─▔]{20,}\s*$/;
const MAX_ROWS = 10;
const words = (s: string) => s.replace(/\s+/g, " ").trim();

/** 화면 맨 아래의 고르기 창. 모르는 꼴이면 null */
export function parseNotice(screen: string): NoticeDialog | null {
  const all = screen.trimEnd().split("\n").map((l) => l.trimEnd());
  const foot = all.length - 1;
  if (!/\benter to (confirm|select|continue)\b/i.test(all[foot]!) || !/\besc to \w+/i.test(all[foot]!)) return null;
  const top = all.findLastIndex((l) => RULE.test(l));
  if (top < 0 || all[top]!.includes("▔")) return null;
  let end = foot - 1;
  while (end > top && !all[end]) end--;
  let start = end;
  while (start - 1 > top && all[start - 1]) start--;
  const block = all.slice(start, end + 1);
  const cur = block.flatMap((l, i) => (/^\s*❯\s/.test(l) ? [i] : []));
  if (cur.length !== 1) return null;
  // 고르는 줄은 커서 줄과 같은 칸에서 시작한다. 더 들어간 줄은 앞줄의 설명이다
  const col = /^\s*❯\s+/.exec(block[cur[0]!]!)![0].length;
  const rows: string[] = [];
  let at = -1;
  for (const [i, l] of block.entries()) {
    const from = i === cur[0] ? col : l.search(/\S/);
    if (from < col) return null;
    const body = words(l.slice(from)).replace(/^\d+\. /, "");
    if (from > col && rows.length) rows[rows.length - 1] += ` ${body}`;
    else if (from === col) {
      if (i === cur[0]) at = rows.length;
      rows.push(body);
    } else return null;
  }
  const text = all.slice(top + 1, start).map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  // 같은 글이 두 줄이면 무엇을 골랐는지 가릴 수 없다
  if (!text || rows.length < 2 || rows.length > MAX_ROWS || new Set(rows).size !== rows.length || rows.some((r) => !r || r.length > 2000)) return null;
  return { text, rows, at };
}

export interface NoticeIo {
  /** 그 세션의 칸. 없으면 null */
  paneOf(sessionId: string): string | null;
  /** 칸의 주인이 그 세션인지 본 뒤 화면을 읽는다 */
  read(pane: string, sessionId: string): Promise<string>;
  /** 칸을 잠그고 돌린다 */
  run<T>(pane: string, sessionId: string, f: () => Promise<T>): Promise<T>;
  keys(pane: string, keys: string[]): Promise<void>;
  /** OTTO 가 그 칸을 조작하는 중인가 */
  locked(pane: string): boolean;
  /** hook 이 붙잡은 물음이 있는가 */
  held(sessionId: string): boolean;
  request(r: PermRequest): void;
  closed(reqId: string): void;
}
interface Card {
  req: PermRequest;
  pane: string;
  key: string;
  gone: number;
  answering: boolean;
}

/** 창이 이만큼 거푸 그대로여야 카드를 올린다. 사용자가 터미널에서 바로 고르면 카드가 깜빡이지 않게 */
const STEADY = 2;
const HOLD_MS = 7 * 24 * 3600_000;
const keyOf = (d: NoticeDialog) => JSON.stringify([d.text, d.rows]);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 이 카드의 도구 이름. 화면은 이것이면 직접 쓰는 칸을 두지 않는다 */
export const NOTICE_TOOL = "Dialog";

export class NoticeWatch {
  private readonly io: NoticeIo;
  private readonly cards = new Map<string, Card>();
  private readonly seen = new Map<string, { key: string; n: number }>();
  private readonly tickMs: number;
  private readonly stepMs: number;
  private sessions: LiveSession[] = [];
  private timer: NodeJS.Timeout | undefined;
  private busy = false;
  private stopped = false;

  constructor(io: NoticeIo, o: { tickMs?: number; stepMs?: number } = {}) {
    this.io = io;
    this.tickMs = o.tickMs ?? 1_500;
    this.stepMs = o.stepMs ?? 100;
  }

  /** 상태 파일에서 읽은 세션들. 창이 뜬 세션이 있는 동안만 화면을 본다 */
  update(sessions: LiveSession[]): void {
    this.sessions = sessions.filter((s) => s.status === "waiting" && (s.waitingFor === undefined || s.waitingFor === "dialog open"));
    for (const id of this.seen.keys()) if (!this.sessions.some((s) => s.sessionId === id)) this.seen.delete(id);
    if (this.sessions.length || this.cards.size) this.later(0);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  has(reqId: string): boolean {
    return [...this.cards.values()].some((c) => c.req.reqId === reqId);
  }

  resend(): void {
    for (const c of this.cards.values()) if (!c.answering) this.io.request(c.req);
  }

  private later(ms: number): void {
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.tick();
    }, ms);
  }

  async tick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      for (const s of this.sessions) await this.look(s.sessionId);
      for (const [id, c] of this.cards) if (!c.answering && !this.sessions.some((s) => s.sessionId === id)) this.drop(id);
    } finally {
      this.busy = false;
      if (this.sessions.length || this.cards.size) this.later(this.tickMs);
    }
  }

  private async look(id: string): Promise<void> {
    const pane = this.io.paneOf(id);
    const card = this.cards.get(id);
    if (!pane || card?.answering || this.io.locked(pane)) return;
    let screen: string;
    try {
      screen = await this.io.read(pane, id);
    } catch {
      return; // 못 읽음은 「창이 없음」이 아니다
    }
    const d = this.io.held(id) || isTrustScreen(screen) ? null : parseNotice(screen);
    const now = this.cards.get(id);
    if (now !== card || now?.answering) return;
    if (card) {
      if (d && keyOf(d) === card.key) card.gone = 0;
      else if (d || ++card.gone >= STEADY) this.drop(id);
      return;
    }
    if (!d) return void this.seen.delete(id);
    const key = keyOf(d);
    const was = this.seen.get(id);
    const n = was?.key === key ? was.n + 1 : 1;
    this.seen.set(id, { key, n });
    if (n >= STEADY) this.offer(id, pane, d);
  }

  private offer(sessionId: string, pane: string, d: NoticeDialog): void {
    const questions = [{ question: d.text.slice(0, 20_000), header: "", options: d.rows.map((label) => ({ label, description: "" })), multiSelect: false }];
    const now = Date.now();
    const req: PermRequest = { t: "perm.request", reqId: randomUUID(), at: new Date(now).toISOString(), sessionId, pane, cwd: null, permissionMode: null, toolName: NOTICE_TOOL, toolInput: {}, questions, deadline: new Date(now + HOLD_MS).toISOString() };
    this.cards.set(sessionId, { req, pane, key: keyOf(d), gone: 0, answering: false });
    this.io.request(req);
  }

  private drop(id: string): void {
    const c = this.cards.get(id);
    this.cards.delete(id);
    this.seen.delete(id);
    if (c) this.io.closed(c.req.reqId);
  }

  /** 카드의 답. 거절은 Esc. 하지 못했으면 다음에 볼 때 새 카드로 다시 묻는다(core 의 카드는 이미 닫혔다) */
  async decide(reqId: string, behavior: "allow" | "deny", answers?: AskAnswers): Promise<{ ok: true } | { ok: false; error: string }> {
    const hit = [...this.cards].find(([, c]) => c.req.reqId === reqId);
    if (!hit || hit[1].answering) return { ok: false, error: tr("relay.permClosed") };
    const [id, c] = hit;
    c.answering = true;
    try {
      await this.io.run(c.pane, id, () => this.press(c, id, behavior === "deny" ? null : (answers?.[c.req.questions![0]!.question] ?? "")));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    } finally {
      this.cards.delete(id);
      this.seen.delete(id);
      this.later(this.tickMs);
    }
  }

  /** want null 이면 Esc */
  private async press(c: Card, id: string, want: string | null): Promise<void> {
    const until = Date.now() + 8_000;
    const read = async () => parseNotice(await this.io.read(c.pane, id));
    for (let n = 0; ; n++) {
      const d = await read();
      if (!d || keyOf(d) !== c.key) throw new Error(tr("relay.askGone"));
      const to = want === null ? -1 : d.rows.indexOf(want);
      if (want !== null && to < 0) throw new Error(tr("relay.askPick"));
      if (want === null || to === d.at) break;
      if (n > MAX_ROWS * 2 || Date.now() > until) throw new Error(tr("relay.askSlow"));
      await this.io.keys(c.pane, [d.at < to ? "down" : "up"]);
      for (let i = 0; i < 5; i++) {
        await sleep(this.stepMs);
        const x = await read();
        if (!x || x.at !== d.at) break;
      }
    }
    await this.io.keys(c.pane, [want === null ? "esc" : "enter"]);
    for (let n = 0; n < 20; n++) {
      await sleep(this.stepMs);
      const d = await read();
      if (!d || keyOf(d) !== c.key) return;
    }
    throw new Error(tr("relay.askStuck"));
  }
}
