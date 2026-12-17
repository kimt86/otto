// 목소리 알아보기(O-63, 2026-12-15 사용자): 확정 문장의 소리를 화자별로 모아 목소리 특징(voiceprint.ts)을 내고, 아는 사람이면 문장에 그 목소리를 붙인다.
// - Soniox 화자 번호는 연결마다 새로 매겨져 이름을 붙일 자리가 못 된다 → 문장마다(voice_segments) 목소리 번호(voices)를 붙인다.
// - voices 한 줄 = 목소리 하나. 이름이 없으면 「모르는 목소리」 무리. 이름을 붙이면 그 무리의 지난 문장에도 그대로 보인다.
//   같은 사람이 여러 줄일 수 있다(마이크마다 소리가 달라서 — 이름으로 묶어 본다).
// - 이름표 붙인 옛 조각(voices.ts labels.json)에서 사람마다 source=samples 한 줄을 만든다. 「모름」은 쓰지 않는다.
// - 확실할 때만: 이름 있는 목소리와 NAMED 이상이고 다른 이름보다 MARGIN 넘게 가까울 때. 애매하면(AMBIG~NAMED) 아무것도 안 붙인다.
// - 자동으로 맞힌 것으로 이름 있는 목소리를 바꾸지 않는다(틀린 것이 쌓이지 않게) — 사람이 붙이거나 고친 것만 쓴다.
// - 특징·소리 조각은 data 안에만 있고 밖으로 보내지 않는다. 문장이 보관 기한에 지워지면 그 특징도 지워진다(FK).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import path from "node:path";
import type { ListenSegment, Repo } from "../db/repo.ts";
import { normalize, RATE, wav } from "./segmenter.ts";
import { cosine, VOICE_DIM, type VoiceEmbedder } from "./voiceprint.ts";
import type { VoiceSamples } from "./voices.ts";

export const NAMED = 0.55;
const AMBIG = 0.45;
const MARGIN = 0.05;
/** 모르는 목소리끼리 같은 무리로 볼 기준, 무리 둘을 합칠 기준 */
const JOIN = 0.55;
const MERGE = 0.65;
/** 이보다 짧은 소리로는 판단하지 않는다(실측한 조각이 3~6초) */
export const MIN_MS = 3000;
/** 모인 소리가 이만큼이면 바로 판단 */
const FULL_MS = 10_000;
/** 마지막 문장 뒤 이만큼 조용하면 판단 */
const IDLE_MS = 8000;
/** 새 「모르는 목소리」 무리는 이만큼은 돼야 만든다 */
const NEW_MS = 4000;
/** 「누구인가요?」 하고 물을 만큼 자주 들린 목소리 */
const ASK_TURNS = 3;
const ASK_SECS = 20;
const ASK_MAX = 12;
const CLIP_MS = 8000;
const DAY = 86_400_000;
/** 이름이 아닌 답(목소리 칸 기본 낱말) — 다시 묻지 않는다 */
const NOT_A_NAME = new Set(["모름", "Unknown"]); // i18n-ignore — 저장된 값

export interface Voice {
  id: number;
  name: string | null;
  source: "samples" | "heard";
  turns: number;
  secs: number;
  text: string;
  dismissed: boolean;
  lastAt: string;
}
type Full = Voice & { vec: Float32Array };

const toBlob = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const toVec = (b: Uint8Array) => new Float32Array(new Uint8Array(b).buffer);
const add = (a: Float32Array, b: Float32Array) => a.map((x, i) => x + b[i]!);

/** 목소리 장부(표 voices·voice_segments — db.ts v45) */
export class VoiceBook {
  private readonly db: DatabaseSync;
  private readonly dir: string;
  private readonly now: () => number;
  private cache: Full[] | null = null;
  constructor(db: DatabaseSync, dataDir: string, now: () => number = Date.now) {
    this.db = db;
    this.dir = path.join(dataDir, "voice", "heard");
    this.now = now;
  }

  private all(): Full[] {
    return (this.cache ??= (this.db.prepare("SELECT * FROM voices ORDER BY id").all() as Record<string, unknown>[]).map((r) => ({
      id: Number(r.id),
      name: (r.name as string | null) ?? null,
      source: r.source as Voice["source"],
      turns: Number(r.turns),
      secs: Number(r.secs),
      text: String(r.text),
      dismissed: r.dismissed === 1,
      lastAt: String(r.last_at),
      vec: toVec(r.vec as Uint8Array),
    })));
  }
  private changed(): void {
    this.cache = null;
  }
  private iso(): string {
    return new Date(this.now()).toISOString();
  }

  get(id: number): Voice | null {
    const v = this.all().find((x) => x.id === id);
    if (!v) return null;
    const { vec: _vec, ...rest } = v;
    return rest;
  }

  private insert(o: { name: string | null; source: Voice["source"]; vec: Float32Array; turns: number; secs: number; text: string; at: string }): number {
    const r = this.db
      .prepare("INSERT INTO voices (name, source, vec, turns, secs, text, dismissed, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?) RETURNING id")
      .get(o.name, o.source, toBlob(o.vec), o.turns, o.secs, o.text, this.iso(), o.at) as { id: number };
    this.changed();
    return r.id;
  }

  /** 이 특징은 누구인가. new: 처음 듣는 목소리, null: 애매함 */
  match(vec: Float32Array): { id: number; score: number } | "new" | null {
    const xs = this.all().map((v) => ({ v, s: cosine(vec, v.vec) })).sort((a, b) => b.s - a.s);
    const named = xs.find((x) => x.v.name && !x.v.dismissed);
    const other = named && xs.find((x) => x.v.name && !x.v.dismissed && x.v.name !== named.v.name);
    const loose = xs.find((x) => !x.v.name || x.v.dismissed);
    if (named && named.s >= NAMED && (!other || named.s - other.s >= MARGIN) && (!loose || named.s >= loose.s - MARGIN)) return { id: named.v.id, score: named.s };
    if (loose && loose.s >= JOIN) return { id: loose.v.id, score: loose.s };
    return named && named.s >= AMBIG ? null : "new";
  }

  /** 한 화자가 이어 말한 소리 하나(특징)를 장부에 넣고 그 문장들에 목소리를 붙인다. 붙인 목소리 번호, 애매하면 null */
  assign(o: { vec: Float32Array; secs: number; segmentIds: number[]; pcm: Int16Array; text: string; at: string }): number | null {
    const m = this.match(o.vec);
    if (m === null || (m === "new" && o.secs * 1000 < NEW_MS)) return null;
    let id: number;
    if (m === "new") {
      id = this.insert({ name: null, source: "heard", vec: o.vec, turns: 1, secs: o.secs, text: o.text.slice(0, 60), at: o.at });
      this.clip(id, o.pcm);
    } else {
      id = m.id;
      const v = this.all().find((x) => x.id === id)!;
      const grow = v.source === "heard" && !v.name;
      this.db.prepare("UPDATE voices SET vec = ?, turns = turns + 1, secs = secs + ?, last_at = MAX(last_at, ?) WHERE id = ?").run(toBlob(grow ? add(v.vec, o.vec) : v.vec), o.secs, o.at, id);
      this.changed();
    }
    this.link(id, o.segmentIds, o.vec, m === "new" ? 1 : m.score);
    return m !== "new" && !this.get(id)!.name ? this.merge(id) : id;
  }

  /** 이미 판단한 화자의 짧은 뒷말 — 특징 없이 같은 목소리로 */
  follow(id: number, segmentIds: number[]): void {
    if (this.get(id)) this.link(id, segmentIds, null, null);
  }

  private link(id: number, segmentIds: number[], vec: Float32Array | null, score: number | null): void {
    const q = this.db.prepare("INSERT OR REPLACE INTO voice_segments (segment_id, voice_id, score, vec) SELECT id, ?, ?, ? FROM listen_segments WHERE id = ?");
    for (const s of segmentIds) q.run(id, score, vec ? toBlob(vec) : null, s);
  }

  /** 커 가며 같은 사람으로 보이게 된 모르는 무리는 큰 쪽으로 합친다 */
  private merge(id: number): number {
    const v = this.all().find((x) => x.id === id)!;
    const o = this.all().find((x) => x.id !== id && x.source === "heard" && !x.name && cosine(x.vec, v.vec) >= MERGE);
    if (!o) return id;
    const [keep, gone] = v.secs >= o.secs ? [v, o] : [o, v];
    this.db.prepare("UPDATE voice_segments SET voice_id = ? WHERE voice_id = ?").run(keep.id, gone.id);
    this.db
      .prepare("UPDATE voices SET vec = ?, turns = turns + ?, secs = secs + ?, last_at = MAX(last_at, ?) WHERE id = ?")
      .run(toBlob(add(keep.vec, gone.vec)), gone.turns, gone.secs, gone.lastAt, keep.id);
    this.remove(gone.id);
    return keep.id;
  }

  private remove(id: number): void {
    this.db.prepare("DELETE FROM voice_segments WHERE voice_id = ?").run(id);
    this.db.prepare("DELETE FROM voices WHERE id = ?").run(id);
    rmSync(this.clipPath(id), { force: true });
    this.changed();
  }

  /**
   * 소리 조각(clipPath)에 든 말(2026-12-17 사용자 「이름 붙이기에서 음성이랑 자막이 안 맞아」): 조각은 그 목소리를 처음 판단한 소리 묶음의 앞 CLIP_MS 다.
   * 그 판단의 문장들(첫 문장과 같은 특징 vec)을 시각 순으로, 길이를 더해 CLIP_MS 에 닿을 때까지. 넘쳐 잘린 문장이 있으면 cut. 문장이 지워졌으면(보관 기한) null.
   */
  clipText(id: number): { text: string; cut: boolean } | null {
    const rows = this.db
      .prepare(
        `SELECT v.vec, s.start_at, s.end_at, s.text FROM voice_segments v JOIN listen_segments s ON s.id = v.segment_id
         WHERE v.voice_id = ? AND v.vec IS NOT NULL ORDER BY s.start_at LIMIT 40`,
      )
      .all(id) as { vec: Uint8Array; start_at: string; end_at: string; text: string }[];
    if (!rows.length) return null;
    const first = Buffer.from(rows[0]!.vec).toString("base64");
    const out: string[] = [];
    let ms = 0;
    let cut = false;
    for (const r of rows) {
      if (Buffer.from(r.vec).toString("base64") !== first) break;
      if (ms >= CLIP_MS) {
        cut = true;
        break;
      }
      out.push(r.text.trim());
      ms += Math.max(0, Date.parse(r.end_at) - Date.parse(r.start_at));
      if (ms > CLIP_MS) cut = true;
    }
    const text = out.filter(Boolean).join(" ");
    return text ? { text, cut } : null;
  }

  clipPath(id: number): string {
    return path.join(this.dir, `${Math.trunc(id)}.wav`);
  }
  private clip(id: number, pcm: Int16Array): void {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileSync(this.clipPath(id), wav(normalize(pcm.slice(0, (CLIP_MS * RATE) / 1000))), { mode: 0o600 });
  }

  /** 이름 붙이기. 「모름」이면 다시 묻지 않는다. 빈 이름은 이름을 뗀다. 없는 번호면 false */
  setName(id: number, name: string | null): boolean {
    if (!this.get(id)) return false;
    const n = name?.replace(/\s+/g, " ").trim() ?? "";
    const skip = NOT_A_NAME.has(n);
    this.db.prepare("UPDATE voices SET name = ?, dismissed = ? WHERE id = ?").run(n && !skip ? n : null, skip ? 1 : 0, id);
    this.changed();
    return true;
  }

  /**
   * 대화 안에서 고치기: 이 목소리가 붙은 그 대화들의 문장을 다른 사람으로. 고친 소리의 특징은 그 사람 것으로 배운다.
   * 이름이 없던 목소리면 그 목소리에 이름을 붙인다. 빈 이름이면 그 문장들에서 목소리를 뗀다.
   */
  correct(id: number, conversationIds: number[], name: string): boolean {
    const v = this.get(id);
    if (!v || !conversationIds.length) return false;
    const n = name.replace(/\s+/g, " ").trim();
    if (n === v.name) return true;
    if (!v.name && n) return this.setName(id, n);
    // 같은 이름의 목소리가 여럿이면(마이크마다) 화면에는 한 사람이다 — 함께 고친다
    const ids = v.name ? this.all().filter((x) => x.name === v.name).map((x) => x.id) : [id];
    const marks = (xs: number[]) => xs.map(() => "?").join(",");
    const rows = this.db
      .prepare(
        `SELECT v.segment_id, v.vec, s.start_at, s.end_at, s.text FROM voice_segments v JOIN listen_segments s ON s.id = v.segment_id
         WHERE v.voice_id IN (${marks(ids)}) AND s.conversation_id IN (${marks(conversationIds)}) ORDER BY s.start_at`,
      )
      .all(...ids, ...conversationIds) as { segment_id: number; vec: Uint8Array | null; start_at: string; end_at: string; text: string }[];
    if (!rows.length) return false;
    if (!n || NOT_A_NAME.has(n)) {
      const del = this.db.prepare("DELETE FROM voice_segments WHERE segment_id = ?");
      for (const r of rows) del.run(r.segment_id);
      return true;
    }
    // 한 판단에서 나온 문장들은 특징이 같다 — 한 번만 센다
    const uniq = [...new Map(rows.filter((r) => r.vec).map((r) => [Buffer.from(r.vec!).toString("base64"), toVec(r.vec!)])).values()];
    const sum = uniq.length ? uniq.reduce(add, new Float32Array(VOICE_DIM)) : null;
    const secs = rows.reduce((s, r) => s + (Date.parse(r.end_at) - Date.parse(r.start_at)) / 1000, 0);
    const same = this.all().filter((x) => x.name === n);
    const near = sum && same.filter((x) => x.source === "heard").map((x) => ({ x, s: cosine(x.vec, sum) })).sort((a, b) => b.s - a.s)[0];
    let to: number;
    if (near && near.s >= AMBIG) {
      to = near.x.id;
      this.db.prepare("UPDATE voices SET vec = ?, turns = turns + ?, secs = secs + ? WHERE id = ?").run(toBlob(add(near.x.vec, sum!)), uniq.length, secs, to);
      this.changed();
    } else if (sum) to = this.insert({ name: n, source: "heard", vec: sum, turns: uniq.length, secs, text: rows[0]!.text.slice(0, 60), at: rows.at(-1)!.end_at });
    else if (same[0]) to = same[0].id;
    else return false;
    const up = this.db.prepare("UPDATE voice_segments SET voice_id = ?, score = NULL WHERE segment_id = ?");
    for (const r of rows) up.run(to, r.segment_id);
    return true;
  }

  /** 문장 번호 → 목소리(모름으로 답한 것은 뺀다). 같은 이름은 그 안에서 가장 작은 번호 하나로 */
  ofSegments(conversationIds: number[]): Map<number, { id: number; name: string | null }> {
    if (!conversationIds.length) return new Map();
    const rows = this.db
      .prepare(
        `SELECT s.id AS seg, v.id, v.name FROM voice_segments x JOIN voices v ON v.id = x.voice_id JOIN listen_segments s ON s.id = x.segment_id
         WHERE v.dismissed = 0 AND s.conversation_id IN (${conversationIds.map(() => "?").join(",")})`,
      )
      .all(...conversationIds) as { seg: number; id: number; name: string | null }[];
    const first = new Map<string, number>();
    for (const r of rows) if (r.name) first.set(r.name, Math.min(first.get(r.name) ?? r.id, r.id));
    return new Map(rows.map((r) => [r.seg, { id: r.name ? first.get(r.name)! : r.id, name: r.name }]));
  }

  /** 자주 들리는데 이름이 없는 목소리(많이 들린 차례) */
  unknown(): Voice[] {
    return this.all()
      .filter((v) => !v.name && !v.dismissed && v.turns >= ASK_TURNS && v.secs >= ASK_SECS)
      .sort((a, b) => b.secs - a.secs)
      .slice(0, ASK_MAX)
      .map(({ vec: _vec, ...v }) => v);
  }
  names(): string[] {
    return [...new Set(this.all().filter((v) => v.name && !v.dismissed).map((v) => v.name!))];
  }

  /** 이름표 붙인 옛 조각에서 만든 목소리를 새로(사람마다 하나, 조각 2개 이상) */
  seed(people: Map<string, { vecs: Float32Array[]; secs: number }>): void {
    const old = this.all().filter((v) => v.source === "samples");
    for (const v of old) if (!people.has(v.name ?? "")) this.remove(v.id);
    for (const [name, p] of people) {
      const vec = p.vecs.reduce(add, new Float32Array(VOICE_DIM));
      const v = old.find((x) => x.name === name);
      if (v) this.db.prepare("UPDATE voices SET vec = ? WHERE id = ?").run(toBlob(vec), v.id);
      else this.insert({ name, source: "samples", vec, turns: p.vecs.length, secs: p.secs, text: "", at: this.iso() });
    }
    this.changed();
  }

  /** 오래된 모르는 목소리 지우기: 스친 것은 7일, 나머지는 30일 */
  sweep(): number {
    const t = this.now();
    const gone = this.all().filter((v) => !v.name && !v.dismissed && t - Date.parse(v.lastAt) > (v.secs < ASK_SECS ? 7 : 30) * DAY);
    for (const v of gone) this.remove(v.id);
    return gone.length;
  }
}

interface Pool {
  key: string;
  pcm: Int16Array[];
  ms: number;
  segs: ListenSegment[];
  at: number;
}

const concat = (xs: Int16Array[]) => {
  const out = new Int16Array(xs.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of xs) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};

/** 실시간: 확정 문장과 그 소리를 화자별로 모았다가 판단한다 */
export class VoiceTracker {
  private readonly book: VoiceBook;
  private readonly model: VoiceEmbedder;
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  private readonly onNamed: (conversationId: number) => void;
  private readonly pools = new Map<string, Pool>();
  /** 화자(기기·연결·번호) → 이미 판단한 목소리 */
  private readonly known = new Map<string, number>();
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(book: VoiceBook, model: VoiceEmbedder, o: { now?: () => number; log?: (m: string) => void; onNamed?: (conversationId: number) => void } = {}) {
    this.book = book;
    this.model = model;
    this.now = o.now ?? Date.now;
    this.log = o.log ?? (() => {});
    this.onNamed = o.onNamed ?? (() => {});
  }

  add(deviceId: string, seg: ListenSegment, pcm: Int16Array): void {
    if (!seg.speaker || seg.stream === null) return;
    // 연결 번호는 core 를 다시 켜면 처음부터라 대화 번호까지 열쇠에 넣는다
    const key = `${deviceId}|${seg.conversationId}|${seg.stream}|${seg.speaker}`;
    const p = this.pools.get(key) ?? { key, pcm: [], ms: 0, segs: [], at: 0 };
    p.pcm.push(pcm);
    p.ms += (pcm.length / RATE) * 1000;
    p.segs.push(seg);
    p.at = this.now();
    this.pools.set(key, p);
    if (p.ms >= FULL_MS) this.finish(p);
  }

  /** 말이 멈춘 화자를 판단(몇 초마다 부른다). all: 닫을 때 */
  tick(all = false): void {
    for (const p of [...this.pools.values()]) if (all || this.now() - p.at >= IDLE_MS) this.finish(p);
  }

  private finish(p: Pool): void {
    this.pools.delete(p.key);
    this.queue = this.queue.then(() => this.judge(p)).catch((e: unknown) => this.log(`목소리 판단 실패: ${e instanceof Error ? e.message.slice(0, 200) : "?"}`));
  }

  private async judge(p: Pool): Promise<void> {
    if (this.closed) return;
    const ids = p.segs.map((s) => s.id);
    if (p.ms < MIN_MS) {
      const id = this.known.get(p.key);
      if (id !== undefined) this.book.follow(id, ids);
      return;
    }
    const pcm = concat(p.pcm).slice(0, (15_000 * RATE) / 1000);
    const vec = await this.model.embed(pcm);
    if (this.closed) return;
    const longest = p.segs.reduce((a, b) => (b.text.length > a.text.length ? b : a));
    const id = this.book.assign({ vec, secs: p.ms / 1000, segmentIds: ids, pcm, text: longest.text, at: p.segs.at(-1)!.endAt });
    if (id === null) return;
    this.known.set(p.key, id);
    if (this.known.size > 500) this.known.delete(this.known.keys().next().value!);
    this.onNamed(p.segs[0]!.conversationId);
  }

  idle(): Promise<void> {
    return this.queue;
  }
  close(): void {
    this.closed = true;
    this.pools.clear();
  }
}

/** 이름표 붙인 옛 조각(voices.ts)으로 사람마다 목소리를 만든다. 이름표가 그대로면 아무것도 안 하고 0. alive 가 거짓이면(그새 닫힘) 쓰지 않는다 */
export async function seedBook(repo: Repo, samples: VoiceSamples, book: VoiceBook, model: VoiceEmbedder, alive: () => boolean = () => true): Promise<number> {
  const named = [...samples.named()].filter(([n, xs]) => xs.length >= 2 && !NOT_A_NAME.has(n));
  const print = createHash("sha256").update(JSON.stringify(named)).digest("hex");
  if (repo.getKv("g2.voice_seed") === print) return 0;
  const people = new Map<string, { vecs: Float32Array[]; secs: number }>();
  for (const [name, xs] of named) {
    const vecs: Float32Array[] = [];
    for (const x of xs) {
      const f = samples.audioPath(x.id);
      if (!f) continue;
      const b = readFileSync(f).subarray(44);
      vecs.push(await model.embed(Int16Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2))));
    }
    if (vecs.length >= 2) people.set(name, { vecs, secs: xs.reduce((s, x) => s + x.dur, 0) });
  }
  if (!alive()) return 0;
  book.seed(people);
  repo.setKv("g2.voice_seed", print);
  return people.size;
}
