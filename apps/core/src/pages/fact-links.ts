// 기억 사실 → 근거 자료 잇기(O-74, fact_sources). 코드만(모델 없음) — 처음엔 지난 사실 전부, 그다음은 새 사실만(kv pages.factsrc.cursor).
// i18n-ignore-file — 로그
//   memory_facts.source_type·source_id 는 출처 종류 글(consolidation·conversation·daily_question·plan_review·manual)과 대화 id 라 자료 번호가 아니다.
//   그대로 두고 fact_sources 에 따로 잇는다(되돌리기 = 표를 걷기만).
//   - conversation(대화 중 OTTO 가 기억): 같은 대화(meta.threadId)의 사용자 말(chat 자료) 중 사실을 만든 시각 앞 30분 안, 낱말이 가장 겹치는 것 하나(겹침 ≥ 0.3).
//   - consolidation(쉴 때 정리 — 여러 대화를 읽고 뽑음): 사실을 만든 시각 앞 3일 안의 대화 말(chat) 중 낱말 겹침 ≥ 0.6 인 것 위 두 개.
//   - 나머지(매일 질문·돌아보기·손으로 넣음): 자료가 없다 — 잇지 않는다.
//   겹침 = 사실 글의 낱말(bigram) 중 자료 글에 있는 몫 — 낱말마다 창 안 자료에서의 드묾(IDF)으로 무게. 사실 낱말이 4개 미만이면 잇지 않는다(짧은 글은 우연히 겹친다).
import { indexTerms } from "../sources/text.ts";
import type { PageStore } from "./store.ts";

export const CONV_WINDOW_MS = 30 * 60_000;
export const CONS_WINDOW_MS = 3 * 86_400_000;
export const CONV_MIN = 0.3;
export const CONS_MIN = 0.6;
const BATCH = 300;

type Row = Record<string, unknown>;

const terms = (t: string) => new Set(indexTerms(t).split(" ").filter((x) => x.length >= 2));

/** 사실 낱말 중 자료에 있는 몫 */
export function overlap(fact: Set<string>, text: string): number {
  if (!fact.size) return 0;
  const st = terms(text);
  let hit = 0;
  for (const t of fact) if (st.has(t)) hit++;
  return hit / fact.size;
}

export interface FactLinkReport {
  seen: number;
  linked: number;
  cursor: number;
}

/** sinceId 뒤 사실들을 잇는다. 다음 커서 */
export function linkFacts(pages: PageStore, sinceId: number, limit = BATCH): FactLinkReport {
  const db = pages.db;
  const rep: FactLinkReport = { seen: 0, linked: 0, cursor: sinceId };
  const facts = db.prepare("SELECT id, text, source_type, source_id, created_at FROM memory_facts WHERE id > ? ORDER BY id LIMIT ?").all(sinceId, limit) as Row[];
  const ins = db.prepare("INSERT OR IGNORE INTO fact_sources (fact_id, source_id, how, score, created_at) VALUES (?, ?, ?, ?, ?)");
  const at = pages.iso();
  for (const f of facts) {
    rep.seen++;
    rep.cursor = Number(f.id);
    const type = String(f.source_type ?? "");
    if (type !== "conversation" && type !== "consolidation") continue;
    const ft = terms(String(f.text));
    if (ft.size < 4) continue;
    const made = Date.parse(String(f.created_at));
    if (!Number.isFinite(made)) continue;
    const win = type === "conversation" ? CONV_WINDOW_MS : CONS_WINDOW_MS;
    const from = new Date(made - win).toISOString();
    const to = new Date(made + 1000).toISOString();
    const rows = (
      type === "conversation"
        ? db.prepare("SELECT id, text FROM sources WHERE kind = 'chat' AND status = 'indexed' AND captured_at >= ? AND captured_at <= ? AND json_extract(meta, '$.threadId') = ? AND json_extract(meta, '$.role') = 'user'").all(from, to, String(f.source_id ?? ""))
        : db.prepare("SELECT id, text FROM sources WHERE kind = 'chat' AND status = 'indexed' AND captured_at >= ? AND captured_at <= ?").all(from, to)
    ) as Row[];
    // 낱말 무게 = 창 안 자료에 드문 낱말일수록 큼(IDF) — 「프로젝트」·「배포」·날짜처럼 어디에나 있는 낱말로 잇지 않게
    const sets = rows.map((r) => ({ id: Number(r.id), t: terms(String(r.text)) }));
    const w = new Map<string, number>();
    for (const t of ft) w.set(t, Math.log(1 + sets.length / (1 + sets.filter((x) => x.t.has(t)).length)));
    const total = [...w.values()].reduce((a, b) => a + b, 0) || 1;
    const scored = sets
      .map((x) => ({ id: x.id, score: [...ft].reduce((a, t) => a + (x.t.has(t) ? w.get(t)! : 0), 0) / total }))
      .filter((x) => x.score >= (type === "conversation" ? CONV_MIN : CONS_MIN));
    scored.sort((a, b) => b.score - a.score || b.id - a.id);
    for (const x of scored.slice(0, type === "conversation" ? 1 : 2)) if (Number(ins.run(Number(f.id), x.id, type === "conversation" ? "turn" : "window", Math.round(x.score * 100) / 100, at).changes)) rep.linked++;
  }
  return rep;
}

/** 사실의 근거 자료(점수 순) */
export function factSources(pages: PageStore, factId: number): { sourceId: number; how: string; score: number | null }[] {
  return (pages.db.prepare("SELECT source_id, how, score FROM fact_sources WHERE fact_id = ? ORDER BY score DESC").all(factId) as Row[]).map((r) => ({ sourceId: Number(r.source_id), how: String(r.how), score: r.score === null ? null : Number(r.score) }));
}
