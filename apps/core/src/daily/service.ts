// 매일 질문 서비스(O-29): 아침 1개·저녁 2–3개 질문, follow-up·반영, 무시 줄이기, 밤 일기 초안, 주마다 「알게 된 것」 후보.
// - 질문은 daily_asks 한 줄씩(아침·저녁 자리, follow-up 은 부모 바로 뒤 seq). 앱 물음(쉬기·다시 시작)은 kind=system.
// - 시각: 리듬과 묶는다(O-29 고침 — 알림 묶기). 아침 질문 = 아침 브리핑 시각, 저녁 질문 = 저녁 정리 시각(slotTimes — 모듈이 리듬 설정에서 준다).
//   slotTimes 가 없을 때(단위 시험·평가 단독)만 kv daily.morning·daily.evening(기본 08:00·21:00). 저녁 답은 다음 날 03:00 까지 받는다.
// - 알림: 따로 보내지 않고 브리핑·저녁 정리 푸시 하나에 질문 글을 맨 앞에 싣는다(rideRhythm — 리듬 스케줄러가 부름). 그래서 하루 푸시는 둘을 넘지 않는다.
//   브리핑·정리 초안이 없는 날(꺼짐·낼 것 없음)만 질문 알림을 혼자 보낸다(kind question, ref daily:<자리>:<날>). 일기 초안은 알리지 않는다.
// - 위기 낱말: 그날 질문을 멈추고 도움 안내(rules.CRISIS_MESSAGE), 그날 초안은 만들지 않는다.
// - 일기 확정: 기록 일기(rec_diary)에 ext_id otto-daily:<날>로 넣는다(따로 저장소를 두지 않음). 확정 전 초안은 7일 뒤 지운다.
// - 알게 된 것: 사용자가 「맞아요」 한 것만 기억(memory_facts)에.
import type { Repo } from "../db/repo.ts";
import { t as tr } from "../i18n.ts";
import type { FactMemory } from "../memory/facts.ts";
import type { NotifyInput } from "../notify/engine.ts";
import { squash } from "../plan/interview-rules.ts";
import type { PlanStore } from "../plan/store.ts";
import type { RecordStore } from "../records/store.ts";
import { byId, DISTANCING, GENTLE_MORNING, FOLLOW_PER_EVENING, FOLLOW_PER_MORNING, type BankItem, type Slot } from "./bank.ts";
import { addDays, dowOf, kstDayOf, mondayOf, readDayFacts, type DayFacts } from "./context.ts";
import {
  answerSources,
  bodyOf,
  DIARY_MAX_CHARS,
  guardDraft,
  heardSources,
  MOOD_OF,
  QUOTE_MAX,
  recordSources,
  ruleDraft,
  SRC_LABEL,
  type AnswerInput,
  type DiarySource,
  type DraftSentence,
} from "./diary.ts";
import { weeklyCandidates } from "./insights.ts";
import { parseDiary, parseFollow, parsePick, type DailyModel, type FollowInput } from "./model.ts";
import {
  checkReflection,
  CRISIS_MESSAGE,
  DISTANCING_REST_DAYS,
  HARD_CLOSE,
  cutWords,
  keyPhrase,
  eveningPlan,
  followFor,
  HARD_CHOICES,
  isCrisisText,
  isFreshStart,
  isHardText,
  isNoneAnswer,
  PAUSE_CHOICES,
  PAUSE_TEXT,
  RESTART_CHOICES,
  RESTART_TEXT,
  ruleReflection,
  SYS_PAUSE,
  SYS_RESTART,
  THREE_DAYS,
  type DailyMode,
  type EveningHistory,
} from "./rules.ts";
import { eveningBase, positions, type PastAsk, type TodayAnswers } from "./select.ts";
import { localHm, zonedMs } from "@otto/shared/tz";

export type AskStatus = "open" | "answered" | "skipped" | "expired";
export type AskKind = "question" | "followup" | "system";
export type AskForm = "choice" | "scale" | "short" | "free";

export interface Ask {
  id: number;
  day: string;
  slot: Slot;
  seq: number;
  qid: string;
  kind: AskKind;
  parentId: number | null;
  text: string;
  form: AskForm;
  choices: string[];
  source: string | null;
  status: AskStatus;
  answer: string | null;
  reflection: string | null;
  meta: AskMeta;
  createdAt: string;
  answeredAt: string | null;
}

export interface AskMeta {
  vals?: Record<string, string>;
  goalId?: string | null;
  role?: string;
  /** if-then 반영의 if 자리 */
  ifPart?: string | null;
  /** 반영 꼴 */
  reflect?: "ifthen" | "affirm" | "plain";
  /** 고른 보기 번호 */
  choice?: number;
  /** 닫힌 까닭(위기·힘든 날) */
  closed?: "crisis" | "hard";
  /** 누가 골랐나 */
  pickedBy?: "model" | "rules";
  /** 짚은 그날 기록·일정(하루 하나씩) */
  topics?: string[];
  /** 질문 밑 도움말 */
  hint?: string | null;
  /** 사용자가 답을 고친 때 */
  editedAt?: string;
  /** 규칙이 고를 질문이 없어 대신 넣은 질문 */
  why?: "fallback";
}

export interface DraftRow {
  day: string;
  status: "draft" | "confirmed" | "skipped";
  sentences: DraftSentence[];
  sources: DiarySource[];
  mood: string | null;
  note: string | null;
  by: "model" | "rules";
  diaryId: number | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
}

export interface InsightRow {
  id: number;
  week: string;
  key: string;
  text: string;
  basis: string;
  sensitive: boolean;
  status: "proposed" | "accepted" | "rejected" | "passed";
  factId: number | null;
}

export class DailyError extends Error {
  readonly code: "not_found" | "invalid" | "conflict" | "unavailable";
  constructor(code: DailyError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export interface DailyDeps {
  repo: Repo;
  now: () => number;
  plan: () => PlanStore | undefined;
  records: () => RecordStore | undefined;
  facts: () => FactMemory | undefined;
  notify: (n: NotifyInput) => Promise<unknown>;
  model: DailyModel | null;
  log: (m: string) => void;
  /** 자리 시각(그날 아침 브리핑·저녁 정리 시각). 없으면 kv daily.morning·daily.evening */
  slotTimes?: (day: string) => { morning: string; evening: string };
}

/** 리듬 푸시에 싣는 질문(rideRhythm) */
export interface RhythmRide {
  /** 푸시 본문 맨 앞에 둘 글(질문) */
  lead: string;
  /** 리듬 초안이 없어 혼자 보낼 때 */
  alone: NotifyInput;
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const json = <T>(v: unknown, d: T): T => {
  try {
    return v ? (JSON.parse(str(v)) as T) : d;
  } catch {
    return d;
  }
};
// 주인 시간대(기본 Asia/Seoul — O-51 ②-1)
const kstHm = (ms: number) => localHm(ms);
const atKst = (day: string, hhmm: string) => zonedMs(day, hhmm);
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 초안 보관 기간(확정하지 않은 초안은 7일 뒤 지움 — O-29) */
export const DRAFT_KEEP_DAYS = 7;
/** 아침 한 줄 질문(고를 질문이 없는 날)의 보기 — 위기 다음 날에는 보기 없이 */
const MORNING_LINE_CHOICES = ["푹 잤다", "조금 피곤하다", "바쁜 날이 될 것 같다", "느긋한 아침"]; // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
/** 정한 「알게 된 것」 key 가 쉬는 날 수(8주) */
export const INSIGHT_REST_DAYS = 56;
/** 저녁 답을 받는 끝(다음 날 03:00) */
export const EVENING_GRACE = "03:00";
/** 자리 시각에서 이만큼 지나면 그날 알림은 보내지 않는다(늦게 켜진 core 가 밤중에 알리지 않게) */
const FIRE_WINDOW_MS = 3 * 3600_000;
/** 초안 만드는 때: 저녁 질문을 다 끝내고 30분 뒤, 아니면 23:00 */
const DRAFT_AFTER_DONE_MS = 30 * 60_000;
const DRAFT_AT = "23:00";

export class DailyService {
  private model: DailyModel | null;
  private readonly d: DailyDeps;
  constructor(d: DailyDeps) {
    this.d = d;
    this.model = d.model;
  }

  setModel(m: DailyModel | null): void {
    this.model = m;
  }

  private get db() {
    return this.d.repo.db;
  }

  // ── 설정 ─────────────────────────────

  settings(day = kstDayOf(this.d.now())): { morning: string; evening: string; mode: DailyMode; linked: boolean } {
    const kv = (k: string, d: string) => this.d.repo.getKv(k) ?? d;
    const mode = kv("daily.mode", "on");
    const md = mode === "three" || mode === "paused" ? mode : "on";
    if (this.d.slotTimes) return { ...this.d.slotTimes(day), mode: md, linked: true };
    const m = kv("daily.morning", "08:00");
    const e = kv("daily.evening", "21:00");
    return { morning: HM_RE.test(m) ? m : "08:00", evening: HM_RE.test(e) ? e : "21:00", mode: md, linked: false };
  }

  setSettings(p: { morning?: string; evening?: string; mode?: DailyMode }): ReturnType<DailyService["settings"]> {
    if (this.d.slotTimes && (p.morning !== undefined || p.evening !== undefined)) throw new DailyError("invalid", tr("coreNotify.dailySlotFollows"));
    if (p.morning !== undefined) {
      if (!HM_RE.test(p.morning)) throw new DailyError("invalid", tr("coreNotify.dailyBadMorning"));
      this.d.repo.setKv("daily.morning", p.morning);
    }
    if (p.evening !== undefined) {
      if (!HM_RE.test(p.evening)) throw new DailyError("invalid", tr("coreNotify.dailyBadEvening"));
      this.d.repo.setKv("daily.evening", p.evening);
    }
    if (p.mode !== undefined) this.setMode(p.mode, kstDayOf(this.d.now()));
    return this.settings();
  }

  private setMode(mode: DailyMode, day: string): void {
    if (!["on", "three", "paused"].includes(mode)) throw new DailyError("invalid", tr("coreNotify.dailyBadMode"));
    this.d.repo.setKv("daily.mode", mode);
    // 무시 셈을 오늘부터 다시(정한 날은 답한 날로 본다)
    this.d.repo.setKv("daily.resetFrom", day);
  }

  /**
   * 오늘 쓰는 모드: 저장한 모드, 단 7일 무시로 물은 「쉬기」 물음(sys.pause)에 답이 없으면 쉬는 중으로 본다.
   * 쉬는 중이면 월요일·1일(fresh start)에 아침 자리로 「다시 시작할까요」를 한 번 묻는다.
   */
  effectiveMode(day: string): DailyMode {
    const s = this.settings().mode;
    if (s === "paused") return "paused";
    const reset = this.d.repo.getKv("daily.resetFrom") ?? "";
    const p = this.db.prepare("SELECT day, status FROM daily_asks WHERE qid = ? AND day < ? AND day >= ? ORDER BY day DESC LIMIT 1").get(SYS_PAUSE, day, reset) as Row | undefined;
    if (p && str(p.status) !== "answered") return "paused";
    return s;
  }

  // ── 읽기 ─────────────────────────────

  private toAsk(r: Row): Ask {
    return {
      id: Number(r.id),
      day: str(r.day),
      slot: str(r.slot) as Slot,
      seq: Number(r.seq),
      qid: str(r.qid),
      kind: str(r.kind) as AskKind,
      parentId: r.parent_id == null ? null : Number(r.parent_id),
      text: str(r.text),
      form: str(r.form) as AskForm,
      choices: json<string[]>(r.choices_json, []),
      source: r.source == null ? null : str(r.source),
      status: str(r.status) as AskStatus,
      answer: r.answer == null ? null : str(r.answer),
      reflection: r.reflection == null ? null : str(r.reflection),
      meta: json<AskMeta>(r.meta_json, {}),
      createdAt: str(r.created_at),
      answeredAt: r.answered_at == null ? null : str(r.answered_at),
    };
  }

  asks(day: string, slot?: Slot): Ask[] {
    const rows = slot
      ? this.db.prepare("SELECT * FROM daily_asks WHERE day = ? AND slot = ? ORDER BY seq, id").all(day, slot)
      : this.db.prepare("SELECT * FROM daily_asks WHERE day = ? ORDER BY slot DESC, seq, id").all(day);
    return (rows as Row[]).map((r) => this.toAsk(r));
  }

  ask(id: number): Ask | undefined {
    const r = this.db.prepare("SELECT * FROM daily_asks WHERE id = ?").get(id) as Row | undefined;
    return r ? this.toAsk(r) : undefined;
  }

  private history(day: string): PastAsk[] {
    return (this.db.prepare("SELECT day, slot, qid, status, kind FROM daily_asks WHERE day >= ? AND day <= ?").all(addDays(day, -60), day) as Row[]).map((r) => ({
      day: str(r.day),
      slot: str(r.slot) as Slot,
      qid: str(r.qid),
      status: str(r.status) as PastAsk["status"],
      kind: str(r.kind) as PastAsk["kind"],
    }));
  }

  /** 저녁 무시 기록(앱 물음 빼고). 무시 셈을 다시 시작한 날(resetFrom) 앞은 보지 않는다 */
  private eveningHistory(day: string): EveningHistory[] {
    const reset = this.d.repo.getKv("daily.resetFrom") ?? "0000-00-00";
    const rows = this.db
      .prepare(
        "SELECT day, COUNT(*) AS asked, SUM(CASE WHEN status IN ('answered','skipped') THEN 1 ELSE 0 END) AS engaged FROM daily_asks WHERE slot = 'evening' AND kind = 'question' AND day >= ? AND day < ? GROUP BY day",
      )
      .all(reset > addDays(day, -30) ? reset : addDays(day, -30), day) as Row[];
    // 아침에 답한 날도 「왔다」로 본다(저녁만 놓친 날을 무시로 세지 않음 — 탓하지 않기)
    const morning = new Set((this.db.prepare("SELECT DISTINCT day FROM daily_asks WHERE slot = 'morning' AND status = 'answered' AND day >= ? AND day < ?").all(addDays(day, -30), day) as Row[]).map((r) => str(r.day)));
    return rows.map((r) => ({ day: str(r.day), asked: Number(r.asked), engaged: Number(r.engaged) + (morning.has(str(r.day)) ? 1 : 0) }));
  }

  goals(): { id: string; text: string; obstacle: { if: string; then: string } | null }[] {
    const plan = this.d.plan();
    if (!plan) return [];
    try {
      // 기간이 끝난 목표는 뺀다 — 계획을 처음부터 다시 한 뒤(O-41) 남은 지난 주 목표를 「올해 목표」로 묻지 않게
      const on = plan.today();
      const open = <T extends { periodEnd: string }>(gs: T[]) => gs.filter((g) => g.periodEnd >= on);
      const year = open(plan.list({ level: "year", status: "live" }));
      return (year.length ? year : open(plan.list({ status: "live" }))).map((g) => ({ id: g.id, text: g.text, obstacle: g.obstacle }));
    } catch (e) {
      this.d.log(`매일 질문: 목표를 못 읽었어요 — ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
  }

  facts(day: string): DayFacts {
    return readDayFacts(this.db, day, this.goals());
  }

  private todayAnswers(day: string): TodayAnswers {
    const out: TodayAnswers = {};
    for (const a of this.asks(day, "morning")) {
      if (a.meta.goalId) out.goalId = a.meta.goalId;
      if (a.status !== "answered" || !a.answer || isNoneAnswer(a.answer)) continue;
      if (a.qid === "m06_energy") {
        const n = Number(/\d+/.exec(a.answer)?.[0]);
        if (Number.isFinite(n) && n >= 0 && n <= 10) out.energy = n;
      }
      if (a.qid === "m07_done_one") out.doneOne = keyPhrase(a.answer, (a.meta.choice ?? -1) >= 0, 20) ?? cutWords(a.answer, 20);
      if (a.qid === "m01_cal_shift" || a.qid === "m04_tiny_step") out.step = a.answer;
    }
    return out;
  }

  private crisisDay(day: string): boolean {
    return this.d.repo.getKv(`daily.crisis.${day}`) === "1";
  }

  private lowMood(day: string): boolean {
    return this.d.repo.getKv(`daily.low.${day}`) === "1";
  }

  // ── 자리 만들기 ─────────────────────────────

  private insert(a: { day: string; slot: Slot; seq: number; qid: string; kind: AskKind; parentId?: number | null; text: string; form: AskForm; choices?: string[]; source?: string | null; meta?: AskMeta }): Ask {
    const r = this.db
      .prepare(
        "INSERT INTO daily_asks (day, slot, seq, qid, kind, parent_id, text, form, choices_json, source, status, meta_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?) RETURNING *",
      )
      .get(a.day, a.slot, a.seq, a.qid, a.kind, a.parentId ?? null, a.text, a.form, JSON.stringify(a.choices ?? []), a.source ?? null, JSON.stringify(a.meta ?? {}), new Date(this.d.now()).toISOString()) as Row;
    return this.toAsk(r);
  }

  /**
   * 자리 하나 채우기(이미 있으면 그대로). 돌려주는 push = 이 자리에서 알림을 보내도 되나.
   * 아침: 쉬는 중이면 월요일·1일에만 「다시 시작」 물음. 주 3회면 월·수·금만. 위기 날은 만들지 않는다.
   * 저녁: back-off 계획(rules.eveningPlan) → 질문 수·알림·쉬기 물음.
   */
  async ensureSlot(day: string, slot: Slot): Promise<{ asks: Ask[]; created: boolean; push: boolean; why: string | null }> {
    const have = this.asks(day, slot);
    if (have.length) return { asks: have, created: false, push: false, why: null };
    if (this.crisisDay(day)) return { asks: [], created: false, push: false, why: null };
    const mode = this.effectiveMode(day);
    if (slot === "morning") {
      if (mode === "paused") {
        const already = this.db.prepare("SELECT 1 FROM daily_asks WHERE qid = ? AND day = ?").get(SYS_RESTART, day);
        if (!isFreshStart(day) || already) return { asks: [], created: false, push: false, why: null };
        const a = this.insert({ day, slot, seq: 1, qid: SYS_RESTART, kind: "system", text: RESTART_TEXT, form: "choice", choices: RESTART_CHOICES });
        return { asks: [a], created: true, push: false, why: null };
      }
      if (mode === "three" && !THREE_DAYS.has(dowOf(day))) return { asks: [], created: false, push: false, why: null };
      const facts = this.facts(day);
      // 위기 안내가 있었던 다음 날 아침은 한 줄만(Fable 판정 O-29)
      if (this.crisisDay(addDays(day, -1))) {
        const g = GENTLE_MORNING;
        const a = this.insert({ day, slot, seq: 1, qid: g.id, kind: "question", text: g.text, form: "short", meta: { vals: {}, reflect: "plain", hint: g.hint ?? null } });
        return { asks: [a], created: true, push: false, why: null };
      }
      const pos = positions({ day, slot, facts, history: this.history(day), answers: {}, known: this.knownKeys() });
      let asks = await this.placePicks(day, slot, pos, facts);
      // 아침은 늘 하나: 고를 질문이 없으면(모두 쉬는 중·그날 맞는 빈칸 없음) 쉬운 한 줄 질문으로, 까닭은 로그에(Fable 재판정 — 일요일 아침 0개)
      if (!asks.length) {
        this.d.log(`매일 질문: ${day} 아침 — 고를 질문 없음(후보 ${pos.length}자리), 한 줄 질문으로`);
        const g = GENTLE_MORNING;
        asks = [this.insert({ day, slot, seq: 1, qid: g.id, kind: "question", text: g.text, form: "choice", choices: MORNING_LINE_CHOICES, meta: { vals: {}, reflect: "plain", pickedBy: "rules", why: "fallback" } })];
      }
      return { asks, created: asks.length > 0, push: asks.length > 0, why: null };
    }
    // 저녁
    const facts = this.facts(day);
    const answers = this.todayAnswers(day);
    const history = this.history(day);
    const lowMood = this.lowMood(day);
    const base = eveningBase({ day, slot, facts, history, answers, lowMood });
    const plan = eveningPlan(day, mode, this.eveningHistory(day), base);
    if (plan.askPause) {
      const a = this.insert({ day, slot, seq: 1, qid: SYS_PAUSE, kind: "system", text: PAUSE_TEXT, form: "choice", choices: PAUSE_CHOICES });
      return { asks: [a], created: true, push: false, why: null };
    }
    if (plan.count === 0) return { asks: [], created: false, push: false, why: null };
    const todayQids = this.asks(day, "morning").map((a) => a.qid);
    const pos = positions({ day, slot, facts, history, answers, lowMood, count: plan.count, todayQids, known: this.knownKeys() });
    const asks = await this.placePicks(day, slot, pos, facts);
    if (plan.why) this.d.repo.setKv(`daily.why.${day}`, plan.why);
    // 줄인 날: 답하면 그날 바로 원래 수로 채운다(research §4.2 「답하면 다음 날 정상」을 그날부터)
    if (plan.count < base && asks.length) this.d.repo.setKv(`daily.topup.${day}`, String(base));
    return { asks, created: asks.length > 0, push: plan.push && asks.length > 0, why: plan.why };
  }

  /** 자리마다 하나 고르기(모델 → 검증, 아니면 규칙 1등) 후 넣기 */
  /** 줄였던 저녁에 답이 오면 남은 자리를 채운다(한 번만) */
  private async topUp(day: string): Promise<Ask[]> {
    const want = Number(this.d.repo.getKv(`daily.topup.${day}`) ?? 0);
    if (!want) return [];
    const ev = this.asks(day, "evening");
    if (ev.some((a) => a.status === "open")) return [];
    this.d.repo.setKv(`daily.topup.${day}`, "0");
    this.d.repo.setKv(`daily.why.${day}`, "");
    const have = ev.filter((a) => a.kind === "question").length;
    if (have >= want) return [];
    const facts = this.facts(day);
    const todayQids = this.asks(day).map((a) => a.qid);
    const pos = positions({ day, slot: "evening", facts, history: this.history(day), answers: this.todayAnswers(day), lowMood: this.lowMood(day), count: want, todayQids, known: this.knownKeys() }).slice(0, want - have);
    const startSeq = Math.max(0, ...ev.map((a) => Math.floor(a.seq)));
    return this.placePicks(day, "evening", pos, facts, startSeq);
  }

  private async placePicks(day: string, slot: Slot, pos: ReturnType<typeof positions>, facts: DayFacts, startSeq = 0): Promise<Ask[]> {
    if (!pos.length) return [];
    let picks: (string | undefined)[] = pos.map(() => undefined);
    let by: "model" | "rules" = "rules";
    if (this.model) {
      try {
        const recent = this.history(day)
          .filter((h) => h.kind === "question" && h.day >= addDays(day, -7))
          .map((h) => byId(h.qid)?.text ?? h.qid);
        const raw = await this.model.pick({
          day,
          slot,
          positions: pos.map((p) => ({ role: p.role, candidates: p.candidates.map((c) => ({ id: c.item.id, text: c.text, category: c.item.category, goalLinked: c.item.goalLinked, source: c.source })) })),
          recent: [...new Set(recent)].slice(0, 12),
          facts: factLines(facts),
        });
        const got = parsePick(raw);
        if (got) {
          picks = pos.map((_p, i) => got[i]);
          by = "model";
        }
      } catch (e) {
        this.d.log(`매일 질문: 고르기 모델 실패, 규칙으로 — ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const used = new Set<string>();
    const cats = new Map<string, number>();
    for (const a of this.asks(day)) {
      const c = byId(a.qid)?.category;
      if (c) cats.set(c, (cats.get(c) ?? 0) + 1);
    }
    const out: Ask[] = [];
    // 하루 한 기록·일정에 질문 하나(이미 물은 것의 topics 는 meta 에)
    const topics = new Set<string>(this.asks(day).flatMap((a) => a.meta.topics ?? []));
    pos.forEach((p, i) => {
      const ok = (id: string | undefined) => {
        const c = p.candidates.find((x) => x.item.id === id);
        return c && !used.has(c.item.id) && (cats.get(c.item.category) ?? 0) < 2 && !c.topics.some((t) => topics.has(t)) ? c : undefined;
      };
      const modelPick = ok(picks[i]);
      const chosen = modelPick ?? p.candidates.map((c) => ok(c.item.id)).find(Boolean);
      if (!chosen) return;
      used.add(chosen.item.id);
      chosen.topics.forEach((t) => topics.add(t));
      cats.set(chosen.item.category, (cats.get(chosen.item.category) ?? 0) + 1);
      out.push(
        this.insert({
          day,
          slot,
          seq: startSeq + i + 1,
          qid: chosen.item.id,
          kind: "question",
          text: chosen.text,
          // 글 질문도 보기가 둘 이상이면 고르기 꼴(화면은 늘 직접 쓰기를 같이 둔다 — 「다른 것」)
          form: formOf(chosen.item.answerForm, chosen.choices),
          choices: chosen.choices,
          source: chosen.source,
          meta: {
            vals: chosen.vals,
            goalId: chosen.goalId,
            role: p.role,
            reflect: chosen.item.followUp.reflect,
            ifPart: ifPartOf(chosen.item, chosen.vals),
            pickedBy: modelPick ? by : "rules",
            topics: chosen.topics,
            ...(chosen.item.hint ? { hint: chosen.item.hint } : {}),
          },
        }),
      );
    });
    return out;
  }

  // ── 답하기 ─────────────────────────────

  /**
   * 답 하나. choice 는 보기 번호(고르기), text 는 글·점수.
   * 위기 낱말 → 그날 질문을 멈추고 안내. 힘든 답(저녁) → 거리두기 질문 하나(Kross)로 저녁을 닫는다.
   * 그 밖 → 은행 follow-up(조건이 맞고 상한 안일 때) 또는 반영 한 문장.
   */
  async answer(id: number, input: { text?: string; choice?: number }): Promise<{ ask: Ask; followup: Ask | null; crisis: string[] | null }> {
    const a = this.ask(id);
    if (!a) throw new DailyError("not_found", tr("coreNotify.dailyNoAsk"));
    if (a.status !== "open") throw new DailyError("conflict", tr("coreNotify.dailyAskClosed"));
    let answer = squash(input.text ?? "");
    let choice = -1;
    if (typeof input.choice === "number") {
      if (!Number.isInteger(input.choice) || input.choice < 0 || input.choice >= a.choices.length) throw new DailyError("invalid", tr("coreNotify.dailyNoChoice"));
      choice = input.choice;
      answer = answer ? `${a.choices[choice]} — ${answer}` : a.choices[choice]!;
    }
    if (a.form === "scale" && !answer) throw new DailyError("invalid", tr("coreNotify.dailyPickScore"));
    if (!answer) throw new DailyError("invalid", tr("coreNotify.dailyEmptyAnswer"));
    if (answer.length > 2000) throw new DailyError("invalid", tr("coreNotify.dailyLongAnswer"));
    const at = new Date(this.d.now()).toISOString();
    const meta: AskMeta = { ...a.meta, ...(choice >= 0 ? { choice } : {}) };

    // 위기 낱말 — 질문을 멈추고 도움 안내(그날 남은 질문은 닫고, 초안도 만들지 않는다)
    if (isCrisisText(answer)) {
      this.db.prepare("UPDATE daily_asks SET status = 'answered', answer = ?, reflection = NULL, meta_json = ?, answered_at = ? WHERE id = ?").run(answer, JSON.stringify({ ...meta, closed: "crisis" }), at, id);
      this.closeOpen(a.day, "crisis");
      this.d.repo.setKv(`daily.crisis.${a.day}`, "1");
      this.d.log(`매일 질문: ${a.day} 위기 낱말 — 질문을 멈추고 도움 안내`);
      return { ask: this.ask(id)!, followup: null, crisis: CRISIS_MESSAGE };
    }

    // 앱 물음(쉬기·다시 시작)
    if (a.kind === "system") {
      const label = choice >= 0 ? a.choices[choice]! : answer;
      const mode: DailyMode = /3/.test(label) ? "three" : /쉬/.test(label) ? "paused" : "on"; // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
      this.setMode(mode, a.day);
      const reflection = mode === "on" ? "그대로 이어 갈게요." : mode === "three" ? "월·수·금 저녁에만 물을게요." : "쉬어 갈게요. 월요일이나 1일에 한 번만 다시 물을게요."; // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
      this.db.prepare("UPDATE daily_asks SET status = 'answered', answer = ?, reflection = ?, meta_json = ?, answered_at = ? WHERE id = ?").run(answer, reflection, JSON.stringify(meta), at, id);
      return { ask: this.ask(id)!, followup: null, crisis: null };
    }

    const item = a.qid === DISTANCING.id ? DISTANCING : byId(a.qid);
    const hard = a.slot === "evening" && ((a.qid === "e13_feeling_word" && choice >= 0 && HARD_CHOICES.has(a.choices[choice]!)) || (a.qid !== DISTANCING.id && isHardText(answer)));
    const followsInSlot = this.asks(a.day, a.slot).filter((x) => x.kind === "followup").length;
    const cap = a.slot === "evening" ? FOLLOW_PER_EVENING : FOLLOW_PER_MORNING;
    let followup: Ask | null = null;
    let reflection: string | null = null;

    if (hard) {
      // 힘든 답: 감정 낱말 하나 + 거리두기 질문 하나에서 멈춘다(Kross 2011, Watkins 2008 — 「왜」를 묻지 않음). 남은 저녁 질문은 닫는다
      this.d.repo.setKv(`daily.low.${a.day}`, "1");
      this.db.prepare("UPDATE daily_asks SET status = 'answered', answer = ?, reflection = NULL, meta_json = ?, answered_at = ? WHERE id = ?").run(answer, JSON.stringify(meta), at, id);
      this.closeOpen(a.day, "hard", "evening");
      // 거리두기 질문은 7일에 한 번(같은 물음을 힘든 날마다 되풀이하지 않는다) — 그 밖의 날은 「오늘은 여기까지만」으로 닫는다
      const recent = this.db
        .prepare("SELECT 1 FROM daily_asks WHERE qid = ? AND day > ? AND day <= ? LIMIT 1")
        .get(DISTANCING.id, addDays(a.day, -DISTANCING_REST_DAYS), a.day);
      if (recent) {
        this.db.prepare("UPDATE daily_asks SET reflection = ? WHERE id = ?").run(HARD_CLOSE, id);
        this.markDone(a.day);
        return { ask: this.ask(id)!, followup: null, crisis: null };
      }
      followup = this.insert({ day: a.day, slot: "evening", seq: a.seq + 0.5, qid: DISTANCING.id, kind: "followup", parentId: a.id, text: DISTANCING.text, form: "short", choices: [], meta: { reflect: "plain", hint: DISTANCING.hint ?? null } });
      return { ask: this.ask(id)!, followup, crisis: null };
    }

    if (item && a.kind === "question" && followsInSlot < cap) {
      const dec = followFor(item, answer, choice, { morningEnergy: this.todayAnswers(a.day).energy ?? null, vals: a.meta.vals ?? {} });
      let ask = dec.ask;
      if (ask && this.model) {
        try {
          const fin: FollowInput = { question: a.text, answer, candidate: ask.text, reflect: dec.reflect, ifPart: a.meta.ifPart ?? null };
          const got = parseFollow(await this.model.follow(fin));
          if (got && !got.ask) {
            ask = null;
            reflection = (await this.guardedReflection(fin, got.reflection, answer, a.text)) ?? ruleReflection(dec.reflect, answer, { ifPart: a.meta.ifPart ?? null, picked: choice >= 0 });
          }
        } catch (e) {
          this.d.log(`매일 질문: follow-up 모델 실패, 규칙으로 — ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (ask) {
        const key = keyPhrase(answer, choice >= 0);
        const ifPart = a.qid === "m03_hard_moment" ? (key ? `「${key}」에 계획이 밀리면` : "그때 계획이 밀리면") : a.qid === "e23_blocked" || a.qid === "e24_obstacle_showed" ? "같은 상황이 오면" : null; // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
        followup = this.insert({
          day: a.day,
          slot: a.slot,
          seq: a.seq + 0.5,
          qid: `${a.qid}.f`,
          kind: "followup",
          parentId: a.id,
          text: ask.text,
          form: ask.form,
          choices: ask.choices,
          meta: { reflect: item.followUp.reflect === "ifthen" || ifPart ? "ifthen" : "plain", ifPart, vals: a.meta.vals ?? {} },
        });
      }
    }
    if (!followup && !reflection) reflection = item?.note ?? (await this.reflect(a, answer, choice >= 0 && !input.text));
    this.db.prepare("UPDATE daily_asks SET status = 'answered', answer = ?, reflection = ?, meta_json = ?, answered_at = ? WHERE id = ?").run(answer, reflection, JSON.stringify(meta), at, id);
    if (a.slot === "evening") await this.topUp(a.day);
    this.markDone(a.day);
    return { ask: this.ask(id)!, followup, crisis: null };
  }

  /** 반영 한 문장: 모델(가드 통과) → 아니면 규칙 */
  private async reflect(a: Ask, answer: string, pickedOnly = false): Promise<string | null> {
    const kind = a.meta.reflect ?? "plain";
    // 보기만 고른 답은 화면에 이미 그 낱말이 있다 — 반영을 붙이지 않는다(「적어 둘게요」 되풀이가 소음이라는 판정, O-29)
    if (pickedOnly && !(kind === "ifthen" && a.meta.ifPart)) return null;
    if (this.model && !isNoneAnswer(answer)) {
      try {
        const input: FollowInput = { question: a.text, answer, candidate: null, reflect: kind, ifPart: a.meta.ifPart ?? null };
        const got = parseFollow(await this.model.follow(input));
        const ok = await this.guardedReflection(input, got?.reflection ?? "", answer, a.text);
        if (ok) return ok;
      } catch (e) {
        this.d.log(`매일 질문: 반영 모델 실패, 규칙으로 — ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return ruleReflection(kind, answer, { ifPart: a.meta.ifPart ?? null, picked: pickedOnly });
  }

  /** 모델 반영 가드: 걸리면 까닭을 주고 한 번만 다시 쓰게 한다. 또 걸리면 null(규칙 반영으로) */
  private async guardedReflection(input: FollowInput, first: string, answer: string, question: string): Promise<string | null> {
    if (!first) return null;
    const why = checkReflection(first, answer, question);
    if (!why) return first;
    this.d.log(`매일 질문: 반영 가드 — ${why}, 한 번 다시 씀`);
    if (!this.model) return null;
    try {
      const again = parseFollow(await this.model.follow({ ...input, candidate: null, retry: { reflection: first, why } }));
      const r = again?.reflection ?? "";
      const why2 = r ? checkReflection(r, answer, question) : "빈 반영"; // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
      if (!why2) return r;
      this.d.log(`매일 질문: 반영 가드 — 다시 쓴 것도 ${why2}, 규칙 반영으로`);
    } catch (e) {
      this.d.log(`매일 질문: 반영 다시 쓰기 실패 — ${e instanceof Error ? e.message : String(e)}`);
    }
    return null;
  }

  /**
   * 답 고치기(보기를 잘못 눌렀을 때 등): 답만 바꾸고 follow-up·반영은 새로 만들지 않는다(반영은 지운다).
   * 일기 초안·알게 된 것은 이 답을 다시 읽는다 — 아직 손대지 않은 초안이면 다시 만든다.
   */
  async editAnswer(id: number, input: { text?: string; choice?: number }): Promise<Ask> {
    const a = this.ask(id);
    if (!a) throw new DailyError("not_found", tr("coreNotify.dailyNoAsk"));
    if (a.status !== "answered" || a.kind === "system") throw new DailyError("conflict", tr("coreNotify.dailyEditAnswered"));
    if (a.meta.closed === "crisis") throw new DailyError("conflict", tr("coreNotify.dailyCantEdit"));
    let answer = squash(input.text ?? "");
    const meta: AskMeta = { ...a.meta, editedAt: new Date(this.d.now()).toISOString() };
    delete meta.choice;
    if (typeof input.choice === "number") {
      if (!Number.isInteger(input.choice) || input.choice < 0 || input.choice >= a.choices.length) throw new DailyError("invalid", tr("coreNotify.dailyNoChoice"));
      meta.choice = input.choice;
      answer = answer ? `${a.choices[input.choice]} — ${answer}` : a.choices[input.choice]!;
    }
    if (!answer) throw new DailyError("invalid", tr("coreNotify.dailyEmptyAnswer"));
    if (answer.length > 2000) throw new DailyError("invalid", tr("coreNotify.dailyLongAnswer"));
    if (isCrisisText(answer)) {
      this.db.prepare("UPDATE daily_asks SET answer = ?, reflection = NULL, meta_json = ? WHERE id = ?").run(answer, JSON.stringify({ ...meta, closed: "crisis" }), id);
      this.closeOpen(a.day, "crisis");
      this.d.repo.setKv(`daily.crisis.${a.day}`, "1");
      return this.ask(id)!;
    }
    this.db.prepare("UPDATE daily_asks SET answer = ?, reflection = NULL, meta_json = ? WHERE id = ?").run(answer, JSON.stringify(meta), id);
    const d = this.draftRow(a.day);
    if (d && d.status === "draft" && d.createdAt === d.updatedAt) await this.build(a.day, { force: true });
    return this.ask(id)!;
  }

  /**
   * 「그런 뜻이 아니었어요」: 위기 안내를 거두고 그날 흐름을 되돌린다 — 닫힌 질문을 다시 열고, 위기로 적힌 답은 보통 답으로.
   * 초안을 「만들지 않았어요」로 적어 두었으면 지운다(밤에 다시 만든다).
   */
  undoCrisis(day: string): Ask[] {
    if (!this.crisisDay(day)) throw new DailyError("conflict", tr("coreNotify.dailyNoCrisis"));
    this.d.repo.setKv(`daily.crisis.${day}`, "");
    for (const x of this.asks(day)) {
      if (x.meta.closed !== "crisis") continue;
      const { closed: _c, ...rest } = x.meta;
      if (x.status === "expired") this.db.prepare("UPDATE daily_asks SET status = 'open', meta_json = ? WHERE id = ?").run(JSON.stringify(rest), x.id);
      else this.db.prepare("UPDATE daily_asks SET meta_json = ? WHERE id = ?").run(JSON.stringify(rest), x.id);
    }
    this.db.prepare("DELETE FROM daily_drafts WHERE day = ? AND status = 'skipped'").run(day);
    this.d.log(`매일 질문: ${day} 위기 안내 거둠(사용자 「그런 뜻이 아니었어요」)`);
    return this.asks(day);
  }

  /** 「맞아요」 한 알게 된 것의 key(질문 고르기가 쓴다 — research §6) */
  knownKeys(): string[] {
    return (this.db.prepare("SELECT key FROM daily_insights WHERE status = 'accepted'").all() as Row[]).map((r) => str(r.key));
  }

  skip(id: number): Ask {
    const a = this.ask(id);
    if (!a) throw new DailyError("not_found", tr("coreNotify.dailyNoAsk"));
    if (a.status !== "open") throw new DailyError("conflict", tr("coreNotify.dailyAskClosed"));
    this.db.prepare("UPDATE daily_asks SET status = 'skipped', answered_at = ? WHERE id = ?").run(new Date(this.d.now()).toISOString(), id);
    this.markDone(a.day);
    return this.ask(id)!;
  }

  private closeOpen(day: string, why: "crisis" | "hard", slot?: Slot): void {
    for (const x of this.asks(day, slot)) {
      if (x.status !== "open") continue;
      this.db.prepare("UPDATE daily_asks SET status = 'expired', meta_json = ? WHERE id = ?").run(JSON.stringify({ ...x.meta, closed: why }), x.id);
    }
  }

  /** 저녁 질문이 모두 닫혔으면 그 때를 적는다(초안은 30분 뒤) */
  private markDone(day: string): void {
    const ev = this.asks(day, "evening");
    if (ev.length && ev.every((x) => x.status !== "open")) this.d.repo.setKv(`daily.done.${day}`, String(this.d.now()));
  }

  // ── 오늘 카드 ─────────────────────────────

  /** 지금 보여 줄 날: 03:00 전이면 저녁은 어제 것 */
  eveningDay(now = this.d.now()): string {
    const today = kstDayOf(now);
    return kstHm(now) < EVENING_GRACE ? addDays(today, -1) : today;
  }

  /** 오늘 카드 한 벌. 자리 시각이 지났으면 그 자리를 만든다(바탕 일이 꺼져 있어도 카드는 뜬다) */
  async view(): Promise<DailyView> {
    const now = this.d.now();
    const s = this.settings();
    const today = kstDayOf(now);
    const evDay = this.eveningDay(now);
    const hm = kstHm(now);
    if (evDay === today && hm >= "05:00") await this.ensureSlot(today, "morning");
    if (evDay !== today || hm >= s.evening) await this.ensureSlot(evDay, "evening");
    // 새벽(05:00 전)에는 아침 자리를 보이지 않는다 — 어제 저녁 자리만(미리 보기 시계 03:55 에 아침 질문이 보였다, O-29 판정)
    const morning = hm >= "05:00" ? this.asks(today, "morning") : [];
    const evening = this.asks(evDay, "evening");
    const draft = this.draftRow(evDay) ?? (evDay !== addDays(today, -1) ? this.draftRow(addDays(today, -1)) : undefined);
    return {
      day: today,
      eveningDay: evDay,
      settings: s,
      mode: this.effectiveMode(today),
      morning: morning.map(publicAsk),
      evening: evening.map(publicAsk),
      eveningAt: s.evening,
      why: this.d.repo.getKv(`daily.why.${evDay}`) || null,
      crisis: this.crisisDay(today) || this.crisisDay(evDay) ? CRISIS_MESSAGE : null,
      crisisDay: this.crisisDay(evDay) ? evDay : this.crisisDay(today) ? today : null,
      draft: draft && draft.status === "draft" ? draftSummary(draft) : null,
      insights: this.insights("proposed"),
    };
  }

  // ── 바탕 일(30초마다 — rhythm 스케줄러) ─────────────────────────────

  async tick(): Promise<void> {
    const now = this.d.now();
    const today = kstDayOf(now);
    const s = this.settings();
    this.expire(now);
    this.purgeDrafts(now);
    // 리듬 스케줄러가 같은 차례 앞에서 rideRhythm 으로 자리를 만들었으면(브리핑·정리 푸시에 실림) 여기서는 건너뛴다.
    // 리듬이 이 자리를 내지 않은 날(늦게 켜짐 등)만 여기서 자리를 만들고, 알림은 혼자 보낸다
    for (const slot of ["morning", "evening"] as const) {
      const at = atKst(today, slot === "morning" ? s.morning : s.evening);
      if (now < at) continue;
      const ride = await this.claimSlot(today, slot);
      if (!ride || now - at > FIRE_WINDOW_MS) continue;
      await this.d.notify(ride.alone);
    }
    // 밤 일기 초안: 저녁을 다 끝내고 30분 뒤, 아니면 23:00(어제 것도 아직 없으면)
    for (const day of [addDays(today, -1), today]) {
      if (this.draftRow(day)) continue;
      const done = Number(this.d.repo.getKv(`daily.done.${day}`) ?? 0);
      const due = now >= atKst(day, DRAFT_AT) || (done > 0 && now - done >= DRAFT_AFTER_DONE_MS);
      if (due && this.answeredCount(day) > 0) await this.build(day);
    }
    // 알게 된 것: 일요일 저녁 시각 뒤 한 번
    if (dowOf(today) === 0 && kstHm(now) >= s.evening && !this.d.repo.getKv(`daily.insights.${mondayOf(today)}`)) this.buildInsights(today);
  }

  /**
   * 리듬 푸시(아침 브리핑·저녁 정리)에 실을 질문 — 리듬 스케줄러가 그 푸시를 만들기 직전에 부른다(O-29 알림 묶기).
   * 그 자리를 만들고(이미 만들었으면 null), 알림을 보내도 되는 날(무시 줄이기가 끄지 않은 날)이면 질문 글을 돌려준다.
   */
  async rideRhythm(kind: "briefing" | "wrap" | "midweek", day: string): Promise<RhythmRide | null> {
    if (kind === "midweek") return null;
    return this.claimSlot(day, kind === "briefing" ? "morning" : "evening");
  }

  /** 자리 하나를 한 번만 연다(kv daily.fired.<자리>.<날>). 알림을 보낼 날이면 실을 글·혼자 보낼 알림 */
  private async claimSlot(day: string, slot: Slot): Promise<RhythmRide | null> {
    const key = `daily.fired.${slot}.${day}`;
    if (this.d.repo.getKv(key)) return null;
    this.d.repo.setKv(key, "1");
    const r = await this.ensureSlot(day, slot);
    if (!r.created || !r.push) return null;
    const qs = r.asks.filter((x) => x.kind === "question");
    if (!qs.length) return null;
    const lead = pushLead(slot, qs);
    return {
      lead,
      alone: { kind: "question", title: slot === "morning" ? tr("coreNotify.dailyPushMorning") : tr("coreNotify.dailyPushEvening"), body: lead, url: "/#/today", tag: `otto-daily-${slot}`, ref: `daily:${slot}:${day}` },
    };
  }

  /** 다음 날 03:00 이 지난 열린 질문은 닫는다(답이 없던 것으로) */
  expire(now = this.d.now()): number {
    const cut = this.eveningDay(now);
    return Number(this.db.prepare("UPDATE daily_asks SET status = 'expired' WHERE status = 'open' AND day < ?").run(cut).changes);
  }

  /** 확정하지 않은 초안은 7일 뒤 지운다(확정한 것·버린 표시는 남긴다 — 다시 만들지 않게) */
  purgeDrafts(now = this.d.now()): number {
    const before = new Date(now - DRAFT_KEEP_DAYS * 86_400_000).toISOString();
    return Number(this.db.prepare("DELETE FROM daily_drafts WHERE status = 'draft' AND created_at < ?").run(before).changes);
  }

  private answeredCount(day: string): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM daily_asks WHERE day = ? AND status = 'answered' AND kind != 'system'").get(day) as Row).n);
  }

  // ── 일기 초안 ─────────────────────────────

  private toDraft(r: Row): DraftRow {
    return {
      day: str(r.day),
      status: str(r.status) as DraftRow["status"],
      sentences: json<DraftSentence[]>(r.sentences_json, []),
      sources: json<DiarySource[]>(r.sources_json, []),
      mood: r.mood == null ? null : str(r.mood),
      note: r.note == null ? null : str(r.note),
      by: str(r.by) as DraftRow["by"],
      diaryId: r.diary_id == null ? null : Number(r.diary_id),
      createdAt: str(r.created_at),
      updatedAt: str(r.updated_at),
      confirmedAt: r.confirmed_at == null ? null : str(r.confirmed_at),
    };
  }

  draftRow(day: string): DraftRow | undefined {
    const r = this.db.prepare("SELECT * FROM daily_drafts WHERE day = ?").get(day) as Row | undefined;
    return r ? this.toDraft(r) : undefined;
  }

  /** 초안 재료(답 → 기록 → 들은 대화) */
  sources(day: string): DiarySource[] {
    const all = this.asks(day);
    const byIdMap = new Map(all.map((a) => [a.id, a]));
    const answers: AnswerInput[] = all
      .filter((a) => a.status === "answered" && a.kind !== "system" && a.answer && a.meta.closed !== "crisis")
      .map((a) => {
        const parent = a.parentId ? byIdMap.get(a.parentId) : undefined;
        // follow-up 답은 부모의 follow-up 일기 틀({p} = 부모 답, 「6.0km 러닝은 시간이 있어서 잘됐다」). 거리두기는 제 틀(「친구라면 「…」」).
        // 힘든 말은 틀 없이 그 말 그대로 한 문장(Fable 판정 — 「아이 수영 강습은 진짜 힘들었다서 좋았다」 같은 꼴을 막는다)
        const qid = a.qid === DISTANCING.id ? a.qid : isHardText(a.answer!) ? "" : a.kind === "followup" ? `${a.qid.replace(/\.f$/, "")}.f` : a.qid;
        const vals = { ...(a.meta.vals ?? {}), ...(parent?.answer ? { p: keyPhrase(parent.answer, (parent.meta.choice ?? -1) >= 0, 20) ?? cutWords(parent.answer, 20) } : {}) };
        return { id: a.id, slot: a.slot, qid, q: a.text, answer: a.answer!, vals, followup: a.kind === "followup" };
      });
    const src = answerSources(answers);
    const f = this.facts(day);
    return [...src, ...recordSources(f), ...heardSources(f)];
  }

  /** 초안 만들기(다시 만들기면 force). 답이 하나도 없으면 만들지 않는다. 위기 날은 「만들지 않았어요」 표시만 */
  async build(day: string, o: { force?: boolean } = {}): Promise<DraftRow | null> {
    const old = this.draftRow(day);
    if (old && (old.status === "confirmed" || !o.force)) return old;
    const nowIso = new Date(this.d.now()).toISOString();
    const save = (d: { status: DraftRow["status"]; sentences: DraftSentence[]; sources: DiarySource[]; mood: string | null; note: string | null; by: DraftRow["by"] }) => {
      this.db
        .prepare(
          `INSERT INTO daily_drafts (day, status, sentences_json, sources_json, mood, note, by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(day) DO UPDATE SET status = excluded.status, sentences_json = excluded.sentences_json, sources_json = excluded.sources_json, mood = excluded.mood, note = excluded.note, by = excluded.by, updated_at = excluded.updated_at`,
        )
        .run(day, d.status, JSON.stringify(d.sentences), JSON.stringify(d.sources), d.mood, d.note, d.by, nowIso, nowIso);
      return this.draftRow(day)!;
    };
    if (this.crisisDay(day)) return save({ status: "skipped", sentences: [], sources: [], mood: null, note: tr("coreNotify.draftSkippedCrisis"), by: "rules" });
    if (this.answeredCount(day) === 0) return null;
    const sources = this.sources(day);
    // 답한 날엔 초안을 만든다: 쓸 만한 답이 없으면(「몰라」만) 기록·들은 대화로, 그것도 없으면 그렇다고 한 줄(Fable 재판정)
    let shortNote: string | null = null;
    if (!sources.some((s) => s.kind === "answer")) {
      if (!sources.length) return save({ status: "skipped", sentences: [], sources: [], mood: null, note: tr("coreNotify.draftSkippedEmpty"), by: "rules" });
      shortNote = tr("coreNotify.draftShort");
    }
    let sentences: DraftSentence[] | null = null;
    let by: DraftRow["by"] = "rules";
    let note: string | null = null;
    if (this.model) {
      try {
        const raw = parseDiary(
          await this.model.diary({ day, sources: sources.map((s) => ({ id: s.id, kind: s.kind, label: s.label, text: s.text, ...(s.q ? { q: s.q } : {}) })), maxChars: DIARY_MAX_CHARS, maxQuotes: QUOTE_MAX }),
        );
        if (raw?.length) {
          const g = guardDraft(raw, sources);
          sentences = g.sentences;
          by = "model";
          if (g.dropped.length) {
            note = tr("coreNotify.draftDropped", { count: g.dropped.length });
            this.d.log(`매일 질문: ${day} 초안 가드 — ${g.dropped.map((x) => x.why).join(", ")}`);
          }
        }
      } catch (e) {
        this.d.log(`매일 질문: 초안 모델 실패, 규칙으로 — ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    sentences ??= ruleDraft(sources);
    if (shortNote) note = note ? `${shortNote} · ${note}` : shortNote;
    const feel = this.asks(day, "evening").find((a) => a.qid === "e13_feeling_word" && a.status === "answered");
    const mood = feel?.meta.choice != null ? (MOOD_OF[feel.choices[feel.meta.choice] ?? ""] ?? null) : null;
    return save({ status: "draft", sentences, sources, mood, note, by });
  }

  /** 사용자가 고친 초안 저장(사용자 글은 가드하지 않는다 — 그 사람 말이다). 출처 표시는 사용자가 고친 문장이면 「내 글」 */
  saveDraft(day: string, p: { sentences?: { text: string; src?: string; refs?: string[]; quote?: boolean }[]; mood?: string | null }): DraftRow {
    const d = this.draftRow(day);
    if (!d) throw new DailyError("not_found", tr("coreNotify.dailyNoDraft"));
    if (d.status !== "draft") throw new DailyError("conflict", tr("coreNotify.dailyDraftDone"));
    const sentences = p.sentences
      ? p.sentences
          .map((s) => ({ text: squash(s.text), src: (["answer", "record", "heard"].includes(s.src ?? "") ? s.src : "answer") as DraftSentence["src"], refs: (s.refs ?? []).filter((x) => typeof x === "string"), quote: !!s.quote }))
          .filter((s) => s.text)
      : d.sentences;
    if (sentences.reduce((n, s) => n + s.text.length, 0) > 4000) throw new DailyError("invalid", tr("coreNotify.dailyDiaryLong"));
    const mood = p.mood === undefined ? d.mood : p.mood;
    this.db.prepare("UPDATE daily_drafts SET sentences_json = ?, mood = ?, updated_at = ? WHERE day = ?").run(JSON.stringify(sentences), mood, new Date(this.d.now()).toISOString(), day);
    return this.draftRow(day)!;
  }

  /** 확정: 기록 일기(rec_diary)에 ext_id otto-daily:<날>로 넣는다(같은 날 다시 확정하면 고침) */
  confirm(day: string, p: { sentences?: { text: string; src?: string; refs?: string[]; quote?: boolean }[]; mood?: string | null } = {}): { draft: DraftRow; diaryId: number } {
    if (p.sentences || p.mood !== undefined) this.saveDraft(day, p);
    const d = this.draftRow(day);
    if (!d) throw new DailyError("not_found", tr("coreNotify.dailyNoDraft"));
    if (d.status === "skipped") throw new DailyError("conflict", tr("coreNotify.dailyDraftDropped"));
    const records = this.d.records();
    if (!records) throw new DailyError("unavailable", tr("coreNotify.dailyNoRecords"));
    const body = bodyOf(d.sentences);
    if (!body) throw new DailyError("invalid", tr("coreNotify.dailyDiaryEmpty"));
    const { record } = records.upsertByExtId("diary", `otto-daily:${day}`, { date: day, bodyMd: body, ...(d.mood ? { mood: d.mood } : {}), tags: ["매일 질문"] }, { actor: "me" }); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
    const at = new Date(this.d.now()).toISOString();
    this.db.prepare("UPDATE daily_drafts SET status = 'confirmed', diary_id = ?, confirmed_at = ?, updated_at = ? WHERE day = ?").run(record.id, at, at, day);
    return { draft: this.draftRow(day)!, diaryId: Number(record.id) };
  }

  discard(day: string): DraftRow {
    const d = this.draftRow(day);
    if (!d) throw new DailyError("not_found", tr("coreNotify.dailyNoDraft"));
    if (d.status === "confirmed") throw new DailyError("conflict", tr("coreNotify.dailyDiaryConfirmed"));
    this.db.prepare("UPDATE daily_drafts SET status = 'skipped', updated_at = ? WHERE day = ?").run(new Date(this.d.now()).toISOString(), day);
    return this.draftRow(day)!;
  }

  drafts(): ReturnType<typeof draftSummary>[] {
    return (this.db.prepare("SELECT * FROM daily_drafts WHERE status = 'draft' ORDER BY day DESC").all() as Row[]).map((r) => draftSummary(this.toDraft(r)));
  }

  // ── 알게 된 것 ─────────────────────────────

  /** 주 후보 만들기(일요일). 지난주 답 안 한 후보는 passed */
  buildInsights(day: string): InsightRow[] {
    const week = mondayOf(day);
    this.d.repo.setKv(`daily.insights.${week}`, "1");
    this.db.prepare("UPDATE daily_insights SET status = 'passed', decided_at = ? WHERE status = 'proposed' AND week < ?").run(new Date(this.d.now()).toISOString(), week);
    const from = addDays(day, -27);
    // 위기로 닫힌 답은 재료가 아니다
    const rows = (
      this.db
        .prepare("SELECT day, qid, answer FROM daily_asks WHERE status = 'answered' AND kind = 'question' AND day BETWEEN ? AND ? AND COALESCE(json_extract(meta_json, '$.closed'), '') != 'crisis'")
        .all(from, day) as Row[]
    ).map((r) => ({
      day: str(r.day),
      qid: str(r.qid),
      answer: str(r.answer),
    }));
    let workDays = new Set<string>();
    try {
      workDays = new Set((this.db.prepare("SELECT DISTINCT date FROM rec_workout WHERE kind != 'body' AND date BETWEEN ? AND ?").all(from, day) as Row[]).map((r) => str(r.date)));
    } catch {
      /* 운동 표 없음 */
    }
    const at = new Date(this.d.now()).toISOString();
    // 정한 key(맞아요·아니에요·넘김)는 8주 쉰다 — 값이 바뀌면 key 가 달라 다시 나온다
    const restFrom = new Date(this.d.now() - INSIGHT_REST_DAYS * 86_400_000).toISOString();
    const resting = new Set((this.db.prepare("SELECT key FROM daily_insights WHERE status IN ('accepted', 'rejected', 'passed') AND decided_at >= ?").all(restFrom) as Row[]).map((r) => str(r.key)));
    for (const c of weeklyCandidates(rows, workDays)) {
      if (resting.has(c.key)) continue;
      this.db.prepare("INSERT OR IGNORE INTO daily_insights (week, key, text, basis, sensitive, status, created_at) VALUES (?, ?, ?, ?, ?, 'proposed', ?)").run(week, c.key, c.text, c.basis, c.sensitive ? 1 : 0, at);
    }
    return this.insights("proposed");
  }

  insights(status?: InsightRow["status"]): InsightRow[] {
    const rows = (status ? this.db.prepare("SELECT * FROM daily_insights WHERE status = ? ORDER BY id DESC").all(status) : this.db.prepare("SELECT * FROM daily_insights ORDER BY id DESC LIMIT 50").all()) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      week: str(r.week),
      key: str(r.key),
      text: str(r.text),
      basis: str(r.basis),
      sensitive: Number(r.sensitive) === 1,
      status: str(r.status) as InsightRow["status"],
      factId: r.fact_id == null ? null : Number(r.fact_id),
    }));
  }

  /** 「맞아요」: 기억에 넣는다(고친 글이 있으면 그 글). 기억 화면에서 고치기·잊기 */
  acceptInsight(id: number, text?: string): InsightRow {
    const r = this.insights().find((x) => x.id === id) ?? this.insights("passed").find((x) => x.id === id);
    if (!r) throw new DailyError("not_found", tr("coreNotify.dailyNoCandidate"));
    if (r.status === "accepted") return r;
    const facts = this.d.facts();
    if (!facts) throw new DailyError("unavailable", tr("coreNotify.memoryUnavailable"));
    const body = squash(text ?? r.text);
    if (!body || body.length > 300) throw new DailyError("invalid", tr("coreNotify.dailyBadText"));
    const f = facts.remember({ kind: "preference", subject: "나(매일 질문)", text: body, sourceType: "daily_question", sourceId: `daily:${r.week}:${r.key}` }, "me"); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
    this.db.prepare("UPDATE daily_insights SET status = 'accepted', text = ?, fact_id = ?, decided_at = ? WHERE id = ?").run(body, f.id, new Date(this.d.now()).toISOString(), id);
    return this.insights().find((x) => x.id === id)!;
  }

  /** 「넘김」: 이번엔 정하지 않는다(8주 쉼) */
  passInsight(id: number): InsightRow {
    const r = this.insights().find((x) => x.id === id);
    if (!r) throw new DailyError("not_found", tr("coreNotify.dailyNoCandidate"));
    if (r.status !== "proposed") return r;
    this.db.prepare("UPDATE daily_insights SET status = 'passed', decided_at = ? WHERE id = ?").run(new Date(this.d.now()).toISOString(), id);
    return this.insights().find((x) => x.id === id)!;
  }

  rejectInsight(id: number): InsightRow {
    const r = this.insights().find((x) => x.id === id);
    if (!r) throw new DailyError("not_found", tr("coreNotify.dailyNoCandidate"));
    if (r.status === "accepted") throw new DailyError("conflict", tr("coreNotify.dailyInMemory"));
    this.db.prepare("UPDATE daily_insights SET status = 'rejected', decided_at = ? WHERE id = ?").run(new Date(this.d.now()).toISOString(), id);
    return this.insights().find((x) => x.id === id)!;
  }
}

export interface PublicAsk {
  id: number;
  kind: AskKind;
  qid: string;
  text: string;
  form: AskForm;
  choices: string[];
  source: string | null;
  status: AskStatus;
  answer: string | null;
  reflection: string | null;
  parentId: number | null;
  closed: string | null;
  /** 질문 밑 도움말(「한 줄이면 충분해요」) */
  hint: string | null;
  /** 답을 고쳤나 */
  edited: boolean;
}

export interface DailyView {
  day: string;
  eveningDay: string;
  settings: { morning: string; evening: string; mode: DailyMode };
  mode: DailyMode;
  morning: PublicAsk[];
  evening: PublicAsk[];
  eveningAt: string;
  why: string | null;
  crisis: string[] | null;
  /** 위기 안내가 걸린 날(「그런 뜻이 아니었어요」가 되돌릴 날) */
  crisisDay: string | null;
  draft: ReturnType<typeof draftSummary> | null;
  insights: InsightRow[];
}

/** 푸시 맨 앞 글. 잠금 화면: 돈·사람·할 일 질문이 끼면 글을 싣지 않고 수만(Fable 판정 O-29) */
export function pushLead(slot: Slot, qs: { qid: string; text: string }[]): string {
  const name = slot === "morning" ? tr("coreNotify.dailyMorning") : tr("coreNotify.dailyEvening");
  if (qs.some((x) => byId(x.qid)?.private)) return tr("coreNotify.dailyLeadCount", { name, count: qs.length });
  return qs.length > 1 ? tr("coreNotify.dailyLeadMore", { text: qs[0]!.text, count: qs.length }) : qs[0]!.text;
}

export const publicAsk = (a: Ask): PublicAsk => ({
  id: a.id,
  kind: a.kind,
  qid: a.qid,
  text: a.text,
  form: a.form,
  choices: a.choices,
  source: a.source,
  status: a.status,
  answer: a.answer,
  reflection: a.reflection,
  parentId: a.parentId,
  closed: a.meta.closed ?? null,
  hint: a.meta.hint ?? null,
  edited: !!a.meta.editedAt,
});

export const draftSummary = (d: DraftRow) => ({
  day: d.day,
  status: d.status,
  chars: d.sentences.reduce((n, s) => n + s.text.length, 0),
  sentences: d.sentences.length,
  quotes: d.sentences.filter((s) => s.quote).length,
  preview: d.sentences[0]?.text.slice(0, 60) ?? "",
});

/** 화면용 초안(문장마다 출처 이름) */
export const draftPublic = (d: DraftRow) => ({
  ...d,
  sentences: d.sentences.map((s) => ({ ...s, label: SRC_LABEL[s.src] })),
  sources: d.sources.map((s) => ({ id: s.id, kind: s.kind, label: s.label, text: s.text, q: s.q ?? null })),
  maxChars: DIARY_MAX_CHARS,
  maxQuotes: QUOTE_MAX,
});

/** if-then 반영의 if 자리(아침 M-1·저녁 E-22) */
/** 글 질문이라도 보기가 둘 이상이면 고르기 꼴 */
const formOf = (form: BankItem["answerForm"], choices: string[]): AskForm => (form === "scale" ? "scale" : choices.length >= 2 ? "choice" : form === "choice" ? "choice" : "short");

function ifPartOf(item: BankItem, vals: Record<string, string>): string | null {
  if (item.id === "m01_cal_shift" && vals.event) return `「${vals.event}」 때문에 운동이 밀리면`; // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  return null;
}

/** 고르기 모델에 넘길 그날 사실 몇 줄 */
function factLines(f: DayFacts): string[] {
  const out: string[] = [];
  if (f.goals.length) out.push(`올해 목표: ${f.goals.map((g) => g.short).join(" / ")}`); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  if (f.calendarToday.length) out.push(`오늘 달력: ${f.calendarToday.slice(0, 4).map((e) => `${e.time ?? ""} ${e.title}`.trim()).join(", ")}`); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  if (f.workoutsToday.length) out.push(`오늘 운동: ${f.workoutsToday.map((w) => w.name).join(", ")}`); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  if (f.mealsToday.length) out.push(`오늘 식사 기록 ${f.mealsToday.length}건`); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  if (f.overUsual) out.push(`오늘 ${f.overUsual.category} 지출이 평소보다 많음`); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  out.push(`지난 7일 목표 쪽 기록 ${f.goalActivity7d}건`); // i18n-ignore — 매일 질문 한국어 흐름(은행·보기·반영·모델 재료·꼬리표)
  return out;
}

