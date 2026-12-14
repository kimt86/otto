// 힌트 장면 「기한 그때 다시 알림」(scene "deadline", research/2026-11-04-힌트-쓸모-다시/조사.md 3장 후보 2, 지시문-새장면.md 1):
// 오늘(한국 날짜) 시각이 정해진 마감을 그 마감 60분 전·15분 전에 한 번씩 안경에 「18:00 마감 · 그룹웨어 2단계 인증」 꼴로 다시 띄운다.
// 말이 아니라 시각이 계기다 — 1분마다 tick(main.ts). 띄울 때 모델을 부르지 않는다(이미 저장된 것만 읽음).
//   - 대상: (a) 힌트 기록의 요점(scene keypoint) 가운데 오늘 말한 것 — due 가 오늘이고 dueTime 이 있거나, 제목에 「오늘 6시까지」「18시 마감」 꼴(시각을 뽑음).
//           (b) 최근 대화 정리(insights)의 todos 가운데 who=me·due=오늘·time 있는 것.
//     같은 마감 시각에 글이 비슷하면(띄어쓰기·문장부호·시각 말을 빼고 한쪽이 다른 쪽을 품거나, 두 글자 조각이 절반쯤 겹침) 하나로 합친다.
//   - 단계: 지금이 마감 60분 전~15분 전이면 60분 단계, 15분 전~마감이면 15분 단계. 지난 단계는 건너뛰고, 지난 마감은 안 띄운다.
//     말한 지 FRESH_SAID_MS 안이면 그 단계는 건너뛴다(방금 요점으로 뜬 것을 바로 또 띄우지 않게).
//   - 한 번만: 같은 일·같은 단계는 하루 한 번 — kv(DONE_KEY)에 남겨 core 를 다시 켜도 이어진다. 붙은 기기가 없으면 남기지 않고 다음 tick 에 다시 본다.
//   - 띄우기: G2Service 를 거쳐 공통 장치 offer(force — 빈도·카드 간격 안 봄). 기록 글엔 시각·출처만.
import { wallClock, zonedMs } from "@otto/shared/tz";
import { kstDate } from "../calendar-pick.ts";
import type { ListenSuggestion, Repo, TalkSummary } from "../db/repo.ts";
import { readInsights } from "../talk-insights.ts";
import type { HintDraft } from "./suggestions.ts";
import { t as tr } from "../i18n.ts";

export const DEADLINE_SCENE = "deadline";
/** 규칙이 바뀌면 올린다(기록 rule 이 d1 처럼) */
export const DEADLINE_VERSION = 1;
/** 마감 몇 분 전에 알리나(큰 것부터) */
export const DEADLINE_STAGES_MIN = [60, 15] as const;
/** 말한 지 이만큼 안이면 그 단계는 건너뜀 */
export const FRESH_SAID_MS = 10 * 60_000;
/** 대화 정리는 이만큼 지난 것까지 본다(어제 「내일 2시까지」도 오늘 마감) */
export const SUMMARY_LOOKBACK_MS = 3 * 86_400_000;
/** 띄운 것 기록(kv) — { "<일 key>|<단계>": 띄운 ISO } */
export const DONE_KEY = "g2.deadline.done";
/** kv 기록은 이만큼 지나면 지운다 */
const DONE_KEEP_MS = 2 * 86_400_000;
const QUOTE_MAX = 200;

/** 오늘 자정(한국)의 ms */
const dayStart = (day: string) => zonedMs(day);
/** 한국 시각 분(0~1439) */
const kstMinutes = (ms: number) => {
  const d = wallClock(ms);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const parseHhmm = (t: string | null | undefined): number | null => {
  const m = t ? TIME_RE.exec(t.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** 마감 말: 「(오늘) (오후) 6시(30분|반)까지」「18:00 마감」「6시 전까지」 */
const DUE_RE =
  /(?:오늘\s*)?(?:(오전|오후|아침|저녁|밤|새벽|낮)\s*)?(\d{1,2})\s*(?:시(?:\s*(?:(\d{1,2})\s*분|(반)))?|:([0-5]\d))\s*(?:전\s*)?(?:까지|마감)/;
/** 오늘이 아닌 날 말(「오늘」이 없을 때 이것이 있으면 오늘 마감이 아니다) */
const OTHER_DAY_RE = /내일|모레|글피|[월화수목금토일]요일|다음\s*주|이번\s*주|주말|\d{1,2}\s*월|\d{1,2}\s*일(?![가-힣])|\d{1,2}\/\d{1,2}/;

/**
 * 제목에서 오늘 마감 시각(분, 0~1439) 뽑기 — 없으면 null. saidMs: 말한 때(시 앞에 오전·오후가 없을 때 가르는 데).
 * 오전·오후 말이 없으면: 13시 넘으면 그대로, 1~6시는 오후, 7~11시는 말한 때 뒤에 오는 쪽(지났으면 오후), 12시는 낮 12시.
 */
export function dueMinutesInText(text: string, saidMs: number): number | null {
  const t = text.normalize("NFKC");
  const m = DUE_RE.exec(t);
  if (!m) return null;
  if (!/오늘/.test(t) && OTHER_DAY_RE.test(t)) return null;
  const marker = m[1] ?? null;
  let h = Number(m[2]);
  const min = m[3] !== undefined ? Number(m[3]) : m[4] ? 30 : m[5] !== undefined ? Number(m[5]) : 0;
  if (!Number.isInteger(h) || h > 24 || min > 59) return null;
  if (h === 24) h = 0;
  // i18n-ignore — 한국어 때 말 풀이
  if (marker === "오후" || marker === "저녁" || marker === "밤") {
    if (h < 12) h += 12;
    // i18n-ignore
  } else if (marker === "낮") {
    if (h >= 1 && h <= 6) h += 12;
    // i18n-ignore
  } else if (marker === "새벽" || marker === "오전" || marker === "아침") {
    if (h === 12) h = 0;
  } else if (h >= 1 && h <= 6) h += 12;
  else if (h >= 7 && h <= 11 && h * 60 + min <= kstMinutes(saidMs)) h += 12;
  return h * 60 + min;
}

/** 글에서 마감·시각 말을 빼고 남은 「무엇」 */
export function stripDue(text: string): string {
  return text
    .normalize("NFKC")
    .replace(new RegExp(DUE_RE.source, "g"), " ")
    .replace(/오늘|기한|마감/g, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s*·\s*(?=·)/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s·,:-]+|[\s·,:-]+$/g, "")
    .trim();
}

/** 비교용 글(띄어쓰기·문장부호 뺌) */
const norm = (t: string) => t.normalize("NFKC").replace(/[\s.,!?~…。！？、'"“”‘’·()\-:]+/g, "").toLowerCase();
const bigrams = (t: string) => {
  const out = new Set<string>();
  for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2));
  return out;
};
/** 같은 일로 볼 만큼 비슷한가 */
export function similar(a: string, b: string): boolean {
  const x = norm(stripDue(a));
  const y = norm(stripDue(b));
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const bx = bigrams(x);
  const by = bigrams(y);
  if (!bx.size || !by.size) return false;
  let n = 0;
  for (const g of bx) if (by.has(g)) n++;
  return (2 * n) / (bx.size + by.size) >= 0.4;
}

/** 오늘 마감 하나(합친 뒤) */
export interface DeadlineItem {
  /** 하루 안에서 늘 같은 열쇠(시각 + 처음 말한 것의 글) */
  key: string;
  /** 마감(ms) */
  at: number;
  /** HH:MM */
  time: string;
  /** 안경에 쓸 「무엇」 */
  what: string;
  /** 가장 늦게 말한 때(ms) — 방금 말한 것이면 그 단계는 건너뜀 */
  saidAt: number;
  /** 근거(저장용): 출처·글 */
  quote: string;
}

interface Raw {
  min: number;
  what: string;
  saidAt: number;
  src: "keypoint" | "todo";
  quote: string;
}

/** 요점 기록 → 오늘 마감 후보 */
function fromKeypoints(list: ListenSuggestion[], today: string): Raw[] {
  const out: Raw[] = [];
  for (const s of list) {
    const said = Date.parse(s.saidAt);
    if (!Number.isFinite(said) || kstDate(said) !== today) continue;
    const min = s.due === today ? parseHhmm(s.dueTime) : null;
    const m = min ?? dueMinutesInText(s.title, said);
    if (m === null) continue;
    const what = stripDue(s.title);
    if (!what) continue;
    out.push({ min: m, what, saidAt: said, src: "keypoint", quote: tr("coreG2.quoteKeypoint", { id: s.id, text: s.title }) });
  }
  return out;
}

/** 대화 정리 → 오늘 마감 후보(who=me·due=오늘·time) */
function fromSummaries(list: TalkSummary[], today: string, now: number): Raw[] {
  const out: Raw[] = [];
  for (const s of list) {
    if (Date.parse(s.endedAt) < now - SUMMARY_LOOKBACK_MS || Date.parse(s.startedAt) > now) continue;
    const ins = readInsights(s.insights);
    if (!ins) continue;
    for (const t of ins.todos) {
      if (t.who !== "me" || t.due !== today) continue;
      const min = parseHhmm(t.time ?? null);
      const what = stripDue(t.text ?? "");
      if (min === null || !what) continue;
      out.push({ min, what, saidAt: Date.parse(s.endedAt), src: "todo", quote: tr("coreG2.quoteSummary", { id: s.firstConversationId, text: t.text ?? "" }) });
    }
  }
  return out;
}

/** 오늘 마감들(같은 시각·비슷한 글은 하나로, 시각 순). 순수 함수에 가깝다(repo 는 읽기만) */
export function todayDeadlines(repo: Pick<Repo, "listSuggestions" | "listTalkSummaries">, now: number): DeadlineItem[] {
  const today = kstDate(now);
  const raws = [...fromKeypoints(repo.listSuggestions({ scene: "keypoint", limit: 300 }), today), ...fromSummaries(repo.listTalkSummaries(), today, now)].sort(
    (a, b) => a.saidAt - b.saidAt,
  );
  const groups: Raw[][] = [];
  for (const r of raws) {
    const g = groups.find((x) => x[0]!.min === r.min && x.some((y) => similar(y.what, r.what)));
    if (g) g.push(r);
    else groups.push([r]);
  }
  const base = dayStart(today);
  return groups
    .map((g) => {
      const first = g[0]!;
      // 보이는 글: 정리 할 일(문장이 다듬어져 있음)이 있으면 그것, 없으면 처음 요점
      const shown = g.find((x) => x.src === "todo") ?? first;
      return {
        key: `${today}|${hhmm(first.min)}|${norm(first.what).slice(0, 24)}`,
        at: base + first.min * 60_000,
        time: hhmm(first.min),
        what: shown.what,
        saidAt: Math.max(...g.map((x) => x.saidAt)),
        quote: g.map((x) => x.quote).join(" / ").slice(0, QUOTE_MAX),
      };
    })
    .sort((a, b) => a.at - b.at);
}

/** 지금 들어선 단계(분) — 없으면 null(아직 60분 전이 안 됐거나 마감이 지남) */
export function stageAt(at: number, now: number): number | null {
  if (now >= at) return null;
  for (const s of [...DEADLINE_STAGES_MIN].sort((a, b) => a - b)) if (now >= at - s * 60_000) return s;
  return null;
}

/** 안경 글 「18:00 마감 · 그룹웨어 2단계 인증」 */
export const deadlineLine = (it: Pick<DeadlineItem, "time" | "what">) => tr("coreG2.deadlineLine", { time: it.time, what: it.what });

export interface DeadlineDeps {
  repo: Pick<Repo, "listSuggestions" | "listTalkSummaries" | "getKv" | "setKv">;
  /** 지금 붙어 있는 기기 */
  devices: () => string[];
  /** 공통 장치 offer(force) — G2Service.sceneHint */
  offer: (deviceId: string, d: HintDraft) => string;
  now?: () => number;
  log?: (m: string) => void;
}

/** 1분마다 tick: 들어선 단계의 마감을 붙은 기기에 한 번씩 */
export class DeadlineReminder {
  private readonly deps: DeadlineDeps;
  private readonly now: () => number;
  private readonly log: (m: string) => void;

  constructor(deps: DeadlineDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => {});
  }

  private done(): Record<string, string> {
    try {
      const v = JSON.parse(this.deps.repo.getKv(DONE_KEY) ?? "null") as unknown;
      return v && typeof v === "object" ? (v as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  /** 띄운 수 */
  tick(): number {
    const now = this.now();
    let shown = 0;
    try {
      const devices = this.deps.devices();
      if (!devices.length) return 0;
      const done = this.done();
      let dirty = false;
      for (const [k, at] of Object.entries(done))
        if (!(Date.parse(at) >= now - DONE_KEEP_MS)) {
          delete done[k];
          dirty = true;
        }
      for (const it of todayDeadlines(this.deps.repo, now)) {
        const stage = stageAt(it.at, now);
        if (stage === null) continue;
        const k = `${it.key}|${stage}`;
        if (done[k]) continue;
        if (now - it.saidAt < FRESH_SAID_MS) continue;
        const draft: HintDraft = { title: deadlineLine(it), quote: it.quote, rule: `d${DEADLINE_VERSION}:${stage}`, kind: "deadline", key: k };
        const r = devices.map((d) => this.deps.offer(d, draft));
        if (r.some((x) => x === "ok" || x === "dup")) {
          done[k] = new Date(now).toISOString();
          dirty = true;
          shown++;
          this.log(`deadline: ${it.time} 마감 ${stage}분 전 알림`);
        }
      }
      if (dirty) this.deps.repo.setKv(DONE_KEY, JSON.stringify(done));
    } catch (e) {
      this.log(`deadline 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
    return shown;
  }
}

