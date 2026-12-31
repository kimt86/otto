// 기기의 터미널(O-120) — 「기기」와 「원격 접속」이 함께 쓴다. 지킴이 터미널 한 칸을 열거나, 이미 열린 칸을 돌려준다.
// 설치한 기기는 그 기기의 지킴이에서 셸을, 그 밖에는 이 맥의 지킴이에서 ssh 한 줄을 연다. 그 한 줄은 core 가 만든 것뿐이다(브라우저가 보낸 글을 넣지 않는다).
// ssh 를 저절로 다시 치지 않는다: 이 맥이 다시 켜져 되살아난 칸은 이 맥의 셸이라 「끊김」으로 두고, 사용자가 다시 누를 때 새 칸을 연다.
import { randomBytes } from "node:crypto";
import type { TermInfo } from "@otto/shared";
import { MACHINE_SELF } from "@otto/shared/machines";
import type { TermService } from "../cc/term.ts";

export interface TermPlace {
  /** TermInfo.machine — 기기 id · self · tailnet:<이름> */
  machine: string;
  name: string;
  /** 칸을 열 relay */
  host: string;
  /** ssh 한 줄. null 이면 그 host 의 로그인 셸 */
  run: string | null;
}
export type MachineTermReply = { ok: true; host: string; pane: string; reused: boolean } | { ok: false; error: string };

/** 연 칸이 relay 의 목록에 실릴 때까지 — 이 안에 또 누르면 같은 칸이다 */
const SETTLE_MS = 1_000;
const SIZE = { cols: 120, rows: 36 };

const alive = (t: TermInfo, ssh: boolean) => !t.exited && !(ssh && t.restored);

export class MachineTerms {
  private readonly terms: TermService;
  private readonly marked = new Set<string>();
  private cuts = "";
  private readonly opening = new Map<string, Promise<MachineTermReply>>();

  constructor(terms: TermService) {
    this.terms = terms;
  }

  private of(host: string, machine: string): TermInfo[] {
    const h = this.terms.view([{ name: host, connected: true }])[0]!;
    return h.available ? h.terms.filter((t) => t.machine === machine).sort((a, b) => b.startedAt.localeCompare(a.startedAt)) : [];
  }

  /** 그 host 의 지킴이가 터미널을 열 수 있는가 */
  ready(host: string): boolean {
    return this.terms.view([{ name: host, connected: true }])[0]!.available;
  }

  /** 마지막에 연 ssh 가 끊긴 채인가. 사용자가 끝낸 것은 끊긴 것이 아니다(ssh 가 끊기면 255) */
  cut(host: string, machine: string): boolean {
    const mine = this.of(host, machine);
    const last = mine[0];
    return !!last && !mine.some((t) => alive(t, true)) && (!last.exited || (!last.exited.closed && (last.exited.code === null || last.exited.code === 255)));
  }

  /**
   * 이 맥의 목록이 바뀌었다. 되살아난 ssh 칸은 이 맥의 셸인데 이름은 그 기기다 — 엉뚱한 기기에 명령을 치지 않게 이름에 끊겼다고 적는다.
   * 끊긴 기기가 달라졌으면 true.
   */
  seen(host: string, rename: (pane: string, label: string) => Promise<{ ok: boolean }>, label: (name: string) => string): boolean {
    const mine = this.terms.view([{ name: host, connected: true }])[0]!.terms.filter((t) => t.machine && t.machine !== MACHINE_SELF);
    for (const t of mine) {
      if (!t.restored || t.exited || this.marked.has(t.pane)) continue;
      this.marked.add(t.pane);
      const to = label(t.label ?? "").slice(0, 100);
      // 이미 적었으면(core 를 다시 켠 뒤) 그대로 둔다
      if (t.label && !t.label.endsWith(label(""))) void rename(t.pane, to).then((r) => r.ok || this.marked.delete(t.pane), () => this.marked.delete(t.pane));
    }
    const cuts = [...new Set(mine.map((t) => t.machine!))].filter((id) => this.cut(host, id)).sort().join();
    const changed = cuts !== this.cuts;
    this.cuts = cuts;
    return changed;
  }

  /** 열쇠 등록. 그 기기의 ssh 칸과 섞이지 않게 기기 표시는 달지 않는다 */
  key(p: { id: string; name: string; host: string; line: string }, actor: string): Promise<MachineTermReply> {
    const task = `key:${p.id}`;
    const at = `${p.host}/${task}`;
    const now = this.opening.get(at);
    if (now) return now.then((r) => (r.ok ? { ...r, reused: true } : r));
    const live = this.terms.view([{ name: p.host, connected: true }])[0]!.terms.find((t) => t.task === task && !t.exited && !t.restored);
    if (live) return Promise.resolve({ ok: true, host: p.host, pane: live.pane, reused: true });
    return this.make(at, p.host, { task, label: p.name.slice(0, 100), key: `key:${randomBytes(12).toString("base64url")}`, command: `${p.line}; exit` }, actor);
  }

  open(p: TermPlace, actor: string): Promise<MachineTermReply> {
    const at = `${p.host}/${p.machine}`;
    const now = this.opening.get(at);
    if (now) return now.then((r) => (r.ok ? { ...r, reused: true } : r));
    const live = this.of(p.host, p.machine).find((t) => alive(t, p.run !== null));
    if (live) return Promise.resolve({ ok: true, host: p.host, pane: live.pane, reused: true });
    return this.make(at, p.host, { machine: p.machine, label: p.name.slice(0, 100), key: `machine:${randomBytes(12).toString("base64url")}`, ...(p.run === null ? {} : { command: p.run }) }, actor);
  }

  private make(at: string, host: string, o: Omit<Parameters<TermService["open"]>[1], "cols" | "rows">, actor: string): Promise<MachineTermReply> {
    const made = this.terms.open(host, { ...SIZE, ...o }, actor).then((r): MachineTermReply => (r.ok ? { ok: true, host, pane: r.pane, reused: false } : { ok: false, error: r.error }));
    this.opening.set(at, made);
    const done = () => void this.opening.delete(at);
    made.then((r) => (r.ok ? setTimeout(done, SETTLE_MS).unref() : done()), done);
    return made;
  }
}
