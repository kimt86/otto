// 작업실 목록 — docs/design.md §5.4 「목록」. #/workshop/projects(작업실 첫 화면, 자리 줄의 「작업실」을 한 번 더 누르면 여기).
// 지면 한 장: display 「작업실」 → label 「내 차례 N」(인주) 묶음 → 움직이는 것 → 조용한 것(이름만, ink-3).
// 프로젝트 줄 = 이름(title 명조) + 요약 한 문장(body ink-2, 두 줄 자름) + caption 「세션 2 · 도는 중 1 · 2시간 전」 + caption 목표 태그(「↑ 글 24편」).
// 머리 첫 줄 오른쪽에 낱말 「+ 새 프로젝트」(2026-12-10 — 맨 아래에만 있어 사용자가 못 찾았다). 맨 아래 낱말 링크 「모든 세션 · 맡긴 일 · 보관함 · + 프로젝트」. 보관함은 그 자리에서 펼친다(다른 화면으로 가지 않는다).
// 상자·알약·아이콘 없음. 자료 읽기는 ProjectList(훅), 그리기는 ProjectListView(시험이 그대로 그림).
import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type CcHost } from "../api.ts";
import { shortPath } from "../sessions.tsx";
import { Button, EmptyLine, Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { fillLine } from "../shell/line-events.ts";
import { projectsApi, type GoalBrief, type ProjectBoard, type ProjectView } from "./projects-api.ts";
import { listOf, projectHash } from "./room-model.ts";
import "../tasks.css";
import "./workshop.css";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** 「방금 · 12분 전 · 2시간 전 · 3일 전」 */
export function agoWord(at: number | null, now: number): string {
  if (!at) return "";
  const d = Math.max(0, now - at);
  if (d < 60_000) return "방금";
  if (d < HOUR) return `${Math.floor(d / 60_000)}분 전`;
  if (d < DAY) return `${Math.floor(d / HOUR)}시간 전`;
  return `${Math.floor(d / DAY)}일 전`;
}

export interface ProjectGroups {
  /** 내 차례가 있는 것(내 차례 많은 것 먼저) */
  mine: ProjectView[];
  /** 24시간 안에 움직인 것 */
  moving: ProjectView[];
  /** 24시간 넘게 조용한 것 + 30일 조용(이름만) */
  quiet: ProjectView[];
}

/** 목록 차례: 내 차례 → 움직이는 것 → 조용한 것. 보관한 것은 빼고(보관함에서), 각 묶음 안은 최근 순 */
export function groupProjects(board: ProjectBoard | null, now: number): ProjectGroups {
  const { active, quiet } = listOf(board);
  const recent = (a: ProjectView, b: ProjectView) => (b.lastAt ?? 0) - (a.lastAt ?? 0);
  const mine = active.filter((p) => p.myTurn > 0).sort((a, b) => b.myTurn - a.myTurn || recent(a, b));
  const rest = active.filter((p) => p.myTurn <= 0);
  const live = (p: ProjectView) => p.counts.working > 0 || (p.lastAt !== null && now - p.lastAt <= DAY);
  return {
    mine,
    moving: rest.filter(live).sort(recent),
    quiet: [...rest.filter((p) => !live(p)).sort(recent), ...quiet],
  };
}

/** 줄 아래 caption: 「세션 2 · 도는 중 1 · 2시간 전」 */
export function projectMeta(p: ProjectView, now: number): string {
  const live = p.sessions.filter((s) => s.state !== "ended").length;
  return [live ? `세션 ${live}` : "", p.counts.working ? `도는 중 ${p.counts.working}` : "", agoWord(p.lastAt, now)].filter(Boolean).join(" · ");
}

/** 요약 한 문장: 지금 하는 일 → 요약 첫 줄 */
export const projectLine = (p: ProjectView): string => p.doing?.trim() || p.summary?.lines[0]?.trim() || "";

/** 목표 태그 caption: 「↑ 기록 화면 시안 확정」(확인한 것만. OTTO 권함은 방에서 고른다) */
export function goalLine(p: ProjectView, goals: GoalBrief[] | null): string {
  if (!goals) return "";
  const by = new Map(goals.map((g) => [g.id, g.text]));
  const names = p.goalTags.filter((t) => !t.suggested).map((t) => by.get(t.goalId)).filter((x): x is string => !!x);
  return names.length ? `↑ ${names.join(" · ")}` : "";
}

function ProjectLine({ p, now, goals, current }: { p: ProjectView; now: number; goals: GoalBrief[] | null; current: boolean }) {
  const line = projectLine(p);
  const meta = projectMeta(p, now);
  const goal = goalLine(p, goals);
  return (
    <li className={`ws-proj${p.myTurn ? " ws-proj--mine" : ""}`} data-turn={p.myTurn ? "1" : "0"}>
      <a className="ws-proj__in" href={projectHash(p.id)} aria-current={current ? "page" : undefined}>
        <span className="ws-proj__name t-title">
          {p.myTurn > 0 && <span className="ws-seal-dot" aria-hidden="true" />}
          {p.name}
        </span>
        {line && <span className="ws-proj__line t-body">{line}</span>}
        {meta && <span className="ws-proj__meta t-caption">{meta}</span>}
        {goal && <span className="ws-proj__goal t-caption">{goal}</span>}
      </a>
    </li>
  );
}

/** 조용한 것: 이름만(ink-3). 누름 칸 44px */
function QuietLine({ p, current }: { p: ProjectView; current: boolean }) {
  return (
    <li className="ws-quiet__item">
      <a className="ws-quiet__name t-ui" href={projectHash(p.id)} aria-current={current ? "page" : undefined}>
        {p.name}
      </a>
    </li>
  );
}

export interface ListViewProps {
  board: ProjectBoard | null;
  now: number;
  goals?: GoalBrief[] | null;
  current?: string | null;
  onCreate?: () => void;
  /** 보관함 되살리기 */
  onUnarchive?: (id: string) => void;
}

/** 작업실 목록(그리기만) */
export function ProjectListView({ board, now, goals = null, current = null, onCreate, onUnarchive }: ListViewProps) {
  const [vault, setVault] = useState(false);
  const g = groupProjects(board, now);
  const archived = (board?.archived ?? []).filter((p) => !!p.archivedAt);
  const total = g.mine.length + g.moving.length + g.quiet.length;
  const turns = g.mine.reduce((n, p) => n + p.myTurn, 0);
  const foot = (
    <WordLinks
      className="ws-list__foot"
      items={[
        { label: "모든 세션", href: "#/workshop/sessions" },
        { label: "맡긴 일", href: "#/workshop/aside" },
        ...(archived.length ? [{ label: vault ? "보관함 접기" : `보관함 ${archived.length}`, onClick: () => setVault((v) => !v), ...(vault ? { current: true } : {}) }] : []),
        ...(onCreate ? [{ label: "+ 프로젝트", onClick: onCreate }] : []),
      ]}
    />
  );
  return (
    <div className="ws-list" data-ready={board ? "1" : "0"}>
      <header className="ws-list__head">
        <div className="ws-list__top">
          <p className="t-label ws-list__eyebrow">{board && total ? `프로젝트 ${total}` : "프로젝트"}</p>
          {onCreate && <WordLink label="+ 새 프로젝트" onClick={onCreate} />}
        </div>
        <h1 className="t-display ws-list__title">작업실</h1>
      </header>
      {!board ? null : !total ? (
        <EmptyLine
          big
          sentence="아직 벌인 일이 없어요."
          sub="저장소에서 세션을 띄우면 저절로 생겨요."
          {...(onCreate ? { action: <WordLink label="새 프로젝트 만들기" onClick={onCreate} /> } : {})}
          examples={["오토야, 이사 준비 프로젝트 만들어"]}
          onExample={(t) => fillLine(t)}
        />
      ) : (
        <>
          {g.mine.length > 0 && (
            <section className="ws-group ws-group--mine" aria-labelledby="ws-g-mine">
              <h2 className="t-label ws-group__label ws-group__label--seal" id="ws-g-mine">
                내 차례 {turns}
              </h2>
              <ul className="ws-group__list">
                {g.mine.map((p) => (
                  <ProjectLine key={p.id} p={p} now={now} goals={goals} current={p.id === current} />
                ))}
              </ul>
            </section>
          )}
          {g.moving.length > 0 && (
            <section className="ws-group" aria-labelledby="ws-g-moving">
              <h2 className="t-label ws-group__label" id="ws-g-moving">
                움직이는 것
              </h2>
              <ul className="ws-group__list">
                {g.moving.map((p) => (
                  <ProjectLine key={p.id} p={p} now={now} goals={goals} current={p.id === current} />
                ))}
              </ul>
            </section>
          )}
          {g.quiet.length > 0 && (
            <section className="ws-group ws-quiet" aria-labelledby="ws-g-quiet">
              <h2 className="t-label ws-group__label" id="ws-g-quiet">
                조용한 것
              </h2>
              <ul className="ws-quiet__list">
                {g.quiet.map((p) => (
                  <QuietLine key={p.id} p={p} current={p.id === current} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {board && vault && archived.length > 0 && (
        <section className="ws-group ws-vault" aria-labelledby="ws-g-vault">
          <h2 className="t-label ws-group__label" id="ws-g-vault">
            보관함
          </h2>
          <ul className="ws-quiet__list">
            {archived.map((p) => (
              <li key={p.id} className="ws-vault__item">
                <a className="ws-quiet__name t-ui" href={projectHash(p.id)}>
                  {p.name}
                </a>
                {onUnarchive && <WordLink label="되살리기" onClick={() => onUnarchive(p.id)} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      {board && foot}
    </div>
  );
}

/** 목록(자료 읽기 + 그리기). 목표 이름은 따로 읽는다(못 읽으면 태그 줄 없이) */
export function ProjectList({ board, now, current = null, onCreate, onReload, onError }: { board: ProjectBoard | null; now: number; current?: string | null; onCreate?: () => void; onReload?: () => void; onError?: (e: unknown) => void }) {
  const [goals, setGoals] = useState<GoalBrief[] | null>(null);
  useEffect(() => {
    let live = true;
    projectsApi.goals().then(
      (r) => live && setGoals(r.goals),
      () => live && setGoals([]),
    );
    return () => {
      live = false;
    };
  }, [board]);
  const unarchive = (id: string) =>
    void projectsApi.unarchive(id).then(
      () => onReload?.(),
      (e: unknown) => onError?.(e),
    );
  return <ProjectListView board={board} now={now} goals={goals} current={current} {...(onCreate ? { onCreate } : {})} onUnarchive={unarchive} />;
}

/** 새 프로젝트 시트의 폴더 고르기: 찾기 글이 경로·줄인 경로에 든 것, 최근 먼저, limit 개까지 */
export function folderChoices(folders: { path: string; recent: boolean }[] | null, q: string, limit = 6): { path: string; recent: boolean }[] {
  const needle = q.trim().toLowerCase();
  const hit = (folders ?? []).filter((f) => !needle || f.path.toLowerCase().includes(needle) || shortPath(f.path).toLowerCase().includes(needle));
  return [...hit.filter((f) => f.recent), ...hit.filter((f) => !f.recent)].slice(0, limit);
}

/** 폴더 이름(경로 끝 칸) — 이름 칸이 비었을 때 채운다 */
const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() ?? "";

/** 직접 만들기 시트: 이름 + (있으면) 저장소 폴더. 밑줄형 칸 둘과 주 단추 하나. 폴더는 맥이 아는 폴더 목록에서 고르거나 직접 쓴다 */
export function CreateProjectSheet({ open, hosts, onClose, onCreated, onError }: { open: boolean; hosts: CcHost[]; onClose: () => void; onCreated: (p: ProjectView) => void; onError: (e: unknown) => void }) {
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [folders, setFolders] = useState<{ path: string; recent: boolean }[] | null>(null);
  const on = host || hosts[0]?.name || "";
  useEffect(() => {
    if (!open || !on) return;
    let live = true;
    setFolders(null);
    api.ccFolders(on).then(
      (r) => live && setFolders(r.folders),
      () => live && setFolders([]),
    );
    return () => {
      live = false;
    };
  }, [open, on]);
  const picked = dir.trim();
  const choices = folderChoices(folders, folders?.some((f) => f.path === picked) ? "" : picked);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const repos = dir.trim() ? [{ host: on, path: dir.trim() }] : [];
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
    <Sheet open={open} onClose={onClose} eyebrow="작업실" title="새 프로젝트" detent="half">
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <Field label="이름" value={name} onChange={setName} serif autoFocus />
        <div>
          <Field label="저장소 폴더" value={dir} onChange={setDir} placeholder="찾기 또는 ~/Projects/…" note="없어도 돼요. 세션을 띄우면 저절로 붙어요." />
          {choices.length > 0 && (
            <ul className="tasks-folders ws-form__folders" aria-label="폴더 목록">
              {choices.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    className="tasks-folder"
                    aria-pressed={picked === f.path}
                    onClick={() => {
                      setDir(f.path);
                      if (!name.trim()) setName(baseName(f.path));
                    }}
                  >
                    <span className="tasks-folder__path">{shortPath(f.path)}</span>
                    {f.recent && <span className="tasks-folder__tag t-caption">최근</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {hosts.length > 1 && (
          <p className="ws-form__hosts" role="radiogroup" aria-label="어느 맥">
            {hosts.map((h, i) => (
              <Fragment key={h.name}>
                {i > 0 && <span aria-hidden="true"> · </span>}
                <WordLink label={h.name} current={on === h.name} onClick={() => setHost(h.name)} />
              </Fragment>
            ))}
          </p>
        )}
        <div className="ws-form__end">
          <Button type="submit" busy={busy} disabled={!name.trim()}>
            만들기
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** App 이 드는 보고판 자료(목록·찾기·시키기 이름 맞추기). signal 이 오르면 다시 읽는다 */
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
