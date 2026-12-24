// OTTO 전용 셸 (core 쪽). 사용자가 웹에서 맥의 zsh 에 직접 명령을 친다(relay 가 띄운 셸, apps/relay/src/shell.ts).
// 사용자가 직접 하는 조작이라 승인 없이 바로 가고, 감사 로그에는 시작·끝·보는 동안의 입력 횟수·바이트만 남긴다(키 내용은 안 남김).
// OTTO(에이전트)에게는 이 기능을 주지 않는다 — 셸 명령은 승인 카드로도 열지 않는다.
// 한 셸은 한 화면에서만 본다: 다른 창에서 열면 앞 창은 "다른 창에서 열림"으로 닫힌다.
// 화면은 웹 리스너 WebSocket(cc/shell-ws.ts, ttyd 식 이진 프레임)으로 붙는다. 붙기 전에 Access 뒤 POST 로 한 번 쓰는 표(ticket)를 받는다.
import { createHash, randomBytes } from "node:crypto";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { RelayHub, ShellListReply, ShellSink } from "./hub.ts";

/** out.data: UTF-8 바이트(relay 가 보낸 한 덩어리 — 글자 중간에서 잘리지 않는다) */
export type ShellEvent = { kind: "out"; data: Uint8Array; replay: boolean } | { kind: "exit"; reason: string } | { kind: "closed"; reason: string };

interface Viewer {
  listener: (e: ShellEvent) => void;
  actor: string;
  openedAt: number;
  inputs: number;
  bytes: number;
}

export type ShellOpen = { ok: true; shellId: string; created: boolean } | { ok: false; error: string };

/** 한 번 쓰는 표가 가리키는 것: 어느 맥의 어느 셸(null 이면 새 셸 — cwd 에서) */
export interface ShellTicket {
  host: string;
  shellId: string | null;
  cwd?: string;
  /** 새 셸을 띄우자마자 칠 한 줄(원격 접속의 ssh, O-115). core 가 만든 것만 — 브라우저가 보낸 글을 넣지 않는다 */
  run?: string;
}
/** 표는 이 안에 한 번만 쓸 수 있다(받아쓰기 dictate.ts 와 같은 60초) */
export const TICKET_TTL_MS = 60_000;

const key = (host: string, shellId: string) => `${host}/${shellId}`;
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export class ShellService implements ShellSink {
  private readonly repo: Repo;
  private readonly hub: RelayHub;
  private readonly viewers = new Map<string, Viewer>();
  private readonly now: () => number;
  private readonly bus: EventBus | undefined;
  /** 표 해시 → 표(값은 들고 있지 않는다) */
  private readonly tickets = new Map<string, ShellTicket & { exp: number }>();

  constructor(deps: { repo: Repo; hub: RelayHub; bus?: EventBus; now?: () => number }) {
    this.repo = deps.repo;
    this.hub = deps.hub;
    this.bus = deps.bus;
    this.now = deps.now ?? Date.now;
    deps.hub.setShellSink(this);
  }

  /** 웹 화면이 WebSocket 으로 붙기 전에 받는 한 번 쓰는 표(Access 뒤 POST 에서만 부른다) */
  issueTicket(t: ShellTicket): string {
    const now = this.now();
    for (const [h, v] of this.tickets) if (v.exp < now) this.tickets.delete(h);
    const token = randomBytes(32).toString("base64url");
    this.tickets.set(sha(token), { ...t, exp: now + TICKET_TTL_MS });
    return token;
  }

  /** 표가 맞으면 지우고 돌려준다(한 번만) */
  takeTicket(token: unknown): ShellTicket | null {
    if (typeof token !== "string" || !token) return null;
    const h = sha(token);
    const t = this.tickets.get(h);
    this.tickets.delete(h);
    if (!t || t.exp < this.now()) return null;
    const { exp: _exp, ...rest } = t;
    return rest;
  }

  list(host: string): Promise<ShellListReply> {
    return this.hub.listShells(host);
  }

  /** shellId 가 없으면 새 셸(cwd 가 있으면 거기서). 있으면 다시 붙는다(relay 가 지난 출력을 보내 준다). */
  open(
    host: string,
    shellId: string | null,
    size: { cols: number; rows: number },
    actor: string,
    listener: (e: ShellEvent) => void,
    cwd?: string,
  ): ShellOpen {
    const created = shellId === null;
    const id = shellId ?? randomBytes(12).toString("base64url");
    const at = created && cwd ? { cwd } : {};
    if (!this.hub.sendShell(host, { t: "shell.open", shellId: id, ...size, ...at })) return { ok: false, error: t("coreWork.ccRelayNotConnected", { host }) };
    const k = key(host, id);
    const prev = this.viewers.get(k);
    if (prev) {
      this.left(host, id, prev, "다른 창에서 열림"); // i18n-ignore — 감사 로그 까닭
      prev.listener({ kind: "closed", reason: t("coreWork.ccShellOpenedElsewhere") });
    }
    this.viewers.set(k, { listener, actor, openedAt: this.now(), inputs: 0, bytes: 0 });
    if (created) {
      this.repo.audit(actor, "cc.shell.started", k, { ...size, ...at });
      this.changed(host);
    }
    return { ok: true, shellId: id, created };
  }

  /** 키 입력. 지금 그 셸을 보고 있는 화면에서만. */
  input(host: string, shellId: string, data: string): boolean {
    const v = this.viewers.get(key(host, shellId));
    if (!v || !data) return false;
    if (!this.hub.sendShell(host, { t: "shell.input", shellId, data })) return false;
    v.inputs++;
    v.bytes += Buffer.byteLength(data, "utf8");
    return true;
  }

  /** 흐름 제어(화면이 못 따라감 → paused). 지금 그 셸을 보고 있는 화면에서만, relay 가 아는 때만 간다 */
  flow(host: string, shellId: string, listener: (e: ShellEvent) => void, paused: boolean): boolean {
    const v = this.viewers.get(key(host, shellId));
    if (!v || v.listener !== listener) return false;
    return this.hub.sendShell(host, { t: "shell.flow", shellId, paused });
  }

  resize(host: string, shellId: string, size: { cols: number; rows: number }): boolean {
    if (!this.viewers.has(key(host, shellId))) return false;
    return this.hub.sendShell(host, { t: "shell.resize", shellId, ...size });
  }

  /** 화면이 떠남(셸은 relay 에 남는다). 그 사이 다른 창이 열었으면 아무것도 안 한다. */
  leave(host: string, shellId: string, listener: (e: ShellEvent) => void): void {
    const v = this.viewers.get(key(host, shellId));
    if (!v || v.listener !== listener) return;
    this.left(host, shellId, v, "화면을 떠남"); // i18n-ignore — 감사 로그 까닭
    this.hub.sendShell(host, { t: "shell.detach", shellId });
  }

  kill(host: string, shellId: string, actor: string): boolean {
    if (!this.hub.sendShell(host, { t: "shell.kill", shellId })) return false;
    this.repo.audit(actor, "cc.shell.killed", key(host, shellId), {});
    this.changed(host);
    return true;
  }

  output(host: string, shellId: string, data: Uint8Array, replay: boolean): void {
    this.viewers.get(key(host, shellId))?.listener({ kind: "out", data, replay });
  }

  exit(host: string, shellId: string, code: number | null, reason: string): void {
    const k = key(host, shellId);
    this.repo.audit("core", "cc.shell.ended", k, { code, reason });
    this.changed(host);
    const v = this.viewers.get(k);
    if (!v) return;
    this.left(host, shellId, v, reason);
    v.listener({ kind: "exit", reason });
  }

  hostDown(host: string): void {
    for (const [k, v] of [...this.viewers]) {
      if (!k.startsWith(`${host}/`)) continue;
      const shellId = k.slice(host.length + 1);
      this.left(host, shellId, v, "relay 끊김"); // i18n-ignore — 감사 로그 까닭
      v.listener({ kind: "closed", reason: t("coreWork.ccShellRelayLost", { host }) });
    }
  }

  /** 웹 사이드바의 "떠 있는 터미널" 목록을 다시 읽게 */
  private changed(host: string): void {
    this.bus?.publish("cc.shells_changed", { host });
  }

  private left(host: string, shellId: string, v: Viewer, reason: string): void {
    const k = key(host, shellId);
    if (this.viewers.get(k) === v) this.viewers.delete(k);
    this.repo.audit(v.actor, "cc.shell.viewed", k, { reason, inputs: v.inputs, bytes: v.bytes, seconds: Math.round((this.now() - v.openedAt) / 1000) });
  }
}
