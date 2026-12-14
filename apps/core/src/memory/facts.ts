// 기억 L3 사실 기록과 찾기(모모 docs/MEMORY-DESIGN.md §4·§6 — U04 에서 옮김).
// i18n-ignore-file — 한국어 찾기 낱말(조사·군말 목록)과 도구 결과(모델이 읽는 글) — 일부러 한국어
//   - 사실은 지우지 않고 닫는다(고치면 옛것을 닫고 새것이 이어받음). 사용자가 잊으라면 그때만 지운다.
//   - 찾기: 질문을 낱말로 나누고(조사·어미 떼기, 군말 빼기) 사실의 글·대상·찾기 낱말에서 찾는다.
//     SQLite FTS5 trigram 은 3글자 미만을 못 찾아("엄마·회의·병원") 낱말별 LIKE 로 후보를 모으고 여기서 순위를 매긴다(사실 수천 개까지는 충분히 빠르다).
//   - 말할 때마다 미리 찾기(runtime UserPromptSubmit 훅)는 모델 호출 없이 이 찾기만 쓴다.
import type { EventBus } from "../events/bus.ts";
import type { Fact, Message, Repo } from "../db/repo.ts";

export const FACT_KINDS = ["person", "preference", "plan", "event", "project", "place", "thing", "other"] as const;
export type FactKind = (typeof FACT_KINDS)[number];
/**
 * 누가 한 말. 사용자 본인 값은 모모 표(memory_facts.said_by DEFAULT)의 값을 그대로 쓴다 — 모모 DB 를 이어받으므로 바꾸지 않는다(docs/open-items.md U04).
 * 모델·화면에는 OWNER 를 「me」로 보인다(agent/memory-tools.ts).
 */
export const OWNER = "taekwang";
export const SAID_BY = [OWNER, "other", "unknown"] as const;
/** 사실을 쓴 쪽. 모모 때 쓴 줄은 created_by "momo" 로 남아 있다(이어받은 자료) */
export type FactActor = "otto" | "me" | "consolidation";

const PAUSE_KEY = "memory.paused";

/** 조사·어미(긴 것부터) — 낱말 끝에서 하나만 뗀다 */
const ENDINGS = [
  "에서는", "에게서", "한테서", "이라고", "이에요", "였는데", "인데요", "까지는",
  "에서", "에게", "한테", "께서", "부터", "까지", "처럼", "보다", "이랑", "하고", "이나", "이야", "이지", "였지", "이었", "라고", "인데", "에요", "예요", "니까",
  "은", "는", "이", "가", "을", "를", "에", "의", "도", "만", "랑", "와", "과", "로", "야", "지", "요",
];
/** 질문에 흔하지만 찾는 데 쓸모없는 말 */
const STOP = new Set([
  "뭐", "뭐야", "뭐였지", "뭐였더라", "무엇", "무슨", "어떤", "언제", "언제야", "어디", "어디야", "누구", "누구야", "어떻게", "왜", "얼마",
  "그거", "이거", "저거", "그게", "이게", "그때", "지금", "오늘", "내일", "어제", "그리고", "근데", "그럼", "좀", "다시", "혹시", "아까", "방금",
  "알려", "알려줘", "말해", "말해줘", "해줘", "해", "줘", "있어", "있지", "했지", "했어", "했던", "하기로", "기억해", "기억", "기억나", "나", "내", "우리", "너", "오토", "오토야", "otto", "모모",
  "the", "a", "an", "is", "what", "when", "who", "where",
]);

const hangul = (s: string) => /[가-힣]/.test(s);

/**
 * 낱말 하나 다듬기: 문장부호 떼고, 조사·어미를 두 번까지 떼기(남는 게 2글자 이상일 때만 — "수진이한테" → "수진").
 * 찾기는 부분 일치라 조금 더 떼어도("고양이" → "고양") 찾는 데는 해가 적다.
 */
export function stem(w: string): string {
  let t = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").toLowerCase();
  if (!hangul(t)) return t;
  for (let pass = 0; pass < 2; pass++) {
    const e = ENDINGS.find((x) => t.length - x.length >= 2 && t.endsWith(x));
    if (!e) break;
    t = t.slice(0, -e.length);
  }
  return t;
}

/** 질문 → 찾을 낱말들(겹치지 않게). 한글은 2글자 이상, 영문은 3글자 이상, 숫자는 2자리 이상 */
export function terms(q: string): string[] {
  const out: string[] = [];
  for (const raw of q.split(/[\s,./?!~"'()[\]{}:;·…]+/)) {
    if (!raw || STOP.has(raw.toLowerCase())) continue;
    const t = stem(raw);
    if (!t || STOP.has(t)) continue;
    const ok = hangul(t) ? t.length >= 2 : /^\d+$/.test(t) ? t.length >= 2 : t.length >= 3;
    if (ok && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 12);
}

/** 저장할 때 찾기 낱말: 대상 + 글의 낱말(조사 뗀) */
export function keywordsFor(subject: string, text: string): string {
  return [...new Set([...terms(subject), ...terms(text)])].join(" ");
}

export interface Hit<T> {
  item: T;
  score: number;
  matched: string[];
}

/** 순위: 맞은 낱말 수·길이, 대상·찾기 낱말에서 맞으면 더, 최근 것 조금 더, 닫힌 사실은 덜 */
export function rankFacts(facts: Fact[], ts: string[], now = Date.now()): Hit<Fact>[] {
  const hits: Hit<Fact>[] = [];
  for (const f of facts) {
    const hay = `${f.text} ${f.subject}`.toLowerCase();
    const key = `${f.subject} ${f.keywords}`.toLowerCase();
    let score = 0;
    const matched: string[] = [];
    for (const t of ts) {
      if (!hay.includes(t) && !key.includes(t)) continue;
      matched.push(t);
      score += 1 + t.length / 4 + (key.includes(t) ? 0.5 : 0);
    }
    if (!matched.length) continue;
    const ageDays = (now - Date.parse(f.createdAt)) / 86_400_000;
    score *= 1 + 0.2 / (1 + ageDays / 30);
    if (f.validTo) score *= 0.3;
    hits.push({ item: f, score, matched });
  }
  return hits.sort((a, b) => b.score - a.score);
}

export function rankMessages(ms: Message[], ts: string[]): Hit<Message>[] {
  const hits: Hit<Message>[] = [];
  for (const m of ms) {
    const c = m.content.toLowerCase();
    const matched = ts.filter((t) => c.includes(t));
    if (!matched.length) continue;
    hits.push({ item: m, score: matched.reduce((a, t) => a + 1 + t.length / 4, 0), matched });
  }
  return hits.sort((a, b) => b.score - a.score || (a.item.createdAt < b.item.createdAt ? 1 : -1));
}

export interface Remember {
  kind: string;
  subject: string;
  text: string;
  saidBy?: string;
  sourceType?: string | null;
  sourceId?: string | null;
  validFrom?: string;
}

export class FactMemory {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly now: () => number;

  constructor(repo: Repo, bus: EventBus, now: () => number = Date.now) {
    this.repo = repo;
    this.bus = bus;
    this.now = now;
  }

  /** 기록 잠깐 멈춤(사용자가 기억 화면에서) — 멈춘 동안 새 사실을 쓰지 않는다 */
  get paused(): boolean {
    return this.repo.getKv(PAUSE_KEY) === "1";
  }

  setPaused(on: boolean, actor: string): void {
    this.repo.setKv(PAUSE_KEY, on ? "1" : "0");
    this.repo.audit(actor, on ? "memory.paused" : "memory.resumed", "facts", {});
    this.bus.publish("memory.updated", { action: on ? "paused" : "resumed" });
  }

  remember(r: Remember, actor: FactActor): Fact {
    if (this.paused && actor !== "me") throw new Error("기억이 잠깐 멈춰 있다(사용자가 기억 화면에서 멈춤) — 새로 기록하지 않았다");
    const kind = (FACT_KINDS as readonly string[]).includes(r.kind) ? r.kind : "other";
    const f = this.repo.addFact({
      kind,
      subject: r.subject.trim(),
      text: r.text.trim(),
      keywords: keywordsFor(r.subject, r.text),
      saidBy: (SAID_BY as readonly string[]).includes(r.saidBy ?? "") ? r.saidBy! : OWNER,
      sourceType: r.sourceType ?? null,
      sourceId: r.sourceId ?? null,
      createdBy: actor,
      validFrom: r.validFrom ?? new Date(this.now()).toISOString(),
    });
    this.repo.audit(actor === "me" ? "me" : "agent", "memory.fact.added", `fact:${f.id}`, { kind: f.kind, subject: f.subject, text: f.text, by: actor });
    this.bus.publish("memory.updated", { action: "fact.added", id: f.id });
    return f;
  }

  /** 사실이 바뀜: 옛것을 닫고 새것을 쓴다(옛것은 남는다) */
  supersede(id: number, r: Partial<Remember> & { text: string }, actor: FactActor): Fact {
    const old = this.repo.getFact(id);
    if (!old) throw new Error(`사실 ${id} 이 없다`);
    const f = this.remember({ kind: r.kind ?? old.kind, subject: r.subject ?? old.subject, text: r.text, saidBy: r.saidBy ?? old.saidBy, sourceType: r.sourceType ?? null, sourceId: r.sourceId ?? null }, actor);
    this.repo.closeFact(id, f.createdAt, f.id);
    this.repo.audit(actor === "me" ? "me" : "agent", "memory.fact.superseded", `fact:${id}`, { before: old.text, after: f.text, newId: f.id });
    return f;
  }

  /** 더는 맞지 않음(대신할 것 없이) */
  close(id: number, actor: string): boolean {
    const f = this.repo.getFact(id);
    if (!f || f.validTo) return false;
    this.repo.closeFact(id, new Date(this.now()).toISOString());
    this.repo.audit(actor, "memory.fact.closed", `fact:${id}`, { text: f.text });
    this.bus.publish("memory.updated", { action: "fact.closed", id });
    return true;
  }

  /** 정말 지우기 — 사용자가 잊으라고 했을 때 */
  forget(id: number, actor: string): boolean {
    const f = this.repo.getFact(id);
    if (!f) return false;
    this.repo.deleteFact(id);
    this.repo.audit(actor, "memory.fact.deleted", `fact:${id}`, { text: f.text });
    this.bus.publish("memory.updated", { action: "fact.deleted", id });
    return true;
  }

  /** 사실 찾기 */
  searchFacts(q: string, o: { includeClosed?: boolean; limit?: number } = {}): Hit<Fact>[] {
    const ts = terms(q);
    return rankFacts(this.repo.factsMatching(ts, !!o.includeClosed), ts, this.now()).slice(0, o.limit ?? 10);
  }

  /** 하루 요약 찾기(L2) — 맞은 낱말이 많은 날부터 */
  searchDigests(q: string, limit = 5): { day: string; text: string }[] {
    const ts = terms(q);
    return this.repo
      .digestsMatching(ts)
      .map((d) => ({ d, n: ts.filter((t) => d.text.toLowerCase().includes(t)).length }))
      .sort((a, b) => b.n - a.n || (a.d.day < b.d.day ? 1 : -1))
      .slice(0, limit)
      .map((x) => x.d);
  }

  /** 대화 원문 찾기 */
  /** threadId null = 지우지 않은 모든 대화(기본 + 따로 연 대화) */
  searchMessages(threadId: string | null, q: string, limit = 8): Hit<Message>[] {
    const ts = terms(q);
    return rankMessages(this.repo.messagesMatching(threadId, ts), ts).slice(0, limit);
  }

  /** 말할 때마다 미리 찾기: 맞는 사실 몇 개(약하게 맞은 건 빼고) */
  recall(prompt: string, limit = 5): Fact[] {
    const ts = terms(prompt);
    if (!ts.length) return [];
    return rankFacts(this.repo.factsMatching(ts, false), ts, this.now())
      .filter((h) => h.score >= 1.5)
      .slice(0, limit)
      .map((h) => h.item);
  }
}

/** 미리 찾은 사실을 OTTO 에게 붙이는 모양 */
export function recalledBlock(facts: Fact[]): string {
  if (!facts.length) return "";
  return [
    "<recalled>",
    "사용자의 이 말과 관련해 기억에서 찾은 사실(맞지 않으면 무시하고, 바뀐 게 있으면 memory_update_fact 로 고친다):",
    ...facts.map((f) => `- [사실 ${f.id} · ${f.kind}${f.subject ? ` · ${f.subject}` : ""}${f.saidBy !== OWNER ? ` · ${f.saidBy === "other" ? "다른 사람이 한 말" : "누가 한 말인지 모름"}` : ""}] ${f.text}`),
    "</recalled>",
  ].join("\n");
}
