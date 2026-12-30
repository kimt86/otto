// 지킴이 터미널(core 쪽, O-120 — docs/ref/own-terminal.md §3). 웹 화면 ↔ relay 를 잇는다.
// 한 칸을 여러 화면이 함께 보고, 화면마다 viewId 하나다. 지난 출력은 지킴이가 스냅숏으로 준다.
// 내용은 지나가기만 한다 — 저장·로그·감사에 남기지 않는다. 감사에는 연 것·끝낸 것과 화면마다 입력 횟수·바이트만.
// OTTO(에이전트)에게는 이 기능을 주지 않는다.
import { createHash, randomBytes } from "node:crypto";
import type { CoreToRelay, TermInfo } from "@otto/shared";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { Delivery, RelayHub, TermOpenReply, TermSink } from "./hub.ts";

/** 표는 이 안에 한 번만 쓸 수 있다(받아쓰기 dictate.ts 와 같은 60초) */
const TICKET_TTL_MS = 60_000;

export type TermEvent =
  | { kind: "output"; data: Uint8Array }
  | { kind: "snapshot"; cols: number; rows: number; data: Uint8Array }
  | { kind: "state"; view: boolean; cols: number; rows: number; locked: boolean }
  | { kind: "exit"; code: number | null; signal: string | null; closed?: true }
  | { kind: "closed"; reason: string; retry: boolean };

export interface TermTarget {
  host: string;
  pane: string;
}
export interface TermSize {
  cols: number;
  rows: number;
  view: boolean;
  scrollback?: number | undefined;
}
type TermList = { available: boolean; terms: TermInfo[] };

interface Viewer extends TermTarget {
  listener: (e: TermEvent) => void;
  scrollback: number | undefined;
  openedAt: number;
  inputs: number;
  bytes: number;
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export class TermService implements TermSink {
  private readonly repo: Repo;
  private readonly hub: RelayHub;
  private readonly bus: EventBus | undefined;
  private readonly now: () => number;
  private readonly lists = new Map<string, TermList>();
  /** `<host>/<viewId>` → 화면 */
  private readonly viewers = new Map<string, Viewer>();
  private readonly tickets = new Map<string, TermTarget & { exp: number }>();

  constructor(d: { repo: Repo; hub: RelayHub; bus?: EventBus; now?: () => number }) {
    this.repo = d.repo;
    this.hub = d.hub;
    this.bus = d.bus;
    this.now = d.now ?? Date.now;
    d.hub.setTermSink(this);
  }

  /** 기기마다 터미널 목록. 끊긴 기기·지킴이가 없는 기기는 available false */
  view(hosts: readonly { name: string; connected: boolean; revokedAt?: string | null }[]): ({ host: string; connected: boolean } & TermList)[] {
    return hosts.filter((h) => !h.revokedAt).map((h) => ({ host: h.name, connected: h.connected, ...(this.lists.get(h.name) ?? { available: false, terms: [] }) }));
  }

  async open(host: string, o: Omit<Extract<CoreToRelay, { t: "term.open" }>, "t" | "cmdId">, actor: string): Promise<TermOpenReply> {
    const r = await this.hub.openTerm(host, o);
    // 명령 글에는 열쇠가 들어 있을 수 있다 — 직접 적은 명령인지만 남긴다
    if (r.ok) this.repo.audit(actor, "cc.term.opened", `${host}/${r.pane}`, { command: !!o.command });
    return r;
  }

  async close(host: string, pane: string, actor: string): Promise<Delivery> {
    const r = await this.hub.closeTerm(host, pane);
    if (r.ok) this.repo.audit(actor, "cc.term.closed", `${host}/${pane}`, {});
    return r;
  }

  /** WebSocket 으로 붙기 전에 받는 한 번 쓰는 표(Access 뒤 POST 에서만 부른다) */
  issueTicket(t: TermTarget): string {
    const now = this.now();
    for (const [h, v] of this.tickets) if (v.exp < now) this.tickets.delete(h);
    const token = randomBytes(32).toString("base64url");
    this.tickets.set(sha(token), { host: t.host, pane: t.pane, exp: now + TICKET_TTL_MS });
    return token;
  }

  takeTicket(token: unknown): TermTarget | null {
    if (typeof token !== "string" || !token) return null;
    const h = sha(token);
    const t = this.tickets.get(h);
    this.tickets.delete(h);
    return t && t.exp >= this.now() ? { host: t.host, pane: t.pane } : null;
  }

  /** 화면 하나를 붙인다. 못 붙이면(relay 없음·옛 판) null */
  attach(t: TermTarget, size: TermSize, listener: (e: TermEvent) => void): string | null {
    const viewId = randomBytes(12).toString("base64url");
    this.viewers.set(`${t.host}/${viewId}`, { ...t, listener, scrollback: size.scrollback, openedAt: this.now(), inputs: 0, bytes: 0 });
    if (this.sendAttach(t, viewId, size)) return viewId;
    this.viewers.delete(`${t.host}/${viewId}`);
    return null;
  }

  /** 보기 ↔ 맞추기: 같은 화면으로 다시 붙는다(relay 가 앞 연결을 닫고 스냅숏을 새로 준다) */
  mode(host: string, viewId: string, size: Omit<TermSize, "scrollback">): boolean {
    const v = this.viewers.get(`${host}/${viewId}`);
    return !!v && this.sendAttach(v, viewId, { ...size, scrollback: v.scrollback });
  }

  private sendAttach(t: TermTarget, viewId: string, s: TermSize): boolean {
    return this.hub.sendTerm(t.host, { t: "term.attach", viewId, pane: t.pane, cols: s.cols, rows: s.rows, view: s.view, ...(s.scrollback !== undefined ? { scrollback: s.scrollback } : {}) });
  }

  input(host: string, viewId: string, data: string): boolean {
    const v = this.viewers.get(`${host}/${viewId}`);
    if (!v || !this.hub.sendTerm(host, { t: "term.input", viewId, data })) return false;
    v.inputs++;
    v.bytes += Buffer.byteLength(data, "utf8");
    return true;
  }

  resize(host: string, viewId: string, cols: number, rows: number): void {
    this.hub.sendTerm(host, { t: "term.resize", viewId, cols, rows });
  }

  flow(host: string, viewId: string, paused: boolean): void {
    this.hub.sendTerm(host, { t: "term.flow", viewId, paused });
  }

  leave(host: string, viewId: string): void {
    if (this.forget(host, viewId)) this.hub.sendTerm(host, { t: "term.detach", viewId });
  }

  private forget(host: string, viewId: string): Viewer | undefined {
    const key = `${host}/${viewId}`;
    const v = this.viewers.get(key);
    this.viewers.delete(key);
    // 보기만 한 화면은 남기지 않는다(폰이 자주 붙었다 떨어진다)
    if (v?.inputs) this.repo.audit("me", "cc.term.typed", `${v.host}/${v.pane}`, { inputs: v.inputs, bytes: v.bytes, ms: this.now() - v.openedAt });
    return v;
  }

  // ── relay 에서 온 것(TermSink) ──

  sessions(host: string, m: { available: boolean; sessions: TermInfo[] }): void {
    this.lists.set(host, { available: m.available, terms: m.sessions });
    this.bus?.pass("cc.terms", { host });
  }

  data(host: string, viewId: string, data: Uint8Array, size?: { cols: number; rows: number }): void {
    this.viewers.get(`${host}/${viewId}`)?.listener(size ? { kind: "snapshot", ...size, data } : { kind: "output", data });
  }

  state(host: string, m: { viewId: string; view: boolean; cols: number; rows: number; locked: boolean }): void {
    this.viewers.get(`${host}/${m.viewId}`)?.listener({ kind: "state", view: m.view, cols: m.cols, rows: m.rows, locked: m.locked });
  }

  closed(host: string, m: { viewId: string; reason: "ended" | "gone" | "lost"; code?: number | null | undefined; signal?: string | null | undefined; closed?: true | undefined }): void {
    this.forget(host, m.viewId)?.listener(
      m.reason === "ended"
        ? { kind: "exit", code: m.code ?? null, signal: m.signal ?? null, ...(m.closed ? { closed: true } : {}) }
        : { kind: "closed", reason: m.reason === "gone" ? t("coreWork.ccTermGone") : t("coreWork.ccTermLost"), retry: m.reason === "lost" },
    );
  }

  hostDown(host: string): void {
    for (const [key, v] of [...this.viewers]) {
      if (v.host !== host) continue;
      this.forget(host, key.slice(host.length + 1));
      v.listener({ kind: "closed", reason: t("coreWork.ccTermLost"), retry: true });
    }
    this.lists.delete(host);
    this.bus?.pass("cc.terms", { host });
  }
}
