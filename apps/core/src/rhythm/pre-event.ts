// 일정 전 준비(U32, docs/migration.md §3.8 「회의 10분 전에 지난 회의록·관련 프로젝트 상황 한 줄」, O-18).
//  - 리듬 스케줄러 한 차례마다(addTask) 곧 시작할 캘린더 일정을 보고, 시작 10분 전(LEAD_MS)에 나갈 pre_event 알림을 예약한다
//    (엔진 NotifyInput.at — 그때까지 held, 스케줄러 flush 가 보냄). ref event:<일정 id>:<시작 ISO> 로 한 번만.
//    시작 시각이 바뀌면 새 ref 라 다시 예약된다(옛 예약은 그대로 — 가설: 드묾).
//  - 캘린더는 FETCH_EVERY_MS(5분)마다 한 번만 읽는다(30초 tick 마다 Google 을 부르지 않게). 종일 일정·취소된 일정은 뺀다.
//  - 지난 회의록: 지난 PAST_DAYS(90일) 일정 중 같은 제목(공백·대소문자 무시)이거나 참석자(나 빼고)가 겹치는 것 → 그 시간과 겹치는
//    대화 정리(listen_talk_summaries)의 첫 줄. 없으면 정리 글에 제목이 든 가장 최근 것. 그래도 없으면 줄 없음.
//  - 프로젝트 상황: 찾은 회의록 정리 줄의 프로젝트, 없으면 제목 낱말이 겹치는 (보관 안 한) 프로젝트 → 요약 또는 OTTO 한 줄(kv 캐시),
//    없으면 「최근 활동 M/D」. 모델은 부르지 않는다.
import { localHm, wallClock } from "@otto/shared/tz";
import type { Repo } from "../db/repo.ts";
import { t } from "../i18n.ts";
import type { NotifyInput, NotifyResult } from "../notify/engine.ts";
import { onelineKey } from "../projects/oneline.ts";
import { suggestByWords } from "../todos/suggest.ts";

export const LEAD_MS = 10 * 60_000;
/** 시작까지 이만큼(10분 + 20분) 안에 든 일정을 예약한다 */
export const LOOKAHEAD_MS = 30 * 60_000;
export const FETCH_EVERY_MS = 5 * 60_000;
export const PAST_DAYS = 90;
/** 지난 일정과 대화 정리를 겹쳐 볼 때 앞뒤 여유 */
const SLACK_MS = 15 * 60_000;

export interface CalEvent {
  id: string;
  title: string;
  /** 시작·끝(ms). 종일 일정은 넣지 않는다 */
  start: number;
  end: number | null;
  /** 나를 뺀 참석자 메일 */
  attendees: string[];
}

export interface PreEventDeps {
  repo: Repo;
  now: () => number;
  notify: (n: NotifyInput) => Promise<NotifyResult>;
  hasRef: (ref: string) => boolean;
  /** 그 사이 일정(시작 순). 없으면(Google 연결 없음) 일정 전 준비를 하지 않는다 */
  events?: ((fromIso: string, toIso: string, max: number) => Promise<CalEvent[]>) | null;
  log?: (m: string) => void;
}

export interface Prep {
  /** 지난 회의록 한 줄(없으면 null) */
  notes: { line: string; at: string; groupId: number } | null;
  project: { id: string; name: string; line: string } | null;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const hhmm = (ms: number) => localHm(ms);
const md = (iso: string) => {
  const d = wallClock(Date.parse(iso));
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 정리 글 첫 줄(머리 기호 뺌) — 프로젝트 방 회의록 띠(heard/meeting.ts projectNotes)와 같은 규칙 */
export const firstLine = (summary: string | null) => (summary ?? "").split("\n").map((x) => x.replace(/^[#>*\-\s]+/, "").trim()).find(Boolean) ?? null;

export class PreEventWatcher {
  private readonly d: PreEventDeps;
  private events: PreEventDeps["events"];
  private cache: { at: number; items: CalEvent[] } | null = null;

  constructor(d: PreEventDeps) {
    this.d = d;
    this.events = d.events ?? null;
  }

  /** 일정 출처 바꾸기(시험의 가짜 캘린더) — 받아 둔 목록은 버린다 */
  setEvents(f: PreEventDeps["events"]): void {
    this.events = f ?? null;
    this.cache = null;
  }

  private get db() {
    return this.d.repo.db;
  }

  private async upcoming(now: number): Promise<CalEvent[]> {
    if (!this.events) return [];
    if (this.cache && now - this.cache.at < FETCH_EVERY_MS && now >= this.cache.at) return this.cache.items;
    let items: CalEvent[];
    try {
      items = await this.events(new Date(now).toISOString(), new Date(now + LOOKAHEAD_MS + FETCH_EVERY_MS).toISOString(), 20);
    } catch (e) {
      // 못 읽어도 받아 둔 것으로 적는다 — Google 이 끊긴 동안 30초마다 부르고 로그를 쌓지 않게(다음 FETCH_EVERY_MS 에 다시)
      this.d.log?.(`일정 전 준비: 일정을 못 읽었어요 — ${e instanceof Error ? e.message : String(e)}`);
      items = [];
    }
    this.cache = { at: now, items };
    return items;
  }

  /** 한 차례: 시작까지 LOOKAHEAD_MS 안에 든 일정마다 10분 전 알림 하나를 예약한다. 새로 예약한 수 */
  async tick(): Promise<number> {
    const now = this.d.now();
    let n = 0;
    for (const e of await this.upcoming(now)) {
      if (e.start <= now || e.start - now > LOOKAHEAD_MS) continue;
      const ref = `event:${e.id}:${new Date(e.start).toISOString()}`;
      if (this.d.hasRef(ref)) continue;
      const prep = await this.prepare(e).catch((err: unknown) => {
        this.d.log?.(`일정 전 준비 재료 실패: ${err instanceof Error ? err.message : String(err)}`);
        return { notes: null, project: null } as Prep;
      });
      const r = await this.d.notify({ kind: "pre_event", title: `${hhmm(e.start)} ${e.title}`, body: bodyOf(e, prep), ref, tag: `event-${e.id}`, url: "/#/today", at: e.start - LEAD_MS });
      if (r.status !== "duplicate") n++;
    }
    return n;
  }

  /** 지난 회의록 한 줄 + 프로젝트 상황 한 줄 */
  async prepare(e: CalEvent): Promise<Prep> {
    const now = this.d.now();
    const notes = (await this.pastNotes(e, now)) ?? this.notesByText(e.title, now);
    return { notes: notes ? { line: notes.line, at: notes.at, groupId: notes.groupId } : null, project: this.project(e.title, notes?.projectId ?? null) };
  }

  private async pastNotes(e: CalEvent, now: number): Promise<{ line: string; at: string; groupId: number; projectId: string | null } | null> {
    if (!this.events) return null;
    const past = await this.events(new Date(now - PAST_DAYS * 86_400_000).toISOString(), new Date(now).toISOString(), 250);
    const t = norm(e.title);
    const who = new Set(e.attendees.map((a) => a.toLowerCase()));
    const same = past
      .filter((p) => p.id !== e.id && p.start < now && (norm(p.title) === t || p.attendees.some((a) => who.has(a.toLowerCase()))))
      .sort((a, b) => b.start - a.start);
    const q = this.db.prepare(
      `SELECT first_conversation_id AS g, started_at, summary, project_id FROM listen_talk_summaries
       WHERE summary IS NOT NULL AND started_at < ? AND ended_at > ? ORDER BY started_at DESC LIMIT 1`,
    );
    for (const p of same.slice(0, 10)) {
      const end = p.end ?? p.start + 60 * 60_000;
      const r = q.get(new Date(end + SLACK_MS).toISOString(), new Date(p.start - SLACK_MS).toISOString()) as { g: number; started_at: string; summary: string; project_id: string | null } | undefined;
      const line = r ? firstLine(r.summary) : null;
      if (r && line) return { line: cut(line, 100), at: r.started_at, groupId: r.g, projectId: r.project_id };
    }
    return null;
  }

  /** 정리 글에 제목이 든 가장 최근 대화(두 글자 넘는 제목만) */
  private notesByText(title: string, now: number): { line: string; at: string; groupId: number; projectId: string | null } | null {
    const t = title.trim();
    if (t.length < 2) return null;
    const r = this.db
      .prepare(
        `SELECT first_conversation_id AS g, started_at, summary, project_id FROM listen_talk_summaries
         WHERE summary IS NOT NULL AND started_at >= ? AND started_at < ? AND instr(lower(summary), lower(?)) > 0 ORDER BY started_at DESC LIMIT 1`,
      )
      .get(new Date(now - PAST_DAYS * 86_400_000).toISOString(), new Date(now).toISOString(), t) as { g: number; started_at: string; summary: string; project_id: string | null } | undefined;
    const line = r ? firstLine(r.summary) : null;
    return r && line ? { line: cut(line, 100), at: r.started_at, groupId: r.g, projectId: r.project_id } : null;
  }

  private project(title: string, fromNotes: string | null): Prep["project"] {
    type P = { id: string; name: string; summary: string | null; last_active_at: string | null; created_at: string };
    let p: P | undefined;
    if (fromNotes) p = this.db.prepare("SELECT id, name, summary, last_active_at, created_at FROM projects WHERE id = ? AND archived_at IS NULL").get(fromNotes) as P | undefined;
    if (!p) {
      const all = this.db.prepare("SELECT id, name, summary, last_active_at, created_at FROM projects WHERE archived_at IS NULL").all() as unknown as P[];
      const hit = suggestByWords(title, all.map((x) => ({ kind: "project" as const, id: x.id, text: x.name })))[0];
      p = hit ? all.find((x) => x.id === hit.id) : undefined;
    }
    if (!p) return null;
    let line = firstLine(p.summary);
    if (!line) {
      try {
        line = (JSON.parse(this.d.repo.getKv(onelineKey(p.id)) ?? "null") as { line?: string } | null)?.line ?? null;
      } catch {
        line = null;
      }
    }
    if (!line) line = t("coreNotify.preRecent", { date: md(p.last_active_at ?? p.created_at) });
    return { id: p.id, name: p.name, line: cut(line, 100) };
  }
}

/** 알림 본문: 시작 시각 + 지난 회의록 한 줄 + 프로젝트 상황 한 줄 */
export function bodyOf(e: CalEvent, p: Prep): string {
  const out = [t("coreNotify.preStarts", { time: hhmm(e.start) })];
  if (p.notes) out.push(t("coreNotify.preNotes", { date: md(p.notes.at), line: p.notes.line }));
  if (p.project) out.push(`${p.project.name}: ${p.project.line}`);
  return out.join("\n");
}
