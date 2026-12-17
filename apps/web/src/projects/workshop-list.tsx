// 작업실 목록 — docs/design.md §5.4 「목록」. #/workshop/projects(작업실 첫 화면, 자리 줄의 「작업실」을 한 번 더 누르면 여기).
// 지면 한 장: display 「작업실」 → 움직이는 것(최근 순) → 조용한 것(이름만, ink-3). 「내 차례」 묶음은 없앴다(O-30 — 판단이 헷갈림).
// 승인·질문 카드를 기다리는 세션이 있는 줄만 이름 앞 인주 점 + caption 「승인 기다림 N」(사실만).
// 프로젝트 줄 = 이름(title 명조) + 한 문장(「지금 상황」 첫 문장 → 진행 한 줄 → 요약 첫 줄, body ink-2, 두 줄 자름) + caption 「세션 2 · 도는 중 1 · 2시간 전」 + caption 목표 태그(「↑ 글 24편」).
// 머리 첫 줄 오른쪽에 낱말 「모든 세션 · + 새 프로젝트」(2026-12-10 · O-47 — 맨 아래에만 있어 사용자가 못 찾았다). 맨 아래 낱말 링크 「심부름 · 보관함 · + 프로젝트」.
// 승인 기다리는 세션이 있는 줄 아래 「승인 기다림 · 세션 이름 →」 한 줄(O-47, ask-row.tsx) — 누르면 그 세션. 보관함은 그 자리에서 펼친다(다른 화면으로 가지 않는다).
// 상자·알약·아이콘 없음. 자료 읽기는 ProjectList(훅), 그리기는 ProjectListView(시험이 그대로 그림).
import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { useRovingList } from "../shell/key-layer.tsx";
import { api, type CcHost, type DirsView } from "../api.ts";
import { shortPath } from "../sessions.tsx";
import { AskRow, askRowFace, useSessionTitle } from "./ask-row.tsx";
import { Button, EmptyLine, Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { fillLine } from "../shell/line-events.ts";
import { projectsApi, type GoalBrief, type ProjectBoard, type ProjectView } from "./projects-api.ts";
import { listOf, projectHash } from "./room-model.ts";
import { t as tt, useT } from "../i18n.ts";
import "../tasks.css";
import "./workshop.css";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** 「방금 · 12분 전 · 2시간 전 · 3일 전」 */
export function agoWord(at: number | null, now: number): string {
  if (!at) return "";
  const d = Math.max(0, now - at);
  if (d < 60_000) return tt("workshop.workshopListJustNow");
  if (d < HOUR) return tt("workshop.workshopListMinAgo", { n: Math.floor(d / 60_000) });
  if (d < DAY) return tt("workshop.workshopListHourAgo", { n: Math.floor(d / HOUR) });
  return tt("workshop.workshopListDayAgo", { n: Math.floor(d / DAY) });
}

export interface ProjectGroups {
  /** 24시간 안에 움직인 것(승인 기다림이 있으면 여기) */
  moving: ProjectView[];
  /** 24시간 넘게 조용한 것 + 30일 조용(이름만) */
  quiet: ProjectView[];
}

/** 목록 차례: 움직이는 것 → 조용한 것. 보관한 것은 빼고(보관함에서), 각 묶음 안은 최근 순 */
export function groupProjects(board: ProjectBoard | null, now: number): ProjectGroups {
  const { active, quiet } = listOf(board);
  const recent = (a: ProjectView, b: ProjectView) => (b.lastAt ?? 0) - (a.lastAt ?? 0);
  const live = (p: ProjectView) => p.approvals > 0 || p.counts.working > 0 || (p.lastAt !== null && now - p.lastAt <= DAY);
  return {
    moving: active.filter(live).sort(recent),
    quiet: [...active.filter((p) => !live(p)).sort(recent), ...quiet],
  };
}

/** 줄 아래 caption: 「세션 2 · 승인 기다림 1 · 도는 중 1 · 2시간 전」 */
export function projectMeta(p: ProjectView, now: number): string {
  const live = p.sessions.filter((s) => s.state !== "ended").length;
  return [live ? tt("workshop.workshopListSessions", { count: live }) : "", p.approvals ? tt("workshop.workshopListApprovals", { n: p.approvals }) : "", p.counts.working ? tt("workshop.workshopListRunning", { n: p.counts.working }) : "", agoWord(p.lastAt, now)].filter(Boolean).join(" · ");
}

/** 한 문장: 「지금 상황」 첫 문장(받아 둔 것) → 지금 하는 일 → 요약 첫 줄 */
export const projectLine = (p: ProjectView): string => p.brief?.trim() || p.doing?.trim() || p.summary?.lines[0]?.trim() || "";

/** 목표 태그 caption: 「↑ 기록 화면 시안 확정」(확인한 것만. OTTO 권함은 방에서 고른다) */
export function goalLine(p: ProjectView, goals: GoalBrief[] | null): string {
  if (!goals) return "";
  const by = new Map(goals.map((g) => [g.id, g.text]));
  const names = p.goalTags.filter((t) => !t.suggested).map((t) => by.get(t.goalId)).filter((x): x is string => !!x);
  return names.length ? `↑ ${names.join(" · ")}` : "";
}

function ProjectLine({ p, now, goals, current }: { p: ProjectView; now: number; goals: GoalBrief[] | null; current: boolean }) {
  const titleOf = useSessionTitle();
  const ask = p.approvals > 0 ? askRowFace(p.sessions, titleOf) : null;
  const line = projectLine(p);
  const meta = projectMeta(p, now);
  const goal = goalLine(p, goals);
  return (
    <li className={`ws-proj${p.approvals ? " ws-proj--ask" : ""}`} data-ask={p.approvals ? "1" : "0"}>
      <a className="ws-proj__in" href={projectHash(p.id)} aria-current={current ? "page" : undefined}>
        <span className="ws-proj__name t-title">
          {p.approvals > 0 && <span className="ws-seal-dot" aria-hidden="true" />}
          {p.name}
        </span>
        {line && <span className="ws-proj__line t-body">{line}</span>}
        {meta && <span className="ws-proj__meta t-caption">{meta}</span>}
        {goal && <span className="ws-proj__goal t-caption">{goal}</span>}
      </a>
      <AskRow face={ask} />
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
  const t = useT();
  const [vault, setVault] = useState(false);
  // J/K 프로젝트 줄(O-38)
  useRovingList(".ws-list", { items: "a.ws-proj__in, a.ws-quiet__name" });
  const g = groupProjects(board, now);
  const archived = (board?.archived ?? []).filter((p) => !!p.archivedAt);
  const total = g.moving.length + g.quiet.length;
  const foot = (
    <WordLinks
      className="ws-list__foot"
      items={[
        { label: t("workshop.workshopListErrands"), href: "#/errands" },
        ...(archived.length ? [{ label: vault ? t("workshop.workshopListVaultHide") : t("workshop.workshopListVaultN", { n: archived.length }), onClick: () => setVault((v) => !v), ...(vault ? { current: true } : {}) }] : []),
        ...(onCreate ? [{ label: t("workshop.workshopListAddProject"), onClick: onCreate }] : []),
      ]}
    />
  );
  return (
    <div className="ws-list" data-ready={board ? "1" : "0"}>
      <header className="ws-list__head">
        <div className="ws-list__top">
          <p className="t-label ws-list__eyebrow">{board && total ? t("workshop.workshopListProjectsN", { n: total }) : t("workshop.workshopListProjects")}</p>
          {/* 「모든 세션」은 머리로(O-47 — 맨 아래에만 있어 폰에서 스크롤 끝까지 가야 했다) */}
          <WordLinks className="ws-list__acts" items={[{ label: t("workshop.workshopListAllSessions"), href: "#/workshop/sessions" }, ...(onCreate ? [{ label: t("workshop.workshopListNewProjectLink"), onClick: onCreate }] : [])]} />
        </div>
        <h1 className="t-display ws-list__title">{t("workshop.workshopListTitle")}</h1>
      </header>
      {!board ? null : !total ? (
        <EmptyLine
          big
          sentence={t("workshop.workshopListEmpty")}
          sub={t("workshop.workshopListEmptySub")}
          {...(onCreate ? { action: <WordLink label={t("workshop.workshopListCreateLink")} onClick={onCreate} /> } : {})}
          examples={[t("workshop.workshopListExample")]}
          onExample={(x) => fillLine(x)}
        />
      ) : (
        <>
          {g.moving.length > 0 && (
            <section className="ws-group" aria-labelledby="ws-g-moving">
              <h2 className="t-label ws-group__label" id="ws-g-moving">
                {t("workshop.workshopListMoving")}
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
                {t("workshop.workshopListQuiet")}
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
            {t("workshop.workshopListVault")}
          </h2>
          <ul className="ws-quiet__list">
            {archived.map((p) => (
              <li key={p.id} className="ws-vault__item">
                <a className="ws-quiet__name t-ui" href={projectHash(p.id)}>
                  {p.name}
                </a>
                {onUnarchive && <WordLink label={t("workshop.workshopListRestore")} onClick={() => onUnarchive(p.id)} />}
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

/** 둘러보기 첫 폴더: 칸에 쓴 경로가 있으면 거기, 없으면 ~/Projects */
export const browseStart = (dir: string) => (/^(\/|~(\/|$))/.test(dir.trim()) ? dir.trim() : "~/Projects");

/**
 * 맥 폴더 둘러보기(2026-12-17 사용자 「경로 탐색기를 UI 에 보여주고 새 경로 추가도」): 홈 아래만(relay 가 지킴), 숨긴 폴더는 안 보임.
 * 폴더를 누르면 들어가고, 「이 폴더 고르기」로 칸에 넣고, 「새 폴더」는 지금 폴더 안에 하나 만들어 그것을 고른다.
 */
export function FolderBrowser({ host, start, onPick }: { host: string; start: string; onPick: (path: string) => void }) {
  const t = useT();
  const [cur, setCur] = useState<DirsView | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const go = useCallback(
    (p: string, fallback?: string) => {
      setErr(null);
      api.ccDirs(host, p).then(setCur, (e: unknown) => (fallback !== undefined ? go(fallback) : setErr(msg(e))));
    },
    [host],
  );
  useEffect(() => go(start, "~"), [go, start]);
  const make = async () => {
    const n = newName.trim();
    if (!cur || !n || busy) return;
    setBusy(true);
    try {
      const r = await api.ccMakeDir(host, cur.path, n);
      setCur(r);
      setMaking(false);
      setNewName("");
      onPick(r.path);
    } catch (e) {
      setErr(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ws-browse" aria-label={t("workshop.workshopBrowseTitle")}>
      <p className="ws-browse__where">{cur ? shortPath(cur.path) : t("workshop.workshopBrowseLoading")}</p>
      {cur && (
        <WordLinks
          items={[
            ...(cur.parent ? [{ label: t("workshop.workshopBrowseUp"), onClick: () => go(cur.parent!) }] : []),
            { label: t("workshop.workshopBrowsePick"), onClick: () => onPick(cur.path) },
            { label: t("workshop.workshopBrowseNew"), onClick: () => setMaking((v) => !v) },
          ]}
        />
      )}
      {making && cur && (
        <div className="ws-browse__new">
          <Field label={t("workshop.workshopBrowseNewName")} value={newName} onChange={setNewName} autoFocus note={t("workshop.workshopBrowseNewNote", { path: shortPath(cur.path) })} />
          <Button type="button" busy={busy} disabled={!newName.trim()} onClick={() => void make()}>
            {t("workshop.workshopBrowseMake")}
          </Button>
        </div>
      )}
      {err && <p className="ws-browse__err t-caption">{err}</p>}
      {cur && (
        <ul className="tasks-folders ws-browse__list" aria-label={t("workshop.workshopListFolders")}>
          {cur.dirs.length === 0 && <li className="tasks-folders__none t-caption">{t("workshop.workshopBrowseEmpty")}</li>}
          {cur.dirs.map((d) => (
            <li key={d.name}>
              <button type="button" className="tasks-folder" onClick={() => go(`${cur.path.replace(/\/+$/, "")}/${d.name}`)}>
                <span className="tasks-folder__path">{d.name}/</span>
                {d.repo && <span className="tasks-folder__tag t-caption">{t("workshop.workshopBrowseRepo")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 직접 만들기 시트: 이름 + (있으면) 저장소 폴더. 밑줄형 칸 둘과 주 단추 하나. 폴더는 맥이 아는 폴더 목록에서 고르거나 직접 쓴다 */
export function CreateProjectSheet({ open, hosts, onClose, onCreated, onError }: { open: boolean; hosts: CcHost[]; onClose: () => void; onCreated: (p: ProjectView) => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [folders, setFolders] = useState<{ path: string; recent: boolean }[] | null>(null);
  const [browse, setBrowse] = useState(false);
  const on = host || hosts[0]?.name || "";
  useEffect(() => {
    if (!open) setBrowse(false);
  }, [open]);
  const pick = (p: string) => {
    setDir(p);
    if (!name.trim()) setName(baseName(p));
  };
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
      // ~ 로 쓴 경로는 그 맥의 홈으로 푼다(없는 폴더면 여기서 막힘)
      const raw = dir.trim();
      const path = raw.startsWith("~") ? (await api.ccDirs(on, raw)).path : raw;
      const repos = path ? [{ host: on, path }] : [];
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
    <Sheet open={open} onClose={onClose} eyebrow={t("workshop.workshopListEyebrow")} title={t("workshop.workshopListNewProject")} detent={browse ? "full" : "half"}>
      <form className="ws-form" onSubmit={(e) => void submit(e)}>
        <Field label={t("workshop.workshopListName")} value={name} onChange={setName} serif autoFocus />
        <div>
          <Field label={t("workshop.workshopListRepoFolder")} value={dir} onChange={setDir} placeholder={t("workshop.workshopListSearch")} note={t("workshop.workshopListRepoNote")} />
          <WordLinks items={[{ label: browse ? t("workshop.workshopBrowseClose") : t("workshop.workshopBrowseOpen"), onClick: () => setBrowse((v) => !v) }]} />
          {browse && on && <FolderBrowser host={on} start={browseStart(dir)} onPick={pick} />}
          {!browse && choices.length > 0 && (
            <ul className="tasks-folders ws-form__folders" aria-label={t("workshop.workshopListFolders")}>
              {choices.map((f) => (
                <li key={f.path}>
                  <button
                    type="button"
                    className="tasks-folder"
                    aria-pressed={picked === f.path}
                    onClick={() => pick(f.path)}
                  >
                    <span className="tasks-folder__path">{shortPath(f.path)}</span>
                    {f.recent && <span className="tasks-folder__tag t-caption">{t("workshop.workshopListRecent")}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {hosts.length > 1 && (
          <p className="ws-form__hosts" role="radiogroup" aria-label={t("workshop.workshopListWhichMac")}>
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
            {t("workshop.workshopListCreate")}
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
