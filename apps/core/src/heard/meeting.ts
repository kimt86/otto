// 들은 것 개편(U27, frame 들은 것 회의 1): 기본은 「일상」(자막 저장·명령 감지·하루 대화 기록), 회의록은 권함으로.
// - 알아채기(check): 같은 기기 대화 묶음(10분 틈 — heard/day-view groupTalks)이 이어지는 중이고, 시작부터 MEETING_MIN_MS(10분) 넘게
//   말이 오가며 화자가 MEETING_MIN_SPEAKERS(2명) 이상이면 회의 같은 대화 → listen_meetings 에 한 줄 + 버스 meeting.suggest(묶음마다 한 번).
//   회의록 쓰기가 이미 켜져 있으면 권하지 않고 받아들인 것으로 적는다(끝날 때 끄지 않음 — turned_on 0).
// - 켜기(accept): 「회의록 쓸까요?」를 한 번 누르면 회의록 쓰기(kv g2.liveNotes)를 켠다. 끄기는 dismiss(다시 권하지 않음).
//   묶음이 이어지는 중(live)일 때만 켤 수 있다 — 끝난 묶음에서 켜면 다시 끌 대화가 없어 「기본은 일상」이 깨진다.
// - 끝(end): 받아들인 회의 묶음의 대화가 닫히면(g2.conversation_closed) 끝으로 보고, 우리가 켠 회의록 쓰기는 다시 끈다(일상으로).
//   받아들이지 않은 권함도 그 대화가 닫히면 함께 닫는다(ended_at 만 — 프로젝트 권함·meeting.ended 없음).
//   그때 프로젝트를 권한다(프로젝트 이름·저장소 폴더 낱말 겹침 — todos/suggest.ts 와 같은 규칙) → project_suggestions, 버스 meeting.ended.
//   대화 정리가 저장되면(g2.talk_summarized) 정리 글로 권함을 다시 하고, 사용자가 고른 프로젝트를 정리 줄(listen_talk_summaries.project_id)에 옮긴다.
// - 프로젝트 고르기(setProject): 정리 줄·회의 줄에 적고 그 묶음의 기다리는 후보(candidates)도 그 프로젝트로(onProject).
//   프로젝트 없는 대화는 들은 것에만 남는다(아무것도 안 붙임).
// 번역은 여기서 건드리지 않는다(늘 켬 — kv g2.translate 가 "off" 일 때만 꺼짐, U11).
import path from "node:path";
import type { ListenConversation, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { readInsights } from "../talk-insights.ts";
import { suggestByWords, type SuggestTarget } from "../todos/suggest.ts";
import { groupTalks, type TalkGroup } from "./day-view.ts";

/** 회의 조건: 묶음이 이만큼 넘게 이어짐(docs/open-items.md 계획 단계 — 모모 대화 묶음 10분과 맞춤) */
export const MEETING_MIN_MS = 10 * 60_000;
/** 회의 조건: 화자 수 */
export const MEETING_MIN_SPEAKERS = 2;
/** 자막 알림마다 보지 않고 이만큼에 한 번 */
export const MEETING_CHECK_MS = 15_000;
/** 권하는 프로젝트 수 */
export const PROJECT_SUGGEST_MAX = 3;
const DAY_MS = 86_400_000;
/** 프로젝트 권함에 쓰는 글 상한 */
const TEXT_MAX = 20_000;

export interface ProjectPick {
  id: string;
  name: string;
  why: string[];
  score: number;
}

export interface Meeting {
  groupId: number;
  deviceId: string;
  startedAt: string;
  speakers: number;
  suggestedAt: string;
  acceptedAt: string | null;
  dismissedAt: string | null;
  endedAt: string | null;
  /** 회의록 쓰기를 이 권함으로 켰다(끝날 때 끈다) */
  turnedOn: boolean;
  projectSuggestions: ProjectPick[];
  projectId: string | null;
  projectName: string | null;
}

/** 프로젝트 방 「회의록」 띠 한 줄(U42b) */
export interface ProjectNote {
  /** 대화 묶음 번호(= 묶음 첫 대화 번호, 들은 것 #/heard/talks/<번호>) */
  groupId: number;
  startedAt: string;
  endedAt: string | null;
  /** 정리 글 첫 줄(정리 전이면 null) */
  title: string | null;
  /** 회의로 알아챈 묶음(listen_meetings 줄 있음) */
  meeting: boolean;
  /** 아직 이어지는 회의 */
  live: boolean;
  /** 그 묶음에서 나온 기다리는 후보 수 */
  pending: number;
  /** 내 차례(기다리는 후보가 있음) */
  myTurn: boolean;
}

export class MeetingError extends Error {
  readonly code: "not_found" | "invalid" | "unavailable";
  constructor(code: MeetingError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** 회의록 쓰기 스위치(안경 서비스 G2Service.liveNotesOn·setLiveNotes·liveNotes) */
export interface LiveNotesSwitch {
  /** 켰는가(기능이 없으면 null) */
  on(): boolean | null;
  set(on: boolean, actor: string): void;
  /** 그 기기의 실시간 회의록 글(제목·요약·주제·결정) — 없으면 null */
  text?(deviceId: string): string | null;
}

export interface MeetingDeps {
  repo: Repo;
  bus?: Pick<EventBus, "publish" | "subscribe">;
  now?: () => number;
  /** 회의록 쓰기 스위치(안경 서비스가 없으면 없음 — 그때는 권하기만 하고 켜기는 unavailable) */
  liveNotes?: LiveNotesSwitch | null;
  /** 대화 묶음에 프로젝트를 고르면(후보함이 그 묶음의 기다리는 후보를 옮긴다) */
  onProject?: (groupId: number, projectId: string | null) => void;
  minMs?: number;
  minSpeakers?: number;
  log?: (m: string) => void;
}

interface Row {
  group_id: number;
  device_id: string;
  started_at: string;
  speakers: number;
  suggested_at: string;
  accepted_at: string | null;
  dismissed_at: string | null;
  turned_on: number;
  ended_at: string | null;
  project_suggestions: string | null;
  project_id: string | null;
  project_name: string | null;
}

const SELECT = "SELECT m.*, p.name AS project_name FROM listen_meetings m LEFT JOIN projects p ON p.id = m.project_id";

/**
 * 화자 수: Soniox 화자 번호는 연결(stream)마다 새로 매겨지므로 연결마다 서로 다른 화자를 세고 그중 큰 값.
 * 화자 번호가 없는 문장은 세지 않는다.
 */
export function speakerCount(segs: { speaker: string | null; stream: number | null }[]): number {
  const by = new Map<string, Set<string>>();
  for (const s of segs) {
    if (!s.speaker) continue;
    const k = String(s.stream ?? "");
    let set = by.get(k);
    if (!set) by.set(k, (set = new Set()));
    set.add(s.speaker);
  }
  return Math.max(0, ...[...by.values()].map((s) => s.size));
}

export class MeetingWatcher {
  private readonly repo: Repo;
  private readonly bus: MeetingDeps["bus"];
  private readonly now: () => number;
  private readonly notes: LiveNotesSwitch | null;
  private readonly onProject: (groupId: number, projectId: string | null) => void;
  private readonly minMs: number;
  private readonly minSpeakers: number;
  private readonly log: (m: string) => void;
  private lastCheck = 0;

  constructor(d: MeetingDeps) {
    this.repo = d.repo;
    this.bus = d.bus;
    this.now = d.now ?? Date.now;
    this.notes = d.liveNotes ?? null;
    this.onProject = d.onProject ?? (() => {});
    this.minMs = d.minMs ?? MEETING_MIN_MS;
    this.minSpeakers = d.minSpeakers ?? MEETING_MIN_SPEAKERS;
    this.log = d.log ?? (() => {});
  }

  private get db() {
    return this.repo.db;
  }

  /** 지금 처리 방식: 회의록 쓰기가 켜져 있으면 meeting, 아니면 daily(일상 — 기본) */
  mode(): { mode: "daily" | "meeting"; liveNotes: boolean | null } {
    const on = this.notes?.on() ?? null;
    return { mode: on ? "meeting" : "daily", liveNotes: on };
  }

  private view(r: Row): Meeting {
    let picks: ProjectPick[] = [];
    try {
      picks = r.project_suggestions ? (JSON.parse(r.project_suggestions) as ProjectPick[]) : [];
    } catch {
      picks = [];
    }
    return {
      groupId: r.group_id,
      deviceId: r.device_id,
      startedAt: r.started_at,
      speakers: r.speakers,
      suggestedAt: r.suggested_at,
      acceptedAt: r.accepted_at,
      dismissedAt: r.dismissed_at,
      endedAt: r.ended_at,
      turnedOn: r.turned_on === 1,
      projectSuggestions: picks,
      projectId: r.project_id,
      projectName: r.project_name,
    };
  }

  get(groupId: number): Meeting | null {
    const r = this.db.prepare(`${SELECT} WHERE m.group_id = ?`).get(groupId) as Row | undefined;
    return r ? this.view(r) : null;
  }

  private must(groupId: number): Meeting {
    const m = this.get(groupId);
    if (!m) throw new MeetingError("not_found", `없는 회의: ${groupId}`);
    return m;
  }

  /** 회의 목록(새것 먼저). active 면 안 끝났고 안 거절한 것만 */
  list(o: { active?: boolean; limit?: number } = {}): Meeting[] {
    const where = o.active ? "WHERE m.ended_at IS NULL AND m.dismissed_at IS NULL" : "";
    const limit = Math.min(Math.max(1, o.limit ?? 50), 500);
    return (this.db.prepare(`${SELECT} ${where} ORDER BY m.started_at DESC LIMIT ?`).all(limit) as unknown as Row[]).map((r) => this.view(r));
  }

  /**
   * 프로젝트 방 「회의록」 띠(U42b): 그 프로젝트에 붙은 대화 정리(listen_talk_summaries.project_id)와 회의 줄(listen_meetings.project_id)을
   * 묶음 번호로 합친다. myTurn = 그 묶음에서 나온 기다리는 후보(candidates pending)가 있음. 내 차례 먼저, 그다음 새것 먼저.
   * title 은 정리 글 첫 줄(80자), 정리가 아직이면 null.
   */
  projectNotes(projectId: string, limit = 30): ProjectNote[] {
    const lim = Math.min(Math.max(1, limit), 200);
    const sums = this.db
      .prepare("SELECT first_conversation_id AS g, started_at, ended_at, summary FROM listen_talk_summaries WHERE project_id = ? ORDER BY started_at DESC LIMIT ?")
      .all(projectId, lim) as { g: number; started_at: string; ended_at: string; summary: string | null }[];
    const meets = this.db
      .prepare("SELECT group_id AS g, started_at, ended_at, accepted_at FROM listen_meetings WHERE project_id = ? ORDER BY started_at DESC LIMIT ?")
      .all(projectId, lim) as { g: number; started_at: string; ended_at: string | null; accepted_at: string | null }[];
    const by = new Map<number, ProjectNote>();
    for (const m of meets) by.set(m.g, { groupId: m.g, startedAt: m.started_at, endedAt: m.ended_at, title: null, meeting: true, live: m.ended_at === null, pending: 0, myTurn: false });
    for (const r of sums) {
      const first = (r.summary ?? "").split("\n").map((x) => x.replace(/^[#>*\-\s]+/, "").trim()).find(Boolean) ?? null;
      const title = first ? (first.length > 80 ? `${first.slice(0, 79)}…` : first) : null;
      const had = by.get(r.g);
      by.set(r.g, { groupId: r.g, startedAt: had?.startedAt ?? r.started_at, endedAt: had?.endedAt ?? r.ended_at, title, meeting: !!had, live: had?.live ?? false, pending: 0, myTurn: false });
    }
    const notes = [...by.values()];
    if (notes.length) {
      const refs = notes.map((n) => `talk:${n.groupId}`);
      const rows = this.db
        .prepare(`SELECT talk_ref, COUNT(*) AS n FROM candidates WHERE status = 'pending' AND talk_ref IN (${refs.map(() => "?").join(",")}) GROUP BY talk_ref`)
        .all(...refs) as { talk_ref: string; n: number }[];
      const cnt = new Map(rows.map((r) => [r.talk_ref, Number(r.n)]));
      for (const n of notes) {
        n.pending = cnt.get(`talk:${n.groupId}`) ?? 0;
        n.myTurn = n.pending > 0;
      }
    }
    return notes.sort((a, b) => Number(b.myTurn) - Number(a.myTurn) || (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0)).slice(0, lim);
  }

  private groups(t: number): TalkGroup[] {
    const convs: ListenConversation[] = this.repo.listConversations(new Date(t - DAY_MS).toISOString(), new Date(t + DAY_MS).toISOString(), 5000);
    return groupTalks(convs, t);
  }

  /**
   * 이어지는 중인 묶음 중 회의 조건을 넘은 것을 찾아 한 번씩 권한다 — 새로 권한 회의들.
   * 이미 적힌 묶음(권했든·거절했든·끝났든)은 다시 권하지 않는다.
   */
  check(): Meeting[] {
    const t = this.now();
    this.lastCheck = t;
    const out: Meeting[] = [];
    for (const g of this.groups(t)) {
      if (g.state !== "live") continue;
      if (this.db.prepare("SELECT 1 FROM listen_meetings WHERE group_id = ?").get(g.id)) continue;
      const segs = g.conversationIds.flatMap((id) => this.repo.listSegments(id));
      if (!segs.length) continue;
      const lastAt = segs.reduce((m, s) => Math.max(m, Date.parse(s.endAt) || 0), 0);
      const firstAt = segs.reduce((m, s) => Math.min(m, Date.parse(s.startAt) || Infinity), Infinity);
      if (!(lastAt - firstAt > this.minMs)) continue;
      const speakers = speakerCount(segs);
      if (speakers < this.minSpeakers) continue;
      const at = new Date(t).toISOString();
      const already = this.notes?.on() === true;
      this.db
        .prepare("INSERT INTO listen_meetings (group_id, device_id, started_at, speakers, suggested_at, accepted_at, turned_on) VALUES (?, ?, ?, ?, ?, ?, 0)")
        .run(g.id, g.deviceId, g.startedAt, speakers, at, already ? at : null);
      const m = this.get(g.id)!;
      out.push(m);
      this.log(`회의 같은 대화: 묶음 ${g.id}(${Math.round((lastAt - firstAt) / 60_000)}분·화자 ${speakers})${already ? " — 회의록 쓰기 이미 켬" : " — 회의록 권함"}`);
      if (!already) this.bus?.publish("meeting.suggest", { groupId: g.id, deviceId: g.deviceId, startedAt: g.startedAt, minutes: Math.round((lastAt - firstAt) / 60_000), speakers });
    }
    return out;
  }

  /** 「회의록 쓸까요?」 켬 — 한 번 누르면 회의록 쓰기를 켠다 */
  accept(groupId: number, actor = "me"): Meeting {
    const m = this.must(groupId);
    if (m.endedAt) throw new MeetingError("invalid", "이미 끝난 회의예요");
    const g = this.groups(this.now()).find((x) => x.id === groupId);
    if (!g || g.state !== "live") throw new MeetingError("invalid", "이미 끝난 대화예요");
    if (!this.notes || this.notes.on() === null) throw new MeetingError("unavailable", "회의록 쓰기를 할 수 없어요(모델·안경 서비스 없음)");
    const wasOn = this.notes.on() === true;
    if (!wasOn) this.notes.set(true, actor);
    this.db.prepare("UPDATE listen_meetings SET accepted_at = COALESCE(accepted_at, ?), dismissed_at = NULL, turned_on = ? WHERE group_id = ?").run(new Date(this.now()).toISOString(), wasOn && !m.turnedOn ? 0 : 1, groupId);
    this.repo.audit(actor, "meeting.accept", `talk:${groupId}`, {});
    this.bus?.publish("meeting.accepted", { groupId });
    return this.get(groupId)!;
  }

  /** 권함 거절(다시 권하지 않음). 이미 받아들였거나 끝났거나 거절한 회의는 invalid */
  dismiss(groupId: number, actor = "me"): Meeting {
    const m = this.must(groupId);
    if (m.acceptedAt) throw new MeetingError("invalid", "이미 회의록을 켠 회의예요");
    const n = this.db
      .prepare("UPDATE listen_meetings SET dismissed_at = ? WHERE group_id = ? AND accepted_at IS NULL AND dismissed_at IS NULL AND ended_at IS NULL")
      .run(new Date(this.now()).toISOString(), groupId).changes;
    if (!n) throw new MeetingError("invalid", m.endedAt ? "이미 끝난 대화예요" : "이미 거절한 권함이에요");
    this.repo.audit(actor, "meeting.dismiss", `talk:${groupId}`, {});
    return this.get(groupId)!;
  }

  /** 권할 프로젝트 대상: 보관하지 않은 프로젝트 — 이름 + 저장소 폴더 이름 + 워크스페이스 이름 */
  private projectTargets(): (SuggestTarget & { name: string })[] {
    const ps = this.db.prepare("SELECT id, name FROM projects WHERE archived_at IS NULL").all() as { id: string; name: string }[];
    const repos = this.db.prepare("SELECT project_id, path, workspace FROM project_repos").all() as { project_id: string; path: string; workspace: string | null }[];
    return ps.map((p) => {
      const extra = repos.filter((r) => r.project_id === p.id).flatMap((r) => [path.basename(r.path), r.workspace ?? ""]);
      return { kind: "project" as const, id: p.id, name: p.name, text: [p.name, ...extra].filter(Boolean).join(" ") };
    });
  }

  /** 프로젝트 권하기(낱말 겹침) — 겹친 것이 많은 순 PROJECT_SUGGEST_MAX 개 */
  suggestProjects(text: string): ProjectPick[] {
    const targets = this.projectTargets();
    const byId = new Map(targets.map((t) => [t.id, t.name]));
    return suggestByWords(text.slice(0, TEXT_MAX), targets)
      .slice(0, PROJECT_SUGGEST_MAX)
      .map((s) => ({ id: s.id, name: byId.get(s.id) ?? s.text, why: s.why, score: Math.round(s.score * 100) / 100 }));
  }

  /** 프로젝트 권함에 쓰는 글: 대화 정리(제목·요약·핵심·결정·할 일) → 실시간 회의록 → 받아쓴 말 */
  private talkText(m: Meeting): string {
    const s = this.db.prepare("SELECT summary, insights FROM listen_talk_summaries WHERE first_conversation_id = ?").get(m.groupId) as { summary: string | null; insights: string | null } | undefined;
    const ins = readInsights(s?.insights ?? null);
    if (s && (s.summary || ins)) {
      return [ins?.title, s.summary, ...(ins?.points ?? []).map((x) => x.text), ...(ins?.decisions ?? []).map((x) => x.text), ...(ins?.todos ?? []).map((x) => x.text)].filter(Boolean).join("\n");
    }
    const live = this.notes?.text?.(m.deviceId);
    if (live) return live;
    const g = this.groups(this.now()).find((x) => x.id === m.groupId);
    const ids = g?.conversationIds ?? [m.groupId];
    return ids
      .flatMap((id) => this.repo.listSegments(id))
      .map((x) => x.text)
      .join("\n");
  }

  /** 회의 끝: 우리가 켠 회의록 쓰기를 끄고(일상으로) 프로젝트를 권한다. 이미 끝났으면 그대로 */
  end(groupId: number, actor = "otto"): Meeting {
    const m = this.must(groupId);
    if (m.endedAt) return m;
    const picks = m.acceptedAt ? this.suggestProjects(this.talkText(m)) : [];
    this.db.prepare("UPDATE listen_meetings SET ended_at = ?, project_suggestions = ? WHERE group_id = ?").run(new Date(this.now()).toISOString(), JSON.stringify(picks), groupId);
    if (m.turnedOn && this.notes?.on()) this.notes.set(false, actor);
    const after = this.get(groupId)!;
    if (m.acceptedAt) this.bus?.publish("meeting.ended", { groupId, projects: picks.map((p) => ({ id: p.id, name: p.name })) });
    this.log(`회의 끝: 묶음 ${groupId} — 프로젝트 권함 ${picks.length}개`);
    return after;
  }

  /**
   * 대화가 닫히면: 그 대화가 든 묶음이 받아들인 회의면 끝(돌려줌).
   * 받아들이지 않은 권함이면 조용히 닫는다(ended_at 만 — 프로젝트 권함·meeting.ended 없음, null 을 돌려줌).
   */
  onConversationClosed(conversationId: number): Meeting | null {
    const open = this.list({ active: true });
    if (!open.length) return null;
    const g = this.groups(this.now()).find((x) => x.conversationIds.includes(conversationId));
    const m = g && open.find((x) => x.groupId === g.id);
    if (!m) return null;
    if (m.acceptedAt) return this.end(m.groupId);
    this.db.prepare("UPDATE listen_meetings SET ended_at = ? WHERE group_id = ? AND ended_at IS NULL AND accepted_at IS NULL").run(new Date(this.now()).toISOString(), m.groupId);
    this.log(`회의 권함 닫힘(답 없음): 묶음 ${m.groupId}`);
    return null;
  }

  /** 대화 정리가 저장되면: 고른 프로젝트를 정리 줄로 옮기고, 아직 안 골랐으면 정리 글로 다시 권한다 */
  onTalkSummarized(groupId: number): Meeting | null {
    const m = this.get(groupId);
    if (!m) return null;
    if (m.projectId) {
      this.db.prepare("UPDATE listen_talk_summaries SET project_id = ? WHERE first_conversation_id = ? AND project_id IS NULL").run(m.projectId, groupId);
      return m;
    }
    if (!m.endedAt || !m.acceptedAt) return m;
    const picks = this.suggestProjects(this.talkText(m));
    const before = JSON.stringify(m.projectSuggestions.map((p) => p.id));
    if (JSON.stringify(picks.map((p) => p.id)) === before) return m;
    this.db.prepare("UPDATE listen_meetings SET project_suggestions = ? WHERE group_id = ?").run(JSON.stringify(picks), groupId);
    this.bus?.publish("meeting.ended", { groupId, projects: picks.map((p) => ({ id: p.id, name: p.name })) });
    return this.get(groupId);
  }

  /**
   * 대화 묶음에 프로젝트 고르기(null 은 떼기): 정리 줄(listen_talk_summaries.project_id)과 회의 줄에 적고 그 묶음의 기다리는 후보도 옮긴다.
   * 정리 줄도 회의 줄도 없는 묶음은 not_found.
   */
  setProject(groupId: number, projectId: string | null, actor = "me"): { groupId: number; projectId: string | null; projectName: string | null } {
    let name: string | null = null;
    if (projectId !== null) {
      const p = this.db.prepare("SELECT name FROM projects WHERE id = ?").get(projectId) as { name: string } | undefined;
      if (!p) throw new MeetingError("invalid", `없는 프로젝트: ${projectId}`);
      name = p.name;
    }
    const a = this.db.prepare("UPDATE listen_talk_summaries SET project_id = ? WHERE first_conversation_id = ?").run(projectId, groupId).changes;
    const b = this.db.prepare("UPDATE listen_meetings SET project_id = ? WHERE group_id = ?").run(projectId, groupId).changes;
    if (!a && !b) throw new MeetingError("not_found", `정리도 회의 기록도 없는 대화: ${groupId}`);
    this.onProject(groupId, projectId);
    this.repo.audit(actor, "talk.project", `talk:${groupId}`, { projectId });
    this.bus?.publish("talk.project", { groupId, projectId });
    return { groupId, projectId, projectName: name };
  }

  /** 버스에 붙는다: 자막(g2.caption)마다 MEETING_CHECK_MS 에 한 번 알아채기, 대화 닫힘 → 끝, 정리 저장 → 프로젝트 */
  attachBus(): () => void {
    if (!this.bus) return () => {};
    return this.bus.subscribe((e) => {
      try {
        const d = (e.data ?? {}) as Record<string, unknown>;
        if (e.type === "g2.caption") {
          if (this.now() - this.lastCheck >= MEETING_CHECK_MS) this.check();
        } else if (e.type === "g2.conversation_closed" && typeof d.id === "number") this.onConversationClosed(d.id);
        else if (e.type === "g2.talk_summarized" && typeof d.groupId === "number") this.onTalkSummarized(d.groupId);
      } catch (err) {
        this.log(`회의 살피기 실패: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }
}
