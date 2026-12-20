// 주제 쪽 서비스(O-72) — 씨앗·붙이기·밤 다시 쓰기·내보내기·찾기·보기를 한데. pages 모듈이 만들고 웹·도구가 쓴다.
// i18n-ignore-file — 대화에 남기는 짧은 줄은 core i18n(tr)로, 나머지는 로그·모델 글
//   한 차례(tick, 10분마다):
//     1) 처음이면 씨앗(seed.ts) — 커서를 지금 끝으로(그 앞 자료는 씨앗이 규칙으로 붙였다).
//     2) 새 기억 사실 → 이름이 같은 쪽에 붙임(규칙, 언제나).
//     3) 새 자료 붙이기: 모델이 있으면 조용한 시각·대화 쉬는 중에만(차례당 ATTACH_CALLS_PER_TICK 번), 모델이 없으면 규칙으로 언제나.
//     4) 다시 쓰기: 조용한 시각에, 차례당 REWRITES_PER_TICK 쪽, 밤마다 maxRewrites 쪽까지 — 남은 쪽은 다음 밤(dirty 그대로).
//     5) 그 밤에 고친 쪽이 있으면 내보내기. 조용한 시각이 끝난 뒤 첫 차례에 「밤에 고친 쪽·물어볼 제안」 한 줄을 대화에(하루 한 번).
//   공유(share)는 바로(attachNow): 대화가 답하는 중이면 기다렸다가(최대 10분) 한 번 묻고 「받았어 — ○○에 붙였어」 한 줄.
//   3단계(O-74):
//     · 기억 사실 → 근거 자료 잇기(fact-links.ts, 코드, 차례마다 300개씩 — 처음엔 지난 사실 전부).
//     · 기록 앱 쪽 낱말로 지난 독서 기록·일기·메모 한 번 더 붙이기(attach.ts hintMatches — 규칙, kv pages.hints.v53 한 번).
//     · 밤 점검(lint.ts)과 안 붙은 자료 묶기(cluster.ts): 그 밤 다시 쓰기가 끝난 차례(이번 차례에 다시 쓴 쪽이 없음)에 한 번씩.
//       모델은 붙이기와 같은 light ask · 같은 문. 모델이 없으면 코드 점검과 규칙 제안만.
//     · 지표(metrics.ts) 사본: 조용한 시각이 끝난 뒤 하루 한 번 brain_metrics.
//     · 물어볼 제안은 아침 브리핑이 한 줄로 묻는다(briefAsk) — askInBriefing 이면 아침 한 줄에서 제안 글을 빼고 칩만.
import { localDay } from "@otto/shared/tz";
import type { QuietGate } from "../sources/gate.ts";
import type { Embedder } from "../sources/embed.ts";
import { KIND_LABEL, type SourceRow, type SourceStore } from "../sources/store.ts";
import { Attacher, ATTACH_KINDS, RULE_ONLY_KINDS, type Decision } from "./attach.ts";
import { exportPages } from "./export.ts";
import { bindingHas, recordPanel, type BindingFilter, type RecordPanel } from "./records.ts";
import { Rewriter } from "./rewrite.ts";
import { FACT_MIN, seedPages, type SeedReport } from "./seed.ts";
import { norm, type Page, type PageKind, type PageStore, type Proposal } from "./store.ts";
import { indexTerms } from "../sources/text.ts";
import { proposeFromClusters, type ClusterReport } from "./cluster.ts";
import { linkFacts } from "./fact-links.ts";
import { Linter, type LintReport } from "./lint.ts";
import { merges, undoMerge, type MergeEntry } from "./merge.ts";
import { computeMetrics, snapshotMetrics, type BrainMetrics } from "./metrics.ts";
import { recordStats } from "./records.ts";

export const ATTACH_CALLS_PER_TICK = 3;
export const REWRITES_PER_TICK = 2;
export const MAX_REWRITES_PER_NIGHT = 12;
/** 붙이기 한 차례에 보는 자료 수 */
const SWEEP = 48;
const SHARE_WAIT_MS = 10 * 60_000;

export type Ask = (system: string, prompt: string) => Promise<string>;

export interface NoteMeta {
  pageNote: "attach" | "night";
  pages: { id: number; title: string }[];
  proposals?: { id: number; title: string; kind: string }[];
  sourceId?: number;
}

export interface PagesDeps {
  pages: PageStore;
  sources: SourceStore;
  gate: QuietGate;
  /** 붙이기 판단(light). null 이면 규칙만 */
  askAttach: Ask | null;
  /** 다시 쓰기(chat). null 이면 다시 쓰지 않음 */
  askRewrite: Ask | null;
  embedder?: () => Embedder | null;
  exportDir: string | null;
  /** 하나의 OTTO 대화에 OTTO 한 줄 남기기(없으면 안 남김) */
  post?: (text: string, meta: NoteMeta) => void;
  /** 대화 줄 글(i18n) */
  words: {
    attached: (titles: string) => string;
    inbox: () => string;
    propose: (title: string) => string;
    night: (n: number, titles: string) => string;
    nightAsk: (titles: string) => string;
  };
  maxRewrites?: number;
  /** 물어볼 제안을 아침 브리핑이 묻는다(아침 한 줄에서 제안 글을 뺌) */
  askInBriefing?: boolean;
  now?: () => number;
  log?: (m: string) => void;
  sleep?: (ms: number) => Promise<void>;
}

export interface NightState {
  day: string;
  rewritten: number[];
  attached: number;
  calls: number;
  failed: number[];
  noted: boolean;
  /** 그 밤 점검·묶기를 했나 */
  lint?: boolean;
  cluster?: boolean;
}

export interface TickReport {
  seeded: SeedReport | null;
  facts: number;
  attached: number;
  calls: number;
  rewritten: number[];
  failed: { id: number; reason: string }[];
  exported: number | null;
  noted: boolean;
  factLinks: number;
  hinted: number;
  lint: LintReport | null;
  cluster: ClusterReport | null;
  snapshot: boolean;
}

export interface PageCite {
  marker: string;
  id: number | null;
  kind: string;
  ref: string;
  title: string;
  at: string;
  url: string | null;
  threadId?: string;
  messageId?: string;
}

export interface PageView {
  page: Omit<Page, "seedKey" | "mergedInto"> & { sourceCount: number; pendingCount: number };
  cites: PageCite[];
  links: { id: number; title: string; kind: PageKind; relation: string }[];
  revisions: { id: number; by: string; at: string; changes: string[]; sources: number }[];
  records: RecordPanel[];
  /** 이 쪽이 품은 합치기(되돌릴 수 있는 것 먼저) */
  merges: { id: number; gone: { id: number; title: string }; at: string; undoable: boolean; undoneAt: string | null }[];
}

/** 아침 브리핑에 넣는 것(모두 코드가 셈) */
export interface PagesBrief {
  ask: { merge: number; fresh: number; items: string[] } | null;
  stats: { spentCount: number; spent: number; workouts7: number; day: string } | null;
}

export interface PageHit {
  id: number;
  kind: PageKind;
  title: string;
  summary: string;
  sourceCount: number;
  score: number;
}

type Row = Record<string, unknown>;

export class PagesService {
  readonly d: PagesDeps;
  readonly pages: PageStore;
  readonly attacher: Attacher;
  readonly rewriter: Rewriter;
  readonly linter: Linter;
  private running: Promise<TickReport> | null = null;
  private readonly pageVecs = new Map<number, { key: string; vec: Float32Array }>();

  constructor(d: PagesDeps) {
    this.d = d;
    this.pages = d.pages;
    this.attacher = new Attacher({ pages: d.pages, sources: d.sources, similar: (s, k) => this.similar(s, k) });
    this.rewriter = new Rewriter(d.pages, d.sources);
    this.linter = new Linter({ pages: d.pages, embedder: d.embedder, now: () => this.now() });
  }

  private now(): number {
    return (this.d.now ?? Date.now)();
  }

  private log(m: string): void {
    this.d.log?.(m);
  }

  // ── 씨앗 ─────────────────────────────

  /** 처음 한 번 씨앗(kv pages.seeded). 이미 했으면 null */
  seedOnce(): SeedReport | null {
    if (this.pages.getKv("pages.seeded")) return null;
    const r = seedPages(this.pages);
    const maxSource = Number((this.pages.db.prepare("SELECT COALESCE(max(id), 0) AS n FROM sources").get() as Row).n);
    const maxFact = Number((this.pages.db.prepare("SELECT COALESCE(max(id), 0) AS n FROM memory_facts").get() as Row).n);
    this.pages.setKv("pages.attach.cursor", String(maxSource));
    this.pages.setKv("pages.facts.cursor", String(maxFact));
    this.pages.setKv("pages.seeded", this.pages.iso());
    this.log(`[pages] 씨앗: 쪽 ${r.pages}개(${JSON.stringify(r.created)}), 사실 ${r.facts}개·자료 ${r.backfill}개 붙임, 기록 묶음 ${r.bindings}개`);
    return r;
  }

  // ── 뜻 가까운 쪽(임베딩이 있을 때) ─────────────────────────────

  private async similar(s: SourceRow, k: number): Promise<number[]> {
    const e = this.d.embedder?.() ?? null;
    if (!e) return [];
    const row = this.pages.db.prepare("SELECT v.vec, v.dim FROM chunk_vecs v JOIN chunks c ON c.id = v.chunk_id WHERE c.source_id = ? AND v.model = ? ORDER BY c.ord LIMIT 1").get(s.id, e.model) as Row | undefined;
    if (!row) return [];
    const b = row.vec as Uint8Array;
    const sv = new Float32Array(b.buffer, b.byteOffset, Number(row.dim));
    const live = this.pages.list().filter((p) => p.kind !== "inbox");
    const need = live.filter((p) => this.pageVecs.get(p.id)?.key !== `${p.title}|${p.summary}`);
    if (need.length) {
      const vs = await e.embed(need.map((p) => `${p.title}\n${p.summary}`), "doc");
      need.forEach((p, i) => this.pageVecs.set(p.id, { key: `${p.title}|${p.summary}`, vec: vs[i]! }));
    }
    return live
      .map((p) => {
        const v = this.pageVecs.get(p.id)!.vec;
        let dot = 0;
        for (let i = 0; i < v.length && i < sv.length; i++) dot += v[i]! * sv[i]!;
        return { id: p.id, dot };
      })
      .filter((x) => x.dot >= 0.55)
      .sort((a, b) => b.dot - a.dot)
      .slice(0, k)
      .map((x) => x.id);
  }

  // ── 붙이기 ─────────────────────────────

  /** 커서 뒤 자료 한 창(이미 붙은 것은 빼고) — 창 끝 id 까지 커서를 올린다 */
  private nextSources(limit: number): { list: SourceRow[]; end: number } {
    const cursor = Number(this.pages.getKv("pages.attach.cursor") ?? "0");
    const kinds = [...ATTACH_KINDS, ...RULE_ONLY_KINDS];
    const rows = this.pages.db
      .prepare(`SELECT id FROM sources WHERE id > ? AND status = 'indexed' AND kind IN (${kinds.map(() => "?").join(", ")}) ORDER BY id LIMIT ?`)
      .all(cursor, ...kinds, limit) as Row[];
    const end = rows.length ? Number(rows.at(-1)!.id) : cursor;
    return { list: rows.map((r) => this.d.sources.get(Number(r.id))).filter((s): s is SourceRow => !!s && !this.pages.isAttached(s.id)), end };
  }

  /** 붙이기 한 번(모델 또는 규칙). 쓴 부르기 수 */
  private async sweep(withModel: boolean, maxCalls: number): Promise<{ attached: number; calls: number; limited: boolean }> {
    let attached = 0;
    let calls = 0;
    for (;;) {
      if (withModel && (calls >= maxCalls || !this.d.gate.open())) break;
      const { list, end } = this.nextSources(withModel ? 8 : SWEEP);
      if (end <= Number(this.pages.getKv("pages.attach.cursor") ?? "0")) break;
      const ask = withModel && this.d.askAttach ? (sys: string, p: string) => this.d.gate.call(() => this.d.askAttach!(sys, p)) : null;
      const r = await this.attacher.decide(list, ask);
      calls += r.calls;
      if (r.error && withModel) {
        // 한도·실패 — 이번 창은 넘기지 않고(커서 그대로) 다음 차례에 다시
        this.log(`[pages] 붙이기 모델 실패: ${r.error instanceof Error ? r.error.message : String(r.error)}`);
        return { attached, calls, limited: true };
      }
      for (const d of r.decisions) attached += this.attacher.apply(d).length;
      this.pages.setKv("pages.attach.cursor", String(end));
    }
    return { attached, calls, limited: false };
  }

  /** 공유가 들어오면 바로: 대화가 쉬기를 기다렸다 붙이고 한 줄 남김 */
  async attachNow(sourceIds: number[]): Promise<Decision[]> {
    const list = sourceIds.map((id) => this.d.sources.get(id)).filter((s): s is SourceRow => !!s && s.status === "indexed" && !this.pages.isAttached(s.id));
    if (!list.length) return [];
    const sleep = this.d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const until = this.now() + SHARE_WAIT_MS;
    while (this.d.gate.busy() && this.now() < until) await sleep(5_000);
    const ask = this.d.askAttach && this.d.gate.open({ anyHour: true }) ? (sys: string, p: string) => this.d.gate.call(() => this.d.askAttach!(sys, p)) : null;
    const r = await this.attacher.decide(list, ask);
    for (const d of r.decisions) {
      const got = this.attacher.apply(d);
      if (this.d.sources.get(d.sourceId)?.kind === "share") this.noteAttach(d, got);
    }
    return r.decisions;
  }

  private noteAttach(d: Decision, got: number[]): void {
    if (!this.d.post) return;
    const pages = (got.length ? got : d.pages).map((id) => this.pages.get(id)).filter((p): p is Page => !!p);
    const real = pages.filter((p) => p.kind !== "inbox");
    const props = this.pages.proposals("open").filter((p) => p.sourceIds.includes(d.sourceId));
    const w = this.d.words;
    const text = [real.length ? w.attached(real.map((p) => p.title).join(", ")) : w.inbox(), ...props.map((p) => w.propose(p.title))].join(" ");
    this.d.post(text, { pageNote: "attach", sourceId: d.sourceId, pages: pages.map((p) => ({ id: p.id, title: p.title })), ...(props.length ? { proposals: props.map((p) => ({ id: p.id, title: p.title, kind: p.pageKind ?? "topic" })) } : {}) });
  }

  // ── 밤 ─────────────────────────────

  night(): NightState {
    const day = localDay(this.now());
    try {
      const n = JSON.parse(this.pages.getKv("pages.night") ?? "null") as NightState | null;
      if (n && n.day === day) return n;
    } catch {
      /* 새로 */
    }
    return { day, rewritten: [], attached: 0, calls: 0, failed: [], noted: false };
  }

  private saveNight(n: NightState): void {
    this.pages.setKv("pages.night", JSON.stringify(n));
  }

  /** 한 차례 */
  tick(): Promise<TickReport> {
    if (this.running) return this.running;
    this.running = this.once().finally(() => (this.running = null));
    return this.running;
  }

  private async once(): Promise<TickReport> {
    const rep: TickReport = { seeded: this.seedOnce(), facts: 0, attached: 0, calls: 0, rewritten: [], failed: [], exported: null, noted: false, factLinks: 0, hinted: 0, lint: null, cluster: null, snapshot: false };
    rep.factLinks = this.linkFactsStep();
    rep.hinted = this.hintBackfillOnce();
    // 새 기억 사실(규칙)
    const fc = Number(this.pages.getKv("pages.facts.cursor") ?? "0");
    const f = this.attacher.attachFacts(fc, FACT_MIN);
    if (f.cursor !== fc) this.pages.setKv("pages.facts.cursor", String(f.cursor));
    rep.facts = f.attached;
    const night = this.night();
    const gateOpen = this.d.gate.open();
    // 새 자료 붙이기
    if (!this.d.askAttach) {
      const r = await this.sweep(false, 0);
      rep.attached += r.attached;
    } else if (gateOpen) {
      const r = await this.sweep(true, ATTACH_CALLS_PER_TICK);
      rep.attached += r.attached;
      rep.calls += r.calls;
    }
    // 다시 쓰기
    const cap = this.d.maxRewrites ?? MAX_REWRITES_PER_NIGHT;
    if (this.d.askRewrite && this.d.gate.open()) {
      const dirty = this.pages.dirtyPages(50).filter((p) => !night.failed.includes(p.id) && p.kind !== "inbox");
      for (const p of dirty) {
        if (rep.rewritten.length >= REWRITES_PER_TICK || night.rewritten.length >= cap || !this.d.gate.open()) break;
        rep.calls++;
        try {
          const r = await this.rewriter.rewrite(p.id, (sys, pr) => this.d.gate.call(() => this.d.askRewrite!(sys, pr)));
          if (r.ok) {
            rep.rewritten.push(p.id);
            night.rewritten.push(p.id);
            this.log(`[pages] 다시 씀: ${p.title} (근거 ${r.used}개${r.left ? `, 다음 밤 ${r.left}개` : ""})`);
          } else {
            rep.failed.push({ id: p.id, reason: r.reason ?? "" });
            night.failed.push(p.id);
            this.log(`[pages] 다시 쓰기 버림: ${p.title} — ${r.reason}`);
          }
        } catch (e) {
          this.log(`[pages] 다시 쓰기 실패: ${p.title} — ${e instanceof Error ? e.message : String(e)}`);
          break;
        }
      }
    }
    // 밤 점검·묶기 — 이번 차례에 다시 쓴 쪽이 없을 때(밤 다시 쓰기가 끝났거나 상한) 한 번씩
    if (!rep.rewritten.length && this.d.gate.inHours()) {
      const ask = this.d.askAttach && this.d.gate.open() ? (sys: string, p: string) => this.d.gate.call(() => this.d.askAttach!(sys, p)) : null;
      const modelWanted = !!this.d.askAttach;
      if (!night.lint && (ask || !modelWanted)) {
        rep.lint = await this.linter.run(ask);
        night.lint = !rep.lint.error;
        rep.calls += rep.lint.asked;
        this.log(`[pages] 점검: ${JSON.stringify(rep.lint.found)} · 잇기 고침 ${rep.lint.fixedLinks} · 풀림 ${rep.lint.resolved} · 모델 ${rep.lint.asked}번 · 합치기 제안 ${rep.lint.proposed}`);
      } else if (night.lint && !night.cluster && (ask || !modelWanted)) {
        rep.cluster = await proposeFromClusters(this.pages, { now: this.now(), model: this.d.embedder?.()?.model ?? null, ask });
        night.cluster = !rep.cluster.error;
        rep.calls += rep.cluster.asked;
        this.log(`[pages] 안 붙은 자료 묶기: 자료 ${rep.cluster.sources} · 묶음 ${rep.cluster.clusters}(큰 것 ${rep.cluster.big}) · 모델 ${rep.cluster.asked}번 · 새 쪽 제안 ${rep.cluster.proposed.map((p) => `${p.title}(${p.size})`).join(", ") || "없음"}`);
      }
    }
    if (!this.d.gate.inHours()) rep.snapshot = snapshotMetrics(this.pages.db, localDay(this.now()), this.now());
    night.attached += rep.attached;
    night.calls += rep.calls;
    if (rep.rewritten.length && this.d.exportDir) {
      try {
        rep.exported = exportPages(this.pages, this.d.exportDir).written;
      } catch (e) {
        this.log(`[pages] 내보내기 실패: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // 밤이 끝난 뒤 한 줄
    if (!this.d.gate.inHours() && !night.noted && (night.rewritten.length || night.calls)) {
      night.noted = true;
      rep.noted = this.noteNight(night);
    }
    if (rep.calls || rep.attached || rep.rewritten.length || rep.noted || rep.failed.length || rep.lint || rep.cluster) this.saveNight(night);
    return rep;
  }

  private noteNight(n: NightState): boolean {
    if (!this.d.post) return false;
    const pages = [...new Set(n.rewritten)].map((id) => this.pages.get(id)).filter((p): p is Page => !!p);
    const since = new Date(this.now() - 24 * 3600_000).toISOString();
    const props = this.liveProposals(this.pages.proposals("open", since));
    // 아침 브리핑이 물어보면 여기서는 묻지 않는다(칩만) — 고친 쪽이 없으면 줄도 없음
    if (!pages.length && (!props.length || this.d.askInBriefing)) return false;
    const w = this.d.words;
    const text = [pages.length ? w.night(pages.length, pages.slice(0, 5).map((p) => p.title).join(", ")) : "", props.length && !this.d.askInBriefing ? w.nightAsk(props.slice(0, 4).map((p) => (p.kind === "merge" ? `${this.pages.get(p.pageId!)?.title ?? "?"} = ${this.pages.get(p.otherPageId!)?.title ?? "?"}` : p.title)).join(", ")) : ""]
      .filter(Boolean)
      .join(" ");
    this.d.post(text, { pageNote: "night", pages: pages.map((p) => ({ id: p.id, title: p.title })), proposals: props.map((p) => ({ id: p.id, title: p.title || `${this.pages.get(p.pageId ?? 0)?.title ?? ""} = ${this.pages.get(p.otherPageId ?? 0)?.title ?? ""}`, kind: p.kind })) });
    return true;
  }

  exportNow(): { written: number; removed: number; dir: string } | null {
    return this.d.exportDir ? exportPages(this.pages, this.d.exportDir) : null;
  }

  // ── 찾기·보기 ─────────────────────────────

  /** 쪽 찾기: 이름·별칭이 같으면 맨 위, 아니면 제목·별칭·요약·본문 낱말 겹침 */
  search(q: string, limit = 8): PageHit[] {
    const n = norm(q);
    const qt = new Set(indexTerms(q).split(" ").filter(Boolean));
    if (!n) return [];
    const out: PageHit[] = [];
    for (const p of this.pages.list()) {
      const names = [p.title, ...p.aliases];
      let score = names.some((a) => norm(a) === n) ? 10 : names.some((a) => norm(a).includes(n) || (norm(a).length >= 2 && n.includes(norm(a)))) ? 5 : 0;
      if (qt.size) {
        const head = new Set(indexTerms(`${names.join(" ")} ${p.summary}`).split(" "));
        const body = new Set(indexTerms(p.body.replace(/\[(c|f):\d+\]/g, "")).split(" "));
        let h = 0;
        let b = 0;
        for (const t of qt) {
          if (head.has(t)) h++;
          else if (body.has(t)) b++;
        }
        score += (2 * h + b) / qt.size;
      }
      if (score >= 0.5) out.push({ id: p.id, kind: p.kind, title: p.title, summary: p.summary, sourceCount: this.pages.sourceCount(p.id), score: Math.round(score * 100) / 100 });
    }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }

  view(id: number): PageView | null {
    const p = this.pages.resolve(id);
    if (!p) return null;
    const targets = this.pages.citeTargets(p.id);
    const srcQ = this.pages.db.prepare("SELECT id, kind, ref, title, captured_at, url, meta FROM sources WHERE id = ?");
    const factQ = this.pages.db.prepare("SELECT subject, valid_from FROM memory_facts WHERE id = ?");
    const cites: PageCite[] = [];
    for (const [marker, t] of targets) {
      if (marker.startsWith("f:")) {
        const f = factQ.get(Number(marker.slice(2))) as Row | undefined;
        cites.push({ marker, id: null, kind: "fact", ref: marker, title: f ? String(f.subject) : "", at: f ? String(f.valid_from).slice(0, 10) : "", url: null });
        continue;
      }
      const s = t.sourceId ? (srcQ.get(t.sourceId) as Row | undefined) : undefined;
      if (!s) {
        cites.push({ marker, id: null, kind: "gone", ref: marker, title: "", at: "", url: null });
        continue;
      }
      let meta: Record<string, unknown> = {};
      try {
        meta = s.meta ? (JSON.parse(String(s.meta)) as Record<string, unknown>) : {};
      } catch {
        meta = {};
      }
      cites.push({
        marker,
        id: Number(s.id),
        kind: String(s.kind),
        ref: String(s.ref),
        title: String(s.title),
        at: String(s.captured_at),
        url: (s.url as string | null) ?? null,
        ...(typeof meta.threadId === "string" ? { threadId: meta.threadId } : {}),
        ...(typeof meta.messageId === "string" ? { messageId: meta.messageId } : {}),
      });
    }
    const { seedKey: _s, mergedInto: _m, ...page } = p;
    return {
      page: { ...page, sourceCount: this.pages.sourceCount(p.id), pendingCount: this.pages.pending(p.id).length },
      cites,
      links: this.pages.links(p.id),
      revisions: this.pages.revisions(p.id, 12).map((r) => ({ id: r.id, by: r.by, at: r.createdAt, changes: r.changes, sources: (r.why.sources?.length ?? 0) + (r.why.facts?.length ?? 0) })),
      records: this.records(p),
      merges: this.mergesOf(p.id),
    };
  }

  /** 쪽이 품은 합치기(되돌릴 수 있는 것) — 표가 없으면(v52) 빈 목록 */
  mergesOf(pageId: number): PageView["merges"] {
    try {
      return merges(this.pages, { pageId, limit: 10 })
        .filter((m) => !m.undoneAt)
        .map((m) => ({ id: m.id, gone: m.gone, at: m.createdAt, undoable: m.undoable, undoneAt: m.undoneAt }));
    } catch {
      return [];
    }
  }

  /** 쪽의 「기록」 칸(코드가 셈) */
  records(p: Page): RecordPanel[] {
    const appName = (app: string) => {
      const m = /^custom:(\d+)$/.exec(app);
      return m ? String((this.pages.db.prepare("SELECT name FROM custom_apps WHERE id = ?").get(Number(m[1])) as Row | undefined)?.name ?? app) : undefined;
    };
    return this.pages
      .bindings(p.id)
      .map((b) => recordPanel(this.pages.db, b.app, b.filter as BindingFilter, p.aliases, this.now(), appName(b.app)))
      .filter((x): x is RecordPanel => !!x);
  }

  /** 기록 앱·줄에 붙은 쪽(기록 앱 쪽 칩). id 가 없으면 그 앱 전체에 묶인 쪽 */
  forRecord(app: string, id?: number): { id: number; title: string; kind: PageKind }[] {
    const out = new Map<number, { id: number; title: string; kind: PageKind }>();
    for (const b of this.pages.bindings()) {
      if (b.app !== app) continue;
      const p = this.pages.get(b.pageId);
      if (!p) continue;
      if (id === undefined ? Object.keys(b.filter).length === 0 : bindingHas(this.pages.db, app, b.filter as BindingFilter, p.aliases, id)) out.set(p.id, { id: p.id, title: p.title, kind: p.kind });
    }
    // 그 줄의 자료가 붙은 쪽(식사·여행·사용자 앱 줄 등)
    if (id !== undefined) {
      const table: Record<string, string> = { ledger: "", workout: "rec_workout", meal: "rec_meal", travel: "rec_travel", reading: "rec_reading", diary: "rec_diary", memo: "rec_memo" };
      const t = app.startsWith("custom:") ? "custom_rows" : table[app];
      if (t) {
        const s = this.pages.db.prepare("SELECT id FROM sources WHERE ref = ? AND status = 'indexed'").get(`${t}:${id}`) as Row | undefined;
        if (s) for (const p of this.pages.pagesOfSource(Number(s.id))) if (p.kind !== "inbox") out.set(p.id, { id: p.id, title: p.title, kind: p.kind });
      }
    }
    return [...out.values()];
  }

  /** 사용자가 본문 고침(user 이력 — 새 줄은 user_lines) */
  edit(id: number, body: string, summary?: string): Page | null {
    const p = this.pages.get(id);
    if (!p || p.status !== "active") return null;
    this.pages.setBody(id, { body: body.trim(), ...(summary !== undefined ? { summary: summary.trim().slice(0, 300) } : {}) }, "user", { note: "사용자가 고침" });
    return this.pages.get(id);
  }

  /** 제안 받기·버리기 */
  decide(proposalId: number, accept: boolean): number | null {
    const p = this.pages.proposals("open").find((x) => x.id === proposalId);
    const id = this.pages.decide(proposalId, accept);
    if (id && p?.kind === "new") {
      this.attacher.attachFactsNamed(id, p.title);
      // 받은 함에 있던 그 자료는 새 쪽으로
      const inbox = this.pages.bySeed("inbox");
      if (inbox) for (const s of p.sourceIds) this.pages.db.prepare("UPDATE page_sources SET state = 'moved' WHERE page_id = ? AND role = 'attach' AND source_id = ?").run(inbox.id, s);
    }
    return id;
  }

  /** 두 쪽이 모두 살아 있는 합치기 제안만(이미 합쳐진·보관된 쪽 제안은 숨김 — 합치기를 되돌리면 다시 보인다) */
  private liveProposals(list: Proposal[]): Proposal[] {
    return list.filter((p) => p.kind === "new" || (this.pages.get(p.pageId ?? 0)?.status === "active" && this.pages.get(p.otherPageId ?? 0)?.status === "active"));
  }

  proposals(): (Proposal & { pageTitle?: string; otherTitle?: string })[] {
    return this.liveProposals(this.pages.proposals("open")).map((p) => ({ ...p, ...(p.pageId ? { pageTitle: this.pages.get(p.pageId)?.title ?? "" } : {}), ...(p.otherPageId ? { otherTitle: this.pages.get(p.otherPageId)?.title ?? "" } : {}) }));
  }

  // ── 3단계: 합치기 되돌리기·지표·브리핑·사실 근거 ─────────────────────────────

  /** 합치기 되돌리기(merge.ts). 다시 살아난 쪽 id — 못 하면 MergeError */
  undoMerge(logId: number, note = ""): number {
    const id = undoMerge(this.pages, logId, note);
    this.log(`[pages] 합치기 되돌림: ${logId} → 쪽 ${id}`);
    return id;
  }

  merges(limit = 20): MergeEntry[] {
    try {
      return merges(this.pages, { limit });
    } catch {
      return [];
    }
  }

  metrics(): BrainMetrics {
    return computeMetrics(this.pages.db, this.now());
  }

  /** 기억 사실 → 근거 자료(코드). 이은 수 */
  private linkFactsStep(): number {
    try {
      const cur = Number(this.pages.getKv("pages.factsrc.cursor") ?? "0");
      const r = linkFacts(this.pages, cur);
      if (r.cursor !== cur) this.pages.setKv("pages.factsrc.cursor", String(r.cursor));
      return r.linked;
    } catch (e) {
      this.log(`[pages] 사실 근거 잇기 실패: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }

  /** 기록 앱 쪽 낱말로 지난 독서 기록·일기·메모를 한 번 더(규칙). 처음 한 번 */
  hintBackfillOnce(): number {
    if (this.pages.getKv("pages.hints.v53")) return 0;
    let n = 0;
    const rows = this.pages.db.prepare("SELECT id FROM sources WHERE status = 'indexed' AND kind IN ('reading', 'diary', 'memo') ORDER BY id").all() as Row[];
    this.pages.db.exec("SAVEPOINT pages_hints");
    try {
      for (const r of rows) {
        const s = this.d.sources.get(Number(r.id));
        if (!s) continue;
        for (const h of this.attacher.hintMatches(s)) if (h.strong && this.pages.attach(h.pageId, { sourceId: s.id, by: "rule", why: "기록 앱 낱말" })) n++;
      }
      this.pages.setKv("pages.hints.v53", this.pages.iso());
      this.pages.db.exec("RELEASE pages_hints");
    } catch (e) {
      this.pages.db.exec("ROLLBACK TO pages_hints");
      this.pages.db.exec("RELEASE pages_hints");
      throw e;
    }
    if (n) this.log(`[pages] 기록 앱 낱말로 붙임 ${n}개`);
    return n;
  }

  /** 아침 브리핑 재료: 물어볼 제안 한 줄 + 기록 셈(어제 지출·지난 7일 운동 — records_stats 허용 셈만) */
  brief(day: string): PagesBrief {
    const props = this.proposals();
    const merge = props.filter((p) => p.kind === "merge");
    const fresh = props.filter((p) => p.kind === "new");
    const items = [...merge.map((p) => `${p.pageTitle} = ${p.otherTitle}`), ...fresh.map((p) => p.title)].slice(0, 3);
    let stats: PagesBrief["stats"] = null;
    try {
      const y = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const w0 = new Date(Date.parse(`${day}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
      const spent = recordStats(this.pages.db, { app: "ledger", field: "amount", op: "sum", group: "none", kind: "expense", from: y, to: y }).rows[0];
      // 운동 = 몸 재기(body) 뺀 운동 기록 수
      const wk = recordStats(this.pages.db, { app: "workout", op: "count", group: "kind", from: w0, to: y }).rows.filter((r) => r.key !== "body").reduce((a, r) => a + r.value, 0);
      const st = { spentCount: spent?.n ?? 0, spent: spent?.value ?? 0, workouts7: wk, day: y };
      stats = st.spentCount || st.workouts7 ? st : null;
    } catch {
      stats = null;
    }
    return { ask: props.length ? { merge: merge.length, fresh: fresh.length, items } : null, stats };
  }

  /** 최근 붙임(대화에서 「그건 다른 주제야」 할 때 무엇을 가리키는지 찾기) */
  recentAttachments(limit = 10): { sourceId: number; kind: string; title: string; at: string; pages: { id: number; title: string }[] }[] {
    const rows = this.pages.db
      .prepare(
        "SELECT x.source_id, s.kind, s.title, max(x.created_at) AS at, group_concat(p.id || char(31) || p.title, char(30)) AS ps FROM page_sources x JOIN sources s ON s.id = x.source_id JOIN pages p ON p.id = x.page_id WHERE x.role = 'attach' AND x.state <> 'moved' AND x.by <> 'seed' GROUP BY x.source_id ORDER BY at DESC LIMIT ?",
      )
      .all(limit) as Row[];
    return rows.map((r) => ({
      sourceId: Number(r.source_id),
      kind: KIND_LABEL[String(r.kind) as keyof typeof KIND_LABEL] ?? String(r.kind),
      title: String(r.title),
      at: String(r.at),
      pages: String(r.ps ?? "")
        .split("\u001e")
        .filter(Boolean)
        .map((x) => {
          const [id, title] = x.split("\u001f");
          return { id: Number(id), title: title ?? "" };
        }),
    }));
  }
}
