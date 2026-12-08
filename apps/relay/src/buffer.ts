// 이벤트 버퍼: core 와 끊겨 있어도 hook 이벤트를 잃지 않게 파일에 쌓아 두고, core 가 받았다고(ack) 한 것만 지운다.
//   events.jsonl — 한 줄에 이벤트 하나 {seq, at, ev}. 덧붙이기만 하고, ack 된 줄이 쌓이면 통째로 다시 쓴다.
//   state.json   — {epoch, ackedSeq}. epoch 는 버퍼를 새로 만들 때 정해져서, core 가 seq 를 처음부터 다시 세야 하는지 안다.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { HookEvent } from "@otto/shared";

export interface Entry {
  seq: number;
  at: string;
  ev: HookEvent;
}

interface State {
  epoch: string;
  ackedSeq: number;
}

/** 이보다 많이 쌓이면 가장 오래된 것부터 버린다(core 가 오래 꺼져 있을 때 디스크가 무한히 커지지 않게) */
const MAX_ENTRIES = 20_000;
/** ack 된 줄이 이만큼 쌓이면 파일을 다시 쓴다 */
const COMPACT_AFTER = 200;

export class EventBuffer {
  private readonly eventsFile: string;
  private readonly stateFile: string;
  private state: State;
  private entries: Entry[] = [];
  private nextSeq: number;
  private ackedInFile = 0;
  /** 넘쳐서 버린 개수(로그용) */
  dropped = 0;

  constructor(dir: string) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.eventsFile = path.join(dir, "events.jsonl");
    this.stateFile = path.join(dir, "state.json");
    this.state = this.loadState();
    let maxSeq = this.state.ackedSeq;
    if (existsSync(this.eventsFile)) {
      for (const line of readFileSync(this.eventsFile, "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          const raw = JSON.parse(line) as Entry;
          const ev = HookEvent.parse(raw.ev);
          maxSeq = Math.max(maxSeq, raw.seq);
          if (raw.seq > this.state.ackedSeq) this.entries.push({ seq: raw.seq, at: raw.at, ev });
          else this.ackedInFile++;
        } catch {
          // 쓰다가 끊긴 마지막 줄 등은 버린다
        }
      }
    }
    this.nextSeq = maxSeq + 1;
  }

  get epoch(): string {
    return this.state.epoch;
  }

  get size(): number {
    return this.entries.length;
  }

  append(at: string, ev: HookEvent): Entry {
    const e: Entry = { seq: this.nextSeq++, at, ev };
    appendFileSync(this.eventsFile, `${JSON.stringify(e)}\n`, { mode: 0o600 });
    this.entries.push(e);
    if (this.entries.length > MAX_ENTRIES) {
      const n = this.entries.length - MAX_ENTRIES;
      this.dropped += n;
      this.ack(this.entries[n - 1]!.seq);
    }
    return e;
  }

  /** core 가 seq 까지 받았다 */
  ack(seq: number): void {
    if (seq <= this.state.ackedSeq) return;
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.seq > seq);
    this.ackedInFile += before - this.entries.length;
    this.state = { ...this.state, ackedSeq: seq };
    this.saveState();
    if (this.ackedInFile >= COMPACT_AFTER || this.entries.length === 0) this.compact();
  }

  /** seq 다음부터 보낼 것 */
  after(seq: number): Entry[] {
    return this.entries.filter((e) => e.seq > seq);
  }

  private compact(): void {
    const tmp = `${this.eventsFile}.tmp`;
    writeFileSync(tmp, this.entries.map((e) => `${JSON.stringify(e)}\n`).join(""), { mode: 0o600 });
    renameSync(tmp, this.eventsFile);
    this.ackedInFile = 0;
  }

  private loadState(): State {
    try {
      const s = JSON.parse(readFileSync(this.stateFile, "utf8")) as State;
      if (typeof s.epoch === "string" && s.epoch.length >= 8 && Number.isInteger(s.ackedSeq)) return s;
    } catch {
      // 없거나 깨졌으면 새로 시작한다
    }
    // 상태 파일을 잃었으면 남은 이벤트 파일의 seq 와 섞이지 않게 버퍼도 새로 시작한다
    if (existsSync(this.eventsFile)) renameSync(this.eventsFile, `${this.eventsFile}.orphan-${Date.now()}`);
    const s = { epoch: randomUUID(), ackedSeq: 0 };
    writeFileSync(this.stateFile, JSON.stringify(s), { mode: 0o600 });
    return s;
  }

  private saveState(): void {
    const tmp = `${this.stateFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
    renameSync(tmp, this.stateFile);
  }
}
