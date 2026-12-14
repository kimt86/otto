// 프로젝트 방 — docs/design.md §5.4 「프로젝트 방」. #/workshop/projects/<id>.
// 위 → 아래: label 목표 태그(OTTO 권함은 점선 밑줄 「+ 체력 되찾기?」, 누르면 확정) → display 이름 → 「지금 상황」 인용문(O-30 — 사람 말 3~5 문장,
//   첫 문장 lead, 나머지 body, 왼쪽 2px 먹 세로선) + caption 「12월 11일 14:20 기준 · 다시 쓰기 · CURRENT.md 원문」(원문은 접힘)
//   → 띠 이름 줄(위에 붙어 따라오고, 누르면 그 띠로 뛴다) → 띠 다섯 장 「세션 · 맡긴 일 · 회의록 · 문서 · 할 일」
//   → 맨 아래 「방 손질」(목표 붙이기 · 저장소 · 보관).
// 띠 줄 = 제목 + 상태 낱말(「승인 기다림」 인주 / 「도는 중」 + 숨쉬는 점 / 「오류」 / 「끝남」 ink-3) + 마지막 한 줄(caption, mono).
// 띠 안은 받은 차례(최근 것 먼저). 「내 차례」 판단은 없다(O-30) — 상태는 세션이 실제로 있는 상태만 낱말로.
// 시키기 입력칸은 방에 따로 두지 않는다 — 방에 들어오면 데스크 OTTO 줄이 「#이름 에 시키기」가 되고 뜻 칩이 「시키기」다(shell/use-line.ts roomOf·withRoomToken).
import { wallClock } from "@otto/shared/tz";
import { useCallback, useContext, useEffect, useState } from "react";
import { useKeyAction, useRovingList } from "../shell/key-layer.tsx";
import type { CcHost, CcSession } from "../api.ts";
import { Button, EmptyLine, Field, WordLink, WordLinks } from "../design/index.ts";
import { WORKSHOP_LIST_HASH } from "../nav.ts";
import { SessionsContext } from "../sessions.tsx";
import { toast } from "../ui/toast.tsx";
import { projectsApi, type GoalBrief, type ProjectBrief, type ProjectSessionLine, type ProjectView } from "./projects-api.ts";
import { docsSession, roomBands, taggableGoals, tagViews, type Band, type BandInput, type BandKey, type BandLine, type TagView } from "./room-model.ts";
import { agoWord } from "./workshop-list.tsx";
import { sessionOwnTitle } from "../cc-screen/session-header.tsx";
import "./workshop.css";

// ── 줄의 얼굴 ─────────────────────────────

export type LineState = "ask" | "running" | "done" | "idle" | "error" | "failed" | null;

/** 상태 낱말(사실만 — O-30) */
export const STATE_WORD: Record<Exclude<LineState, null>, string> = {
  ask: "승인 기다림",
  running: "도는 중",
  done: "끝남",
  idle: "쉬는 중",
  error: "오류",
  failed: "실패",
};

export interface LineFace {
  id: string;
  title: string;
  href?: string;
  state: LineState;
  /** 마지막 한 줄(caption, mono) */
  last?: string;
  /** 승인·질문 카드를 기다리는 세션 줄(인주 물) */
  ask: boolean;
}

const SESSION_WORD: Record<string, LineState> = {
  working: "running",
  needs_attention: "ask",
  waiting_input: "idle",
  done: "done",
  ended: "done",
  error: "error",
};

/** room-model 의 흐린 글(「하는 중, 12/7」)에서 상태 낱말을 읽고 나머지를 마지막 줄로 */
function fromSub(l: BandLine): { state: LineState; rest: string } {
  const parts = (l.sub ?? "").split(", ").filter(Boolean);
  const head = parts[0] ?? "";
  const state: LineState = /하는 중|도는 중|이어지는 중/.test(head)
    ? "running"
    : /끝남|완료/.test(head)
      ? "done"
      : /실패/.test(head)
        ? "failed"
        : /오류/.test(head)
          ? "error"
          : null;
  const rest = (state ? parts.slice(1) : parts).join(" · ");
  return { state, rest };
}

/** 띠 줄 → 얼굴. 세션은 세션 목록(App)에서 마지막 말을 읽는다 */
export function lineFaces(key: BandKey, lines: BandLine[], o: { sessions?: ProjectSessionLine[]; live?: CcSession[] } = {}): LineFace[] {
  return lines.map((l) => {
    if (key === "sessions") {
      const raw = (o.sessions ?? []).find((s) => l.id === `s:${s.host}/${s.sessionId}`);
      const cc = raw ? (o.live ?? []).find((s) => s.host === raw.host && s.sessionId === raw.sessionId) : undefined;
      const state: LineState = raw ? (SESSION_WORD[raw.state] ?? null) : null;
      const last = (cc?.taskLine ?? cc?.lastMessage ?? cc?.lastPrompt ?? "").replace(/\s+/g, " ").trim();
      // 방이 이미 그 프로젝트라 「otto-ui · 」 저장소 앞머리는 뗀다 — 세션 이름만
      const title = cc ? sessionOwnTitle(cc) : l.title.replace(/^[^·]+ · /, "");
      return { id: l.id, title, ...(l.href ? { href: l.href } : {}), state, ...(last ? { last } : raw ? { last: raw.host } : {}), ask: l.ask };
    }
    const { state, rest } = fromSub(l);
    return { id: l.id, title: l.title, ...(l.href ? { href: l.href } : {}), state, ...(rest ? { last: rest } : {}), ask: l.ask };
  });
}

export function StateWord({ state }: { state: LineState }) {
  if (!state) return null;
  return (
    <span className={`ws-state ws-state--${state} t-label`} data-state={state}>
      {state === "running" && <span className="ws-state__pulse" aria-hidden="true" />}
      {STATE_WORD[state]}
    </span>
  );
}

/** 한글이 든 둘째 줄은 사람 말(ui 글꼴 caption), 경로·명령만 mono */
const HANGUL = /[\uac00-\ud7a3]/;

/** 띠 줄 하나: 제목 + 상태 낱말, 아래 마지막 한 줄(caption mono). 승인 기다림은 인주 물. 방 띠·모든 세션 화면이 같이 쓴다 */
export function FaceLine({ f }: { f: LineFace }) {
  const body = (
    <>
      <span className="ws-line__top">
        <span className="ws-line__title t-body-strong">{f.title}</span>
        <StateWord state={f.state} />
      </span>
      {f.last && <span className={`ws-line__last${HANGUL.test(f.last) ? " ws-line__last--words t-caption" : ""}`}>{f.last}</span>}
    </>
  );
  return (
    <li className={`ws-line${f.ask ? " ws-line--ask" : ""}`} data-ask={f.ask ? "1" : "0"}>
      {f.href ? (
        <a className="ws-line__in" href={f.href}>
          {body}
        </a>
      ) : (
        <span className="ws-line__in">{body}</span>
      )}
    </li>
  );
}

/** 방에서 새 세션을 띄울 곳: 연결된 맥에 있는 첫 저장소(없으면 null — 시트가 평소처럼 열린다) */
export function sessionStartOf(room: Pick<ProjectView, "repos">, hosts: Pick<CcHost, "name">[]): { host: string; path: string } | null {
  const r = room.repos.find((x) => hosts.some((h) => h.name === x.host));
  return r ? { host: r.host, path: r.path } : null;
}

/** 빈 띠(읽었는데 줄이 없음 — 읽는 중·실패는 아님). 폰은 세션 띠 말고는 이런 띠와 그 목차 낱말을 숨긴다(O-47) */
export function bandEmpty(band: Pick<Band, "note">, faces: LineFace[]): boolean {
  return !faces.length && band.note !== "읽는 중" && band.note !== "읽지 못했어요";
}

function BandChapter({ band, faces, action }: { band: Band; faces: LineFace[]; action?: { label: string; onClick: () => void } }) {
  return (
    <section
      className={`ws-band ws-band--${band.key}`}
      id={`ws-band-${band.key}`}
      data-band={band.key}
      data-empty={bandEmpty(band, faces) ? "" : undefined}
      aria-labelledby={`ws-band-${band.key}-h`}
    >
      <div className="ws-band__head">
        <h2 className="t-title ws-band__title" id={`ws-band-${band.key}-h`}>
          {band.label}
        </h2>
        {(!faces.length || action) && (
          <div className="ws-band__end">
            {!faces.length && <p className="t-caption ws-band__note">{band.note ?? "아직 비어 있어요"}</p>}
            {action && <WordLink label={action.label} onClick={action.onClick} />}
          </div>
        )}
      </div>
      {faces.length > 0 && (
        <ul className="ws-band__lines">
          {faces.map((f) => (
            <FaceLine key={f.id} f={f} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** 띠 이름 줄: 위에 붙어 따라온다. 누르면 그 띠로 뛴다. 승인을 기다리는 줄이 있는 띠는 인주 점 */
function BandIndex({ bands, faces }: { bands: Band[]; faces: Record<string, LineFace[]> }) {
  const jump = (k: BandKey) => {
    const el = document.getElementById(`ws-band-${k}`);
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return (
    <nav className="ws-index" aria-label="띠">
      {bands.map((b, i) => (
        <span key={b.key} className="ws-index__item" data-empty={b.key !== "sessions" && bandEmpty(b, faces[b.key] ?? []) ? "" : undefined}>
          {i > 0 && (
            <span className="ws-index__sep" aria-hidden="true">
              ·
            </span>
          )}
          <WordLink label={b.label} onClick={() => jump(b.key)} dot={(faces[b.key] ?? []).some((f) => f.ask)} />
        </span>
      ))}
    </nav>
  );
}

// ── 하는 일 ─────────────────────────────

/** 방에서 하는 일(시험이 가짜 fetch 로 부른다) */
export interface RoomActions {
  confirmTag: (goalId: string) => Promise<void>;
  dismissTag: (goalId: string) => Promise<void>;
  removeTag: (goalId: string) => Promise<void>;
  addTag: (goalId: string) => Promise<void>;
  addRepo: (host: string, path: string) => Promise<void>;
  removeRepo: (host: string, path: string) => Promise<void>;
  archive: () => Promise<void>;
  unarchive: () => Promise<void>;
}

/** 방 하는 일: API 를 부르고 다시 읽는다(실패는 onError) */
export function roomActions(room: { id: string; name: string }, o: { reload: () => void; onError: (e: unknown) => void; afterArchive?: () => void }): RoomActions {
  const run = (f: () => Promise<unknown>, done?: string) => async () => {
    try {
      await f();
      if (done) toast(done, { tone: "success", timeout: 2500 });
      o.reload();
    } catch (e) {
      o.onError(e);
    }
  };
  return {
    confirmTag: (g) => run(() => projectsApi.confirmTag(room.id, g))(),
    dismissTag: (g) => run(() => projectsApi.dismissTag(room.id, g))(),
    removeTag: (g) => run(() => projectsApi.removeGoalTag(room.id, g))(),
    addTag: (g) => run(() => projectsApi.addGoalTag(room.id, g))(),
    addRepo: (h, p) => run(() => projectsApi.addRepo(room.id, h, p), "저장소를 붙였어요")(),
    removeRepo: (h, p) => run(() => projectsApi.removeRepo(room.id, h, p))(),
    archive: async () => {
      try {
        await projectsApi.archive(room.id);
        toast(`「${room.name}」 보관했어요`, { tone: "success", body: "작업실 맨 아래 보관함에 있어요", timeout: 4000 });
        o.reload();
        o.afterArchive?.();
      } catch (e) {
        o.onError(e);
      }
    },
    unarchive: () => run(() => projectsApi.unarchive(room.id), "되살렸어요")(),
  };
}

// ── 머리 ─────────────────────────────

/** label 목표 태그: 확정은 「↑ 이번 주 · …」, OTTO 권함은 점선 밑줄 「+ … ?」(누르면 확정) + 「아니요」 */
function TagLine({ tags, act }: { tags: TagView[]; act: RoomActions }) {
  if (!tags.length) return null;
  return (
    <ul className="ws-tags" aria-label="목표 태그">
      {tags.map((t) => (
        <li key={t.goalId} className={`ws-tag${t.suggested ? " ws-tag--suggested" : ""}`} data-goal={t.goalId}>
          {t.suggested ? (
            <>
              <WordLink label={`+ ${t.label}?`} suggested ariaLabel={`OTTO 권함 ${t.label} — 붙이기`} onClick={() => void act.confirmTag(t.goalId)} />
              <WordLink label="아니요" ariaLabel={`${t.label} 권함 버리기`} onClick={() => void act.dismissTag(t.goalId)} />
            </>
          ) : (
            <span className="t-label ws-tag__on">↑ {t.label}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** ms → 「12월 11일 14:20」(한국 시각) */
export function briefStamp(at: number): string {
  const d = wallClock(at);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * 「지금 상황」(O-30): 사람 말 3~5 문장 인용문. 첫 문장(무엇인지) lead, 나머지 body.
 * 아래 caption: 「12월 11일 14:20 기준」(사실만 모았으면 「· 사실만 모음」) · 「다시 쓰기」 · 「CURRENT.md 원문」(누르면 원문 펼침).
 */
export function BriefBlock({ brief, busy = false, onRewrite }: { brief: ProjectBrief | null; busy?: boolean; onRewrite?: () => void }) {
  const [raw, setRaw] = useState(false);
  // 폰은 첫 문장만 보이고 나머지는 「더 보기」(O-47 — 넓은 화면은 낱말을 숨겨 늘 펼침, workshop.css)
  const [open, setOpen] = useState(false);
  if (!brief || !brief.sentences.length) return null;
  const [first, ...rest] = brief.sentences;
  const writing = busy || brief.refreshing;
  return (
    <section className="ws-brief" aria-label="지금 상황" data-from={brief.from} data-open={open ? "" : undefined}>
      <blockquote className="ws-quote ws-brief__quote">
        <p className="t-lead ws-quote__line">{first}</p>
        {rest.map((l, i) => (
          <p key={i} className="t-body ws-brief__line">
            {l}
          </p>
        ))}
      </blockquote>
      <p className="t-caption ws-brief__foot">
        {rest.length > 0 && (
          <span className="ws-brief__more">
            <WordLink label={open ? "접기" : "더 보기"} onClick={() => setOpen((v) => !v)} />
            <span aria-hidden="true"> · </span>
          </span>
        )}
        <span>
          {briefStamp(brief.at)} 기준{brief.from === "rule" ? " · 사실만 모음" : ""}
        </span>
        {onRewrite && (
          <>
            <span aria-hidden="true"> · </span>
            <WordLink label={writing ? "다시 쓰는 중…" : "다시 쓰기"} disabled={writing} onClick={onRewrite} />
          </>
        )}
        {brief.doc && (
          <>
            <span aria-hidden="true"> · </span>
            <WordLink label={`${brief.doc.name} 원문`} {...(raw ? { current: true } : {})} onClick={() => setRaw((v) => !v)} />
          </>
        )}
      </p>
      {raw && brief.doc && <pre className="ws-brief__raw">{brief.doc.text}</pre>}
    </section>
  );
}

// ── 방 손질(목표·저장소·보관) ─────────────────────────────

function Upkeep({ room, tags, goals, hosts, act }: { room: ProjectView; tags: TagView[]; goals: GoalBrief[] | null; hosts: CcHost[]; act: RoomActions }) {
  const [open, setOpen] = useState<"goal" | "repo" | null>(null);
  const [dir, setDir] = useState("");
  const can = goals ? taggableGoals(goals, room.goalTags) : [];
  const fixed = tags.filter((t) => !t.suggested);
  if (room.archivedAt)
    return (
      <footer className="ws-upkeep">
        <WordLinks items={[{ label: "되살리기", onClick: () => void act.unarchive(), seal: true }]} />
      </footer>
    );
  return (
    <footer className="ws-upkeep">
      <p className="t-label ws-upkeep__label">방 손질</p>
      <WordLinks
        items={[
          { label: "목표 잇기", onClick: () => setOpen((o) => (o === "goal" ? null : "goal")), ...(open === "goal" ? { current: true } : {}) },
          { label: `저장소${room.repos.length ? ` ${room.repos.length}` : ""}`, onClick: () => setOpen((o) => (o === "repo" ? null : "repo")), ...(open === "repo" ? { current: true } : {}) },
          { label: "보관", onClick: () => void act.archive() },
        ]}
      />
      {open === "goal" && (
        <div className="ws-upkeep__open">
          {fixed.map((t) => (
            <p key={t.goalId} className="ws-upkeep__row">
              <span className="t-body">{t.label}</span>
              <WordLink label="떼기" ariaLabel={`${t.label} 떼기`} onClick={() => void act.removeTag(t.goalId)} />
            </p>
          ))}
          {can.map((g) => (
            <p key={g.id} className="ws-upkeep__row ws-upkeep__row--can">
              <span className="t-body">{g.text}</span>
              <WordLink label="잇기" ariaLabel={`${g.text} 잇기`} onClick={() => void act.addTag(g.id)} />
            </p>
          ))}
          {!fixed.length && !can.length && <p className="t-caption ws-upkeep__none">이을 목표가 아직 없어요.</p>}
        </div>
      )}
      {open === "repo" && (
        <div className="ws-upkeep__open">
          {room.repos.map((r) => (
            <p key={`${r.host}:${r.path}`} className="ws-upkeep__row">
              <span className="ws-upkeep__path">{r.path.replace(/^\/(Users|home)\/[^/]+/, "~")}</span>
              <WordLink label="떼기" ariaLabel={`${r.path} 떼기`} onClick={() => void act.removeRepo(r.host, r.path)} />
            </p>
          ))}
          <Field
            label="저장소 폴더 붙이기"
            value={dir}
            onChange={setDir}
            onSubmit={(v) => {
              if (!v.trim()) return;
              void act.addRepo(hosts[0]?.name ?? "", v.trim());
              setDir("");
            }}
            note={hosts.length ? `${hosts[0]!.name} 의 폴더 · 엔터로 붙여요` : "연결된 맥이 없어요"}
          />
        </div>
      )}
    </footer>
  );
}

// ── 방 ─────────────────────────────

export interface RoomViewProps {
  room: ProjectView;
  /** 「지금 상황」(아직 못 읽었으면 null) */
  brief: ProjectBrief | null;
  /** 「다시 쓰기」 — 없으면 낱말을 안 그린다 */
  onRewrite?: () => void;
  /** 다시 쓰는 중 */
  rewriting?: boolean;
  goals: GoalBrief[] | null;
  bands: Band[];
  hosts: CcHost[];
  act: RoomActions;
  now?: number;
  /** 세션 목록(마지막 말) — 없으면 SessionsContext */
  live?: CcSession[];
  /** 세션 띠의 「+ 새 세션」(이 방 저장소로 미리 고른 새 세션 시트). 없거나 연결된 맥이 없으면 낱말을 안 그린다 */
  onNewSession?: (at: { host: string; path: string } | null) => void;
}

/** 프로젝트 방(그리기만) */
export function ProjectRoomView({ room, brief, onRewrite, rewriting, goals, bands, hosts, act, now, live, onNewSession }: RoomViewProps) {
  const ctx = useContext(SessionsContext);
  const tags = tagViews(room.goalTags, goals);
  const faces: Record<string, LineFace[]> = {};
  for (const b of bands) faces[b.key] = lineFaces(b.key, b.lines, { sessions: room.sessions, live: live ?? ctx });
  // 머리 caption: 승인을 기다리는 세션 수(사실만) · 마지막 움직임
  const turns = room.sessions.filter((s) => s.state === "needs_attention").length;
  const when = now !== undefined ? agoWord(room.lastAt, now) : "";
  // 보관한 방·연결된 맥이 없으면 새 세션 낱말을 그리지 않는다
  const newSession = onNewSession && hosts.length && !room.archivedAt ? { label: "+ 새 세션", onClick: () => onNewSession(sessionStartOf(room, hosts)) } : null;
  // J/K 세션 띠 줄 · N 이 방의 새 세션(O-38)
  useRovingList(".ws-room", { items: "a.ws-line__in" });
  useKeyAction("new", newSession ? newSession.onClick : null);
  return (
    <article className="ws-room" aria-label={`프로젝트 ${room.name}`}>
      <header className="ws-room__head">
        {room.archivedAt ? <p className="t-label ws-room__eyebrow">보관함</p> : <TagLine tags={tags} act={act} />}
        <h1 className="t-display ws-room__name">{room.name}</h1>
        {(turns > 0 || when) && (
          <p className="t-caption ws-room__meta">
            {turns > 0 && <span className="ws-room__turns">승인 기다림 {turns}</span>}
            {turns > 0 && when && <span aria-hidden="true"> · </span>}
            {when && <span>{when} 움직임</span>}
          </p>
        )}
      </header>
      {/* 「지금 상황」은 머리 밖 — 폰은 세션 띠 뒤로 내린다(O-47, workshop.css 의 order) */}
      <BriefBlock brief={brief} busy={!!rewriting} {...(onRewrite ? { onRewrite } : {})} />
      {bands.length > 0 && <BandIndex bands={bands} faces={faces} />}
      <div className="ws-room__bands">
        {bands.map((b) => (
          <BandChapter key={b.key} band={b} faces={faces[b.key] ?? []} {...(b.key === "sessions" && newSession ? { action: newSession } : {})} />
        ))}
      </div>
      <Upkeep room={room} tags={tags} goals={goals} hosts={hosts} act={act} />
    </article>
  );
}

/** 방 띠 자료 읽기(띠마다 따로 — 하나가 실패해도 다른 띠는 보인다) */
async function loadBands(room: ProjectView, set: (f: (b: Omit<BandInput, "sessions" | "now">) => Omit<BandInput, "sessions" | "now">) => void) {
  const at = docsSession(room);
  const one = <K extends "aside" | "notes" | "docs" | "todos">(k: K, p: Promise<NonNullable<BandInput[K]>>) =>
    p.then(
      (v) => set((b) => ({ ...b, [k]: v })),
      () => set((b) => ({ ...b, [k]: null })),
    );
  await Promise.all([
    one("aside", projectsApi.asideChats(room.id).then((r) => r.chats)),
    one("notes", projectsApi.notes(room.id).then((r) => r.notes)),
    one("todos", projectsApi.todos(room.id).then((r) => r.todos)),
    one("docs", at ? projectsApi.docs(at.host, at.sessionId).then((r) => ({ items: r.items, at })) : Promise.resolve({ items: [], at: null })),
  ]);
}

/** 프로젝트 방(자료 읽기 + 그리기). signal 이 오르면 다시 읽는다. 읽는 동안은 이름 자리만(글자 로딩 없음) */
export function ProjectRoom({
  id,
  now,
  hosts,
  signal,
  onReloadList,
  onError,
  onNewSession,
}: {
  id: string;
  now: number;
  hosts: CcHost[];
  signal: number;
  onReloadList: () => void;
  onError: (e: unknown) => void;
  onNewSession?: (at: { host: string; path: string } | null) => void;
}) {
  const [room, setRoom] = useState<ProjectView | null | "missing">(null);
  const [brief, setBrief] = useState<ProjectBrief | null>(null);
  const [rewriting, setRewriting] = useState(false);
  const [goals, setGoals] = useState<GoalBrief[] | null>(null);
  const [extra, setExtra] = useState<Omit<BandInput, "sessions" | "now">>({});
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => {
    setTick((t) => t + 1);
    onReloadList();
  }, [onReloadList]);
  useEffect(() => {
    let live = true;
    projectsApi
      .room(id)
      .then((r) => {
        if (!live) return;
        setRoom(r);
        void loadBands(r, (f) => live && setExtra(f));
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof Error && /404|not_found|없/.test(e.message)) setRoom("missing");
        else onError(e);
      });
    return () => {
      live = false;
    };
  }, [id, signal, tick, onError]);
  // 「지금 상황」: 받아 둔 것을 바로 그리고, 뒤에서 다시 쓰는 중이면 6초마다 다시 읽는다(여섯 번까지)
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (left: number) =>
      projectsApi.brief(id).then(
        (b) => {
          if (!live) return;
          setBrief(b);
          if (b.refreshing && left > 0) timer = setTimeout(() => void load(left - 1), 6000);
        },
        () => {},
      );
    void load(6);
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, signal, tick]);
  const rewrite = useCallback(() => {
    setRewriting(true);
    projectsApi
      .rewriteBrief(id)
      .then(setBrief, onError)
      .finally(() => setRewriting(false));
  }, [id, onError]);
  useEffect(() => {
    projectsApi.goals().then(
      (r) => setGoals(r.goals),
      () => setGoals([]),
    );
  }, [signal, tick]);
  if (room === "missing")
    return (
      <div className="ws-room">
        <EmptyLine big sentence="없는 프로젝트예요." action={<Button onClick={() => (location.hash = WORKSHOP_LIST_HASH)}>작업실로</Button>} />
      </div>
    );
  if (!room) return <div className="ws-room" aria-busy="true" />;
  const act = roomActions(room, { reload, onError, afterArchive: () => (location.hash = WORKSHOP_LIST_HASH) });
  return <ProjectRoomView room={room} brief={brief} onRewrite={rewrite} rewriting={rewriting} goals={goals} bands={roomBands({ sessions: room.sessions, ...extra, now })} hosts={hosts} act={act} now={now} {...(onNewSession ? { onNewSession } : {})} />;
}
