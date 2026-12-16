// 한 줄 → 기록 갈라 넣기(U28, O-15 「적는 길은 말·글 한 줄을 OTTO 가 갈라 넣는 것이 중심」, docs/migration.md §3.5).
// 1) 받자마자 record_lines 에 pending 으로 남긴다.  2) 규칙 파서(line-parse.ts) → 못 읽으면 light 모델(line-model.ts, 없으면 실패).
//    넣는 곳 말(「일기에」「가계부에」 — H4-2)이 있으면 규칙도 모델도 그 앱에만 넣는다(모델에는 그 앱 하나만 주고 다른 앱 답은 버림). parsed_json.place 에 남김.
// 3) 계획대로 기록을 만든다 — 만든 기록마다 source_line_id = 그 줄. 가계부와 식사가 같이 나오면 식사 ledgerId 로 잇는다.
// 4) record_lines.status = applied(하나라도 만듦) / failed(못 읽음·하나도 못 만듦), parsed_json 에 계획·만든 것·버린 것.
// 운동 항목은 같은 날 워치·건강 앱 줄이 먼저 있으면(workout.mergeIntoImported — H1-1) 새 줄 대신 그 줄에 맞추고 빈 칸만 채운다.
//   맞춘 것은 parsed_json.matched 에 남기고(그 줄에 source_line_id 를 붙이지 않음), 알림은 「…은 이미 있는 운동 기록에 맞췄어요」.
// 가계부 지출 항목은 같은 날·같은 금액 iPhone 알림 줄(ext_id notify: — O-57 N7)이 먼저 있으면 새 줄 대신 그 줄의 빈 칸만 채운다(맞춘 것은 matched, app ledger).
// 되돌리기(undo): 그 줄로 만든 기록을 모두 지운다(레지스트리 앱 = RecordStore.deleteByLine, 직접 만드는 앱 = CustomStore.deleteByLine — NOTES 함정) → status=undone.
// 감사 로그: 줄(records.line.added·records.line.status)·기록(records.created·deleted)은 저장소가 남기고, 여기서는 records.line.applied·undone 을 더한다(값 없이 수만).
// 결과 알림: 응답의 notice(「가계부(지출 12,000원 식비) · 식사(점심 김치찌개)에 넣었어요」)와 이벤트 records.line {id, status, notice}.
// 여러 기록 만들기는 트랜잭션으로 묶지 않는다(운동 세트 쓰기가 제 트랜잭션을 연다) — 중간에 뜻밖의 오류가 나면 그 줄로 만든 것을 지워 되돌린다.
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import type { CustomStore } from "./custom.ts";
import { modelAppSpecs, sanitizeModelAnswer, type LineModel } from "./line-model.ts";
import { parseLineByRules, placeOf, type LinePlan, type PlanItem } from "./line-parse.ts";
import { findNotifyLedgerTwin } from "./notify-ledger.ts";
import type { RecordRegistry } from "./registry.ts";
import { RecordError, type LineVia, type RecordLine, type RecordRow, type RecordStore } from "./store.ts";
import { fmtPace, kstDate, WORKOUT_APP_NAME, WORKOUT_KINDS, type WorkoutMatch, type WorkoutStore } from "./workout.ts";

export interface MadeRecord {
  app: string;
  id: number;
  /** 사람이 읽는 한 마디(「지출 12,000원 식비」) */
  text: string;
  /** 새로 만들지 않고 이미 있던(워치·건강 앱) 운동 기록에 맞췄으면 true */
  matched?: true;
}

export interface LineResult {
  line: RecordLine;
  /** 만든 기록(만든 순서) */
  made: MadeRecord[];
  /** 결과 알림 글 */
  notice: string;
}

export interface UndoResult {
  line: RecordLine;
  deleted: number;
  notice: string;
}

export interface SubmitOptions {
  via?: LineVia;
  actor?: string;
  /** 후보함 넣기에서 왔으면 그 후보 번호(parsed_json 에 남김) */
  candidateId?: number;
}

export interface LineServiceDeps {
  repo: Repo;
  records: RecordStore;
  registry: RecordRegistry;
  workout?: WorkoutStore | undefined;
  custom?: CustomStore | undefined;
  /** light 모델(없으면 규칙이 못 읽은 줄은 실패) */
  model?: LineModel | null | undefined;
  bus?: EventBus | undefined;
  now?: () => number;
  log?: (m: string) => void;
}

export class LineError extends Error {
  readonly code: "not_found" | "conflict";
  constructor(code: LineError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

const won = (n: unknown) => (typeof n === "number" ? t("coreWork.recordsLineWon", { n: n.toLocaleString("en-US") }) : "");

/** 만든 기록 한 마디 */
export function describeRecord(app: string, label: string, row: Record<string, unknown>, registry: RecordRegistry): string {
  const optLabel = (key: string) => {
    const f = registry.get(app)?.fields.find((x) => x.key === key);
    const v = row[key];
    return (f?.options?.find((o) => o.value === v)?.label ?? (typeof v === "string" ? v : "")) || "";
  };
  let bits: string[];
  if (app === "ledger") bits = [optLabel("kind"), won(row.amount), String(row.category ?? ""), String(row.memo ?? "")];
  else if (app === "meal") bits = [optLabel("slot"), String(row.food ?? "")];
  else if (app === WORKOUT_APP_NAME) {
    const kind = WORKOUT_KINDS.find((k) => k.value === row.kind)?.label ?? "";
    const km = typeof row.distanceM === "number" ? `${Math.round(row.distanceM) / 1000}km` : "";
    const dur = typeof row.durationS === "number" ? durText(row.durationS) : "";
    const sets = Array.isArray(row.sets) && row.sets.length ? t("coreWork.recordsLineSets", { count: row.sets.length }) : "";
    const pace = row.kind === "run" && typeof row.paceSecPerKm === "number" ? fmtPace(row.paceSecPerKm) : "";
    const body = [typeof row.weightKg === "number" ? `${row.weightKg}kg` : "", typeof row.fatPct === "number" ? t("coreWork.recordsLineFatPct", { pct: row.fatPct }) : ""];
    bits = [kind, String(row.title ?? ""), km, dur, pace, sets, ...body];
  } else {
    const def = registry.get(app);
    const title = def?.titleField ? String(row[def.titleField] ?? "") : "";
    // 제목 없이 본문만 넣은 일기·메모(H4-2)는 본문 앞을 짧게
    const body = typeof row.bodyMd === "string" ? row.bodyMd.replace(/\s+/g, " ").trim() : "";
    bits = [title || (body.length > 20 ? `${body.slice(0, 20)}…` : body)];
  }
  const joined = bits.filter(Boolean).join(" ");
  return joined ? `${label}(${joined})` : label;
}

/** 알림으로 들어온 가계부 줄에 맞춘 것(O-57 N7 — 되돌릴 때 채운 칸만 비운다) */
export interface LedgerMatch {
  app: "ledger";
  id: number;
  filled: string[];
  sets: false;
}
export type LineMatch = WorkoutMatch | LedgerMatch;

/** parsed_json.matched → 맞춘 운동·가계부 목록(꼴이 틀린 것은 버림) */
function matchesOf(parsed: unknown): LineMatch[] {
  const list = parsed && typeof parsed === "object" ? (parsed as { matched?: unknown }).matched : undefined;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (m): m is LineMatch =>
      !!m && typeof m === "object" && (m.app === WORKOUT_APP_NAME || m.app === "ledger") && Number.isInteger(m.id) && Array.isArray(m.filled) && m.filled.every((k: unknown) => typeof k === "string") && typeof m.sets === "boolean",
  );
}

function durText(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.round(s % 60);
  return [h ? t("coreWork.recordsLineHours", { n: h }) : "", m ? t("coreWork.recordsLineMinutes", { n: m }) : "", sec ? t("coreWork.recordsLineSeconds", { n: sec }) : ""].filter(Boolean).join(" ") || t("coreWork.recordsLineMinutes", { n: 0 });
}

export class LineService {
  private readonly d: LineServiceDeps;
  private readonly now: () => number;

  constructor(d: LineServiceDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
  }

  /** 모델을 나중에 단다(모듈이 설정을 본 뒤) */
  setModel(m: LineModel | null): void {
    this.d.model = m;
  }

  today(): string {
    return kstDate(new Date(this.now()));
  }

  /** 한 줄 → 계획(규칙 → 모델). 만들지는 않는다 */
  async plan(text: string): Promise<{ plan: LinePlan | null; dropped: string[]; modelError?: string }> {
    const today = this.today();
    const byRule = parseLineByRules(text, today);
    if (byRule) return { plan: byRule, dropped: [] };
    if (!this.d.model) return { plan: null, dropped: [] };
    // 넣는 곳을 말했으면(「일기에」 — H4-2) 모델에도 그 앱 하나만 주고, 답의 다른 앱 항목은 버린다
    const place = placeOf(text)?.app;
    const specs = modelAppSpecs(this.d.registry);
    const only = place && specs.some((a) => a.app === place) ? place : undefined;
    const apps = only ? specs.filter((a) => a.app === only) : specs;
    try {
      const ans = await this.d.model.parse({ text, today, apps, ...(only ? { place: only } : {}) });
      return sanitizeModelAnswer(ans, this.d.registry, only);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      this.d.log?.(`한 줄 갈라 넣기 모델 실패: ${msg}`);
      return { plan: null, dropped: [], modelError: msg.slice(0, 200) };
    }
  }

  /** 한 줄 받기 → 갈라 넣기. 못 읽으면 status=failed 인 줄과 빈 made */
  async submit(text: string, o: SubmitOptions = {}): Promise<LineResult> {
    const actor = o.actor ?? "me";
    const via = o.via ?? "text";
    const line = this.d.records.addLine({ text, via, receivedAt: new Date(this.now()).toISOString(), ...(o.candidateId ? { parsed: { candidateId: o.candidateId } } : {}) }, actor);
    const { plan, dropped, modelError } = await this.plan(line.text);
    const place = placeOf(line.text)?.app;
    const base = { ...(o.candidateId ? { candidateId: o.candidateId } : {}), ...(place ? { place } : {}),...(dropped.length ? { droppedApps: dropped } : {}), ...(modelError ? { modelError } : {}) };
    if (!plan) {
      const failed = this.d.records.setLineStatus(line.id, "failed", { ...base, source: this.d.model ? "model" : "rule", items: [] }, actor)!;
      return this.finish(failed, [], actor);
    }
    const made: MadeRecord[] = [];
    const matched: LineMatch[] = [];
    const skipped: { app: string; problem: string }[] = [];
    let ledgerId: number | null = null;
    try {
      // 가계부를 먼저 만들어 식사가 이을 수 있게
      const ordered = [...plan.items].sort((a, b) => Number(b.app === "ledger") - Number(a.app === "ledger"));
      for (const it of ordered) {
        try {
          const { row, match } = this.create(it, line.id, actor, ledgerId);
          if (it.app === "ledger" && ledgerId === null) ledgerId = row.id;
          if (match) matched.push(match);
          made.push({ app: it.app, id: row.id, text: describeRecord(it.app, this.d.registry.get(it.app)?.label ?? it.app, row, this.d.registry), ...(match ? { matched: true as const } : {}) });
        } catch (e) {
          if (!(e instanceof RecordError)) throw e;
          skipped.push({ app: it.app, problem: e.message.slice(0, 200) });
        }
      }
    } catch (e) {
      this.removeAll(line.id, actor);
      for (const m of matched) this.unmerge(m, actor);
      this.d.records.setLineStatus(line.id, "failed", { ...base, source: plan.source, items: plan.items, error: e instanceof Error ? e.message.slice(0, 200) : String(e) }, actor);
      throw e;
    }
    const parsed = { ...base, source: plan.source, items: plan.items, made: made.filter((m) => !m.matched).map(({ app, id }) => ({ app, id })), ...(matched.length ? { matched } : {}), ...(skipped.length ? { skipped } : {}) };
    const after = this.d.records.setLineStatus(line.id, made.length ? "applied" : "failed", parsed, actor)!;
    return this.finish(after, made, actor);
  }

  private create(it: PlanItem, lineId: number, actor: string, ledgerId: number | null): { row: RecordRow; match?: LineMatch } {
    const def = this.d.records.app(it.app);
    const fields: Record<string, unknown> = { ...it.fields };
    // 날짜 칸이 비었으면 오늘(모델이 날짜를 안 줄 때)
    if (def.dateField && fields[def.dateField] === undefined && def.fields.find((f) => f.key === def.dateField)?.required) fields[def.dateField] = this.today();
    if (it.app === "meal" && ledgerId !== null && fields.ledgerId === undefined) fields.ledgerId = ledgerId;
    if (it.app === WORKOUT_APP_NAME && this.d.workout) {
      const sets = it.sets?.length ? { sets: it.sets } : {};
      const twin = this.d.workout.mergeIntoImported(fields, { actor, ...sets });
      if (twin) return { row: twin.row as unknown as RecordRow, match: twin.match };
      return { row: this.d.workout.create(fields, { actor, sourceLineId: lineId, ...sets }) as unknown as RecordRow };
    }
    if (it.app === "ledger") {
      const twin = this.notifyTwin(fields);
      if (twin !== null) {
        const got = this.d.records.fillEmpty("ledger", twin, fields, { actor })!;
        return { row: got.record, match: { app: "ledger", id: twin, filled: got.filled, sets: false } };
      }
    }
    return { row: this.d.records.create(it.app, fields, { actor, sourceLineId: lineId }) };
  }

  /** 가계부 지출 항목과 같은 알림 줄(O-57 N7). 값이 틀리면 null(create 가 제 오류로 알린다) */
  private notifyTwin(fields: Record<string, unknown>): number | null {
    let v: Record<string, unknown>;
    try {
      v = this.d.records.normalize("ledger", fields);
    } catch (e) {
      if (e instanceof RecordError) return null;
      throw e;
    }
    const kind = v.kind ?? "expense";
    if (kind !== "expense" || typeof v.amount !== "number" || typeof v.date !== "string" || (v.currency !== undefined && v.currency !== null && v.currency !== "KRW")) return null;
    return findNotifyLedgerTwin(this.d.repo.db, { date: v.date, amount: v.amount, ...(typeof v.memo === "string" ? { memo: v.memo } : {}) });
  }

  /** 맞춘 것 되돌리기: 운동은 WorkoutStore.unmerge, 가계부는 채운 칸만 비운다 */
  private unmerge(m: LineMatch, actor: string): void {
    if (m.app === WORKOUT_APP_NAME) {
      this.d.workout?.unmerge(m, actor);
      return;
    }
    if (m.filled.length && this.d.records.get("ledger", m.id)) this.d.records.update("ledger", m.id, Object.fromEntries(m.filled.map((k) => [k, null])), { actor });
  }

  private removeAll(lineId: number, actor: string): number {
    return this.d.records.deleteByLine(lineId, actor) + (this.d.custom?.deleteByLine(lineId, actor) ?? 0);
  }

  private finish(line: RecordLine, made: MadeRecord[], actor: string): LineResult {
    const added = made.filter((m) => !m.matched);
    const merged = made.filter((m) => m.matched);
    const parts = [
      ...(added.length ? [t("coreWork.recordsLineAdded", { what: added.map((m) => m.text).join(" · ") })] : []),
      ...(merged.some((m) => m.app !== "ledger") ? [t("coreWork.recordsLineMerged", { what: merged.filter((m) => m.app !== "ledger").map((m) => m.text).join(" · ") })] : []),
      ...(merged.some((m) => m.app === "ledger") ? [t("coreWork.recordsLineMergedLedger", { what: merged.filter((m) => m.app === "ledger").map((m) => m.text).join(" · ") })] : []),
    ];
    const notice = parts.length ? parts.join(" · ") : t("coreWork.recordsLineNotUnderstood");
    if (made.length) this.d.repo.audit(actor, "records.line.applied", `line:${line.id}`, { id: line.id, apps: made.map((m) => m.app), count: made.length, ...(merged.length ? { matched: merged.length } : {}) });
    this.d.bus?.publish("records.line", { id: line.id, status: line.status, notice, made: made.map(({ app, id }) => ({ app, id })) });
    return { line, made, notice };
  }

  /** 되돌리기: 그 줄로 만든 기록을 모두 지우고 status=undone. applied 인 줄만 */
  undo(lineId: number, actor = "me"): UndoResult {
    const line = this.d.records.getLine(lineId);
    if (!line) throw new LineError("not_found", t("coreWork.recordsErrNoLine", { n: lineId }));
    if (line.status !== "applied") throw new LineError("conflict", line.status === "undone" ? t("coreWork.recordsLineAlreadyUndone") : t("coreWork.recordsLineNothingApplied"));
    const deleted = this.removeAll(lineId, actor);
    // 워치 줄에 맞춘 것은 지우지 않고 이 한 줄로 채운 칸·세트만 비운다
    const matched = matchesOf(line.parsed);
    for (const m of matched) this.unmerge(m, actor);
    const after = this.d.records.setLineStatus(lineId, "undone", undefined, actor)!;
    this.d.repo.audit(actor, "records.line.undone", `line:${lineId}`, { id: lineId, deleted });
    const notice = t("coreWork.recordsLineUndone", { count: deleted }) + (matched.length ? t("coreWork.recordsLineUndoneKept", { count: matched.length }) : "");
    this.d.bus?.publish("records.line", { id: lineId, status: "undone", notice, made: [] });
    return { line: after, deleted, notice };
  }
}
