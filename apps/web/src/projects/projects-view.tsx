// 작업실 프로젝트 화면(U42b — docs/frame.md 「작업실·프로젝트 방 회의 1·2」, docs/decisions.md O-11·O-19).
//   #/workshop/projects        프로젝트 목록(작업실 첫 화면. 넓은 화면은 왼쪽 옆 목록에도 늘 있다)
//   #/workshop/projects/<id>   프로젝트 방: 요약(CURRENT.md 「## 요약」, 없으면 OTTO 한 줄) + 목표 태그 + 머리 입력칸(시키기)
//                              + 띠 세션 · 맡긴 일 · 회의록 · 문서 · 할 일(띠 안 내 차례 맨 위, 띠 머리에 개수 없음) + 저장소 · 보관.
// 보관한 프로젝트는 목록에 없고 ⌘K 로 찾는다(palette.ts projectItems). 보관한 방은 그 주소로 열리고 「되살리기」.
// 목표 태그: OTTO 권함(suggested)은 점선 모양 + 「확인」(POST /api/plan/tags/confirm)·「버리기」(dismiss), 확인한 태그는 「떼기」.
// 자료 읽기는 ProjectRoom(훅), 그리기는 ProjectRoomView·ProjectListView(시험이 그대로 그림).
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { CcHost } from "../api.ts";
import { openDispatch } from "../shell/line-events.ts";
import { WORKSHOP_LIST_HASH } from "../nav.ts";
import { Button } from "../ui/button.tsx";
import { Sheet } from "../ui/sheet.tsx";
import { toast } from "../ui/toast.tsx";
import { projectsApi, type GoalBrief, type OneLine, type ProjectBoard, type ProjectView } from "./projects-api.ts";
import { docsSession, listOf, projectHash, projectSub, roomBands, taggableGoals, tagViews, type Band, type BandInput, type TagView } from "./room-model.ts";
import "./projects.css";

// ── 목록 ─────────────────────────────

function ProjectRow({ p, now, current }: { p: ProjectView; now: number; current: boolean }) {
  const sub = projectSub(p, now);
  return (
    <li>
      <a
        className={`proj-row${p.myTurn ? " proj-row--turn" : ""}${current ? " proj-row--current" : ""}${p.folded ? " proj-row--folded" : ""}`}
        href={projectHash(p.id)}
        {...(current ? { "aria-current": "page" as const } : {})}
      >
        <span className="proj-row__name">{p.name}</span>
        {sub && <span className="proj-row__sub">{sub}</span>}
      </a>
    </li>
  );
}

/** 프로젝트 목록(보관한 것은 없음 — ⌘K). compact 는 넓은 화면 옆 목록 */
export function ProjectListView({ board, now, current = null, compact = false, onCreate }: { board: ProjectBoard | null; now: number; current?: string | null; compact?: boolean; onCreate?: () => void }) {
  const { active, quiet } = listOf(board);
  return (
    <nav className={`proj-list${compact ? " proj-list--compact" : ""}`} aria-label="프로젝트 목록">
      <div className="proj-list__head">
        <h2 className="proj-list__title">프로젝트</h2>
        {onCreate && (
          <Button size="sm" variant="ghost" icon="plus" onClick={onCreate}>
            새 프로젝트
          </Button>
        )}
      </div>
      {!board ? (
        <p className="proj-muted">읽는 중</p>
      ) : !active.length && !quiet.length ? (
        <p className="proj-muted">프로젝트가 없어요. 세션을 띄우면 저절로 생기고, 직접 만들 수도 있어요.</p>
      ) : (
        <ul className="proj-list__rows">
          {active.map((p) => (
            <ProjectRow key={p.id} p={p} now={now} current={p.id === current} />
          ))}
        </ul>
      )}
      {quiet.length > 0 && (
        <details className="proj-list__quiet">
          <summary>30일 넘게 조용한 프로젝트</summary>
          <ul className="proj-list__rows">
            {quiet.map((p) => (
              <ProjectRow key={p.id} p={p} now={now} current={p.id === current} />
            ))}
          </ul>
        </details>
      )}
      <p className="proj-list__foot">
        <a href="#/workshop/sessions">세션 전체</a>, <a href="#/workshop/aside">맡긴 일</a>, 보관한 프로젝트는 ⌘K 로 찾기
      </p>
    </nav>
  );
}

/** 직접 만들기 시트 */
export function CreateProjectSheet({ open, hosts, onClose, onCreated, onError }: { open: boolean; hosts: CcHost[]; onClose: () => void; onCreated: (p: ProjectView) => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const repos = dir.trim() ? [{ host: host || hosts[0]?.name || "", path: dir.trim() }] : [];
      const p = await projectsApi.create(name.trim(), repos);
      setName("");
      setDir("");
      onCreated(p);
    } catch (err) {
      onError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="새 프로젝트" size="sm">
      <form className="proj-form" onSubmit={(e) => void submit(e)}>
        <label className="proj-form__row">
          <span>이름</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder="예: 이사 준비" />
        </label>
        <RepoFields hosts={hosts} host={host} dir={dir} setHost={setHost} setDir={setDir} optional />
        <div className="proj-form__end">
          <Button type="submit" variant="primary" busy={busy} disabled={!name.trim()}>
            만들기
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

function RepoFields({ hosts, host, dir, setHost, setDir, optional = false }: { hosts: CcHost[]; host: string; dir: string; setHost: (v: string) => void; setDir: (v: string) => void; optional?: boolean }) {
  return (
    <>
      {hosts.length > 1 && (
        <label className="proj-form__row">
          <span>호스트</span>
          <select value={host || hosts[0]!.name} onChange={(e) => setHost(e.target.value)}>
            {hosts.map((h) => (
              <option key={h.name} value={h.name}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="proj-form__row">
        <span>저장소 폴더{optional ? "(없어도 됨)" : ""}</span>
        <input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="/Users/name/Projects/app" required={!optional} />
      </label>
    </>
  );
}

// ── 방 ─────────────────────────────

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
  /** 방 머리 입력칸 → 시키기 화면 */
  dispatch: (text: string) => void;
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
        toast(`「${room.name}」 보관했어요`, { tone: "success", body: "⌘K 로 찾을 수 있어요", timeout: 4000 });
        o.reload();
        o.afterArchive?.();
      } catch (e) {
        o.onError(e);
      }
    },
    unarchive: () => run(() => projectsApi.unarchive(room.id), "되살렸어요")(),
    dispatch: (text) => {
      const t = text.trim();
      if (t) openDispatch({ dispatch: true, text: t, projectId: room.id, name: room.name, context: { tab: "workshop", screen: `workshop/projects/${room.id}` } });
    },
  };
}

function TagChip({ t, act }: { t: TagView; act: RoomActions }) {
  return (
    <li className={`ptag${t.suggested ? " ptag--suggested" : ""}`} data-goal={t.goalId}>
      <span className="ptag__label">
        {t.suggested && <span className="ptag__by">OTTO 권함 · </span>}
        {t.label}
      </span>
      {t.suggested ? (
        <>
          <button type="button" className="ptag__btn ptag__btn--ok" onClick={() => void act.confirmTag(t.goalId)}>
            확인
          </button>
          <button type="button" className="ptag__btn" onClick={() => void act.dismissTag(t.goalId)}>
            버리기
          </button>
        </>
      ) : (
        <button type="button" className="ptag__btn" aria-label={`${t.label} 떼기`} onClick={() => void act.removeTag(t.goalId)}>
          떼기
        </button>
      )}
    </li>
  );
}

function BandView({ b }: { b: Band }) {
  return (
    <section className={`proj-band proj-band--${b.key}`} data-band={b.key} aria-label={b.label}>
      {/* 띠 머리는 이름만(개수 없음 — 모모 NOTES 23행) */}
      <h3 className="proj-band__head">{b.label}</h3>
      {b.lines.length ? (
        <ul className="proj-band__lines">
          {b.lines.map((l) => {
            const body: ReactNode = (
              <>
                {l.myTurn && <span className="proj-line__turn">내 차례</span>}
                <span className="proj-line__title">{l.title}</span>
                {l.sub && <span className="proj-line__sub">{l.sub}</span>}
              </>
            );
            return (
              <li key={l.id} className={`proj-line${l.myTurn ? " proj-line--turn" : ""}`} data-turn={l.myTurn ? "1" : "0"}>
                {l.href ? (
                  <a className="proj-line__in" href={l.href}>
                    {body}
                  </a>
                ) : (
                  <span className="proj-line__in">{body}</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="proj-muted">{b.note ?? "없음"}</p>
      )}
    </section>
  );
}

/** 방 머리 입력칸: 「프로젝트에 시키기」 */
function RoomAsk({ name, onSend }: { name: string; onSend: (t: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="proj-ask"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onSend(text);
        setText("");
      }}
    >
      <input className="proj-ask__input" value={text} onChange={(e) => setText(e.target.value)} placeholder={`${name} 에 시키기 — OTTO 가 세션이나 Aside 로 보냄`} aria-label="이 프로젝트에 시킬 글" />
      <Button type="submit" size="sm" variant="primary" disabled={!text.trim()}>
        시키기
      </Button>
    </form>
  );
}

export interface RoomViewProps {
  room: ProjectView;
  oneLine: OneLine | null;
  goals: GoalBrief[] | null;
  bands: Band[];
  hosts: CcHost[];
  act: RoomActions;
}

/** 프로젝트 방(그리기만) */
export function ProjectRoomView({ room, oneLine, goals, bands, hosts, act }: RoomViewProps) {
  const tags = tagViews(room.goalTags, goals);
  const can = goals ? taggableGoals(goals, room.goalTags) : [];
  const summary = room.summary?.lines.length ? room.summary.lines : oneLine?.summary?.length ? oneLine.summary : null;
  const [repoOpen, setRepoOpen] = useState(false);
  const [host, setHost] = useState("");
  const [dir, setDir] = useState("");
  return (
    <article className="proj-room" aria-label={`프로젝트 ${room.name}`}>
      <header className="proj-room__head">
        <h2 className="proj-room__name">{room.name}</h2>
        {room.archivedAt && <span className="proj-room__archived">보관함</span>}
        <div className="proj-room__tools">
          {room.archivedAt ? (
            <Button size="sm" variant="secondary" onClick={() => void act.unarchive()}>
              되살리기
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => void act.archive()}>
              보관
            </Button>
          )}
        </div>
      </header>
      <div className="proj-room__summary">
        {summary ? (
          summary.map((l, i) => <p key={i}>{l}</p>)
        ) : oneLine?.oneLine ? (
          <p>
            <span className="proj-room__otto">OTTO 한 줄 · </span>
            {oneLine.oneLine}
          </p>
        ) : (
          <p className="proj-muted">요약이 없어요(CURRENT.md 「## 요약」 칸을 읽어요).</p>
        )}
      </div>
      <div className="proj-room__tags">
        <ul className="ptags" aria-label="목표 태그">
          {tags.map((t) => (
            <TagChip key={t.goalId} t={t} act={act} />
          ))}
        </ul>
        {can.length > 0 && (
          <select
            className="ptags__add"
            aria-label="목표 태그 붙이기"
            value=""
            onChange={(e) => {
              if (e.target.value) void act.addTag(e.target.value);
            }}
          >
            <option value="">+ 목표 태그</option>
            {can.map((g) => (
              <option key={g.id} value={g.id}>
                {g.text}
              </option>
            ))}
          </select>
        )}
      </div>
      {!room.archivedAt && <RoomAsk name={room.name} onSend={act.dispatch} />}
      <div className="proj-room__bands">
        {bands.map((b) => (
          <BandView key={b.key} b={b} />
        ))}
      </div>
      <section className="proj-room__repos" aria-label="저장소">
        <h3 className="proj-band__head">저장소</h3>
        {room.repos.length ? (
          <ul className="proj-band__lines">
            {room.repos.map((r) => (
              <li key={`${r.host}:${r.path}`} className="proj-line">
                <span className="proj-line__in">
                  <span className="proj-line__title">{r.path}</span>
                  <span className="proj-line__sub">{[r.host, r.workspace ?? ""].filter(Boolean).join(", ")}</span>
                </span>
                <button type="button" className="ptag__btn" onClick={() => void act.removeRepo(r.host, r.path)}>
                  떼기
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="proj-muted">붙은 저장소가 없어요.</p>
        )}
        {repoOpen ? (
          <form
            className="proj-form proj-form--inline"
            onSubmit={(e) => {
              e.preventDefault();
              if (!dir.trim()) return;
              void act.addRepo(host || hosts[0]?.name || "", dir.trim());
              setDir("");
              setRepoOpen(false);
            }}
          >
            <RepoFields hosts={hosts} host={host} dir={dir} setHost={setHost} setDir={setDir} />
            <div className="proj-form__end">
              <Button size="sm" variant="ghost" onClick={() => setRepoOpen(false)}>
                그만
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={!dir.trim()}>
                붙이기
              </Button>
            </div>
          </form>
        ) : (
          <Button size="sm" variant="ghost" icon="plus" onClick={() => setRepoOpen(true)}>
            저장소 붙이기
          </Button>
        )}
      </section>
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

/** 프로젝트 방(자료 읽기 + 그리기). signal 이 오르면 다시 읽는다 */
export function ProjectRoom({ id, now, hosts, signal, onReloadList, onError }: { id: string; now: number; hosts: CcHost[]; signal: number; onReloadList: () => void; onError: (e: unknown) => void }) {
  const [room, setRoom] = useState<ProjectView | null | "missing">(null);
  const [oneLine, setOneLine] = useState<OneLine | null>(null);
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
        if (!r.summary?.lines.length) void projectsApi.oneLine(r.id).then((o) => live && setOneLine(o), () => {});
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
  useEffect(() => {
    projectsApi.goals().then(
      (r) => setGoals(r.goals),
      () => setGoals([]),
    );
  }, [signal, tick]);
  if (room === "missing") return <p className="proj-muted proj-pad">없는 프로젝트예요. <a href={WORKSHOP_LIST_HASH}>목록으로</a></p>;
  if (!room) return <p className="proj-muted proj-pad">읽는 중</p>;
  const act = roomActions(room, { reload, onError, afterArchive: () => (location.hash = WORKSHOP_LIST_HASH) });
  return <ProjectRoomView room={room} oneLine={oneLine} goals={goals} bands={roomBands({ sessions: room.sessions, ...extra, now })} hosts={hosts} act={act} />;
}

/** App 이 드는 보고판 자료(목록·⌘K·시키기 이름 맞추기). signal 이 오르면 다시 읽는다 */
export function useProjectBoard(signal: number, onError: (e: unknown) => void): { board: ProjectBoard | null; reload: () => void } {
  const [board, setBoard] = useState<ProjectBoard | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    projectsApi.board().then(
      (b) => live && setBoard(b),
      (e: unknown) => live && onError(e),
    );
    return () => {
      live = false;
    };
  }, [signal, tick, onError]);
  return { board, reload: useCallback(() => setTick((t) => t + 1), []) };
}
