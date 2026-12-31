// 작업실 목록 — docs/design.md §5.4 「목록」. #/workshop/projects(작업실 첫 화면, 자리 줄의 「작업실」을 한 번 더 누르면 여기).
// 지면 한 장: display 「작업실」 → 움직이는 것(최근 순) → 조용한 것(이름만, ink-3). 「내 차례」 묶음은 없앴다(O-30 — 판단이 헷갈림).
// 질문·승인 카드를 기다리는 세션이 있는 줄만 강조(asking.tsx — 인주 물 + 왼쪽 인주 괘 + 이름 옆 「질문」·「승인」, O-68) + caption 「승인 기다림 N」(사실만).
// 프로젝트 줄 = 이름(title 명조) + 한 문장(「지금 상황」 첫 문장 → 진행 한 줄 → 요약 첫 줄, body ink-2, 두 줄 자름) + caption 「세션 2 · 도는 중 1 · 2시간 전」 + caption 목표 태그(「↑ 글 24편」).
// 머리 첫 줄 오른쪽에 낱말 「모든 세션 · + 새 프로젝트」(2026-12-10 · O-47 — 맨 아래에만 있어 사용자가 못 찾았다). 맨 아래 낱말 링크 「심부름 · 보관함 · + 프로젝트」.
// 승인 기다리는 세션이 있는 줄 아래 「승인 기다림 · 세션 이름 →」 한 줄(O-47, ask-row.tsx) — 누르면 그 세션. 보관함은 그 자리에서 펼친다(다른 화면으로 가지 않는다).
// 상자·알약·아이콘 없음. 자료 읽기는 ProjectList(훅), 그리기는 ProjectListView(시험이 그대로 그림).
import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { useRovingList } from "../shell/key-layer.tsx";
import type { CcHost } from "../api.ts";
import { baseName, FolderPick, fullPath } from "./folder-pick.tsx";
import { AskRow, askRowFace, ownName, useSessionTitle } from "./ask-row.tsx";
import { RunMark, runHl, useRunning } from "../running.tsx";
import { AskMark, askHl, useAsking } from "../asking.tsx";
import { sessionHash, WORKSHOP_MACHINES_HASH } from "../nav.ts";
import { Button, EmptyLine, Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { fillLine } from "../shell/line-events.ts";
import { projectsApi, type GoalBrief, type ProjectBoard, type ProjectView } from "./projects-api.ts";
import { listOf, manyDevices, projectHash } from "./room-model.ts";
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
export function groupProjects(board: ProjectBoard | null, now: number, asking: (p: ProjectView) => boolean = () => false): ProjectGroups {
  const { active, quiet } = listOf(board);
  const recent = (a: ProjectView, b: ProjectView) => (b.lastAt ?? 0) - (a.lastAt ?? 0);
  const live = (p: ProjectView) => p.approvals > 0 || asking(p) || p.counts.working > 0 || (p.lastAt !== null && now - p.lastAt <= DAY);
  return {
    moving: [...active, ...quiet.filter(asking)].filter(live).sort(recent),
    quiet: [...active.filter((p) => !live(p)).sort(recent), ...quiet.filter((p) => !asking(p))],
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

/** 차례를 바꾸지 않고 이어진 것끼리 나눈다: 카드로 서는 것(alone)은 하나씩, 나머지는 이어진 만큼 한 판 */
export function plates<T>(items: T[], alone: (x: T) => boolean): T[][] {
  const out: T[][] = [];
  let open = false;
  for (const x of items) {
    const one = alone(x);
    if (!one && open) out[out.length - 1]!.push(x);
    else out.push([x]);
    open = !one;
  }
  return out;
}

/** 카드에 세우는 세션 수(넓은 화면) */
export const CARD_SESSIONS = 4;

/** 카드에 세울 세션: 기다리는 것 → 도는 것 → 나머지. 끝난 것은 뺀다(순수) */
export function cardSessions<T extends { state: string }>(all: readonly T[], asks: (s: T) => boolean, runs: (s: T) => boolean): T[] {
  const rank = (s: T) => (asks(s) ? 0 : runs(s) ? 1 : 2);
  return all.filter((s) => s.state !== "ended" || asks(s)).sort((a, b) => rank(a) - rank(b));
}

/** 넓은 화면(O-107)의 프로젝트 카드 안 세션 줄들 — 누르면 그 세션. 좁은 화면은 CSS 가 숨기고 기다림 한 줄(AskRow)만 */
function CardSessions({ p }: { p: ProjectView }) {
  const t = useT();
  const titleOf = useSessionTitle();
  const asks = useAsking();
  const runs = useRunning();
  const all = cardSessions(p.sessions, (s) => !!asks.of(s), runs.of);
  if (!all.length) return null;
  const many = manyDevices(p);
  return (
    <ul className="ws-proj__sessions">
      {all.slice(0, CARD_SESSIONS).map((s) => {
        const ask = asks.of(s);
        return (
          <li key={`${s.host}/${s.sessionId}`}>
            <a className="ws-proj__session t-ui" href={sessionHash(s.host, s.sessionId)}>
              <span className="ws-proj__session-name">{titleOf(s) || ownName(s.name)}</span>
              {many && <span className="ws-proj__session-at t-caption">{s.host}</span>}
              {ask ? <AskMark kind={ask} /> : runs.of(s) ? <RunMark /> : null}
            </a>
          </li>
        );
      })}
      {all.length > CARD_SESSIONS && <li className="ws-proj__more t-caption">{t("workshop.askRowMore", { n: all.length - CARD_SESSIONS })}</li>}
    </ul>
  );
}

function ProjectLine({ p, now, goals, current }: { p: ProjectView; now: number; goals: GoalBrief[] | null; current: boolean }) {
  const titleOf = useSessionTitle();
  const asks = useAsking();
  // 질문·승인 카드를 기다리는 세션이 있는 줄(O-68): 줄 강조 + 이름 옆 낱말 표 + 아래 한 줄
  const asking = asks.many(p.sessions);
  const ask = asking ? askRowFace(p.sessions, titleOf, asks.of) : null;
  const line = projectLine(p);
  // 도는 세션이 있는 줄(O-78): 이름 옆 고리 + 수. 아래 caption 에서는 같은 말을 되풀이하지 않는다
  const running = useRunning().count(p.sessions);
  const meta = projectMeta({ ...p, approvals: asking ? 0 : p.approvals, counts: { ...p.counts, working: 0 } }, now);
  const goal = goalLine(p, goals);
  return (
    <li className={`ws-proj${asking ? " ws-proj--ask" : ""}${askHl(asking)}${runHl(!asking && running > 0)}`} data-ask={asking ? "1" : "0"}>
      <a className="ws-proj__in" href={projectHash(p.id)} aria-current={current ? "page" : undefined}>
        <span className={`ws-proj__name ${asking ? "t-lead" : "t-body-strong"}`}>{p.name}</span>
        <span className="ws-proj__side">
          <AskMark kind={asking} n={p.approvals} />
          <RunMark n={running} />
          {!asking && meta && <span className="ws-proj__meta t-caption">{meta}</span>}
        </span>
        {line && <span className="ws-proj__line t-ui">{line}</span>}
        {asking && meta && <span className="ws-proj__meta ws-proj__meta--under t-caption">{meta}</span>}
        {goal && <span className="ws-proj__goal t-caption">{goal}</span>}
      </a>
      <AskRow face={ask} />
      <CardSessions p={p} />
    </li>
  );
}

/** 조용한 것: 이름만(ink-3). 누름 칸 44px. 넓은 화면은 한 문장과 언제 움직였는지도(O-107) */
function QuietLine({ p, now, current }: { p: ProjectView; now: number; current: boolean }) {
  const line = projectLine(p);
  const ago = agoWord(p.lastAt, now);
  return (
    <li className="ws-quiet__item">
      <a className="ws-quiet__name t-ui" href={projectHash(p.id)} aria-current={current ? "page" : undefined}>
        <span className="ws-quiet__word">{p.name}</span>
        {ago && <span className="ws-quiet__more ws-quiet__ago t-caption">{ago}</span>}
        {line && <span className="ws-quiet__more ws-quiet__line t-caption">{line}</span>}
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
  const asks = useAsking();
  // 30일 조용한 프로젝트라도 지금 질문·승인 카드를 기다리면 움직이는 쪽으로(O-68)
  const g = groupProjects(board, now, (p) => !!asks.many(p.sessions));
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
          <WordLinks className="ws-list__acts" items={[{ label: t("workshop.workshopListAllSessions"), href: "#/workshop/sessions" }, { label: t("workshop.mcTitle"), href: WORKSHOP_MACHINES_HASH }, ...(onCreate ? [{ label: t("workshop.workshopListNewProjectLink"), onClick: onCreate }] : [])]} />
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
            <section className="ws-group ws-moving" aria-labelledby="ws-g-moving">
              <h2 className="t-label ws-group__label" id="ws-g-moving">
                {t("workshop.workshopListMoving")}
              </h2>
              {/* 기다리는 줄은 저마다 카드, 이어진 조용한 줄은 한 판(O-93). 차례는 최근 순 그대로 */}
              <div className="ws-moving__grid">
              {plates(g.moving, (p) => !!asks.many(p.sessions)).map((run) => (
                <ul key={run[0]!.id} className={`ws-group__list${asks.many(run[0]!.sessions) ? "" : " d-plate"}`}>
                  {run.map((p) => (
                    <ProjectLine key={p.id} p={p} now={now} goals={goals} current={p.id === current} />
                  ))}
                </ul>
              ))}
              </div>
            </section>
          )}
          {g.quiet.length > 0 && (
            <section className="ws-group ws-quiet" aria-labelledby="ws-g-quiet">
              <h2 className="t-label ws-group__label" id="ws-g-quiet">
                {t("workshop.workshopListQuiet")}
              </h2>
              <ul className="ws-quiet__list">
                {g.quiet.map((p) => (
                  <QuietLine key={p.id} p={p} now={now} current={p.id === current} />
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

/** 직접 만들기 시트: 이름 + (있으면) 저장소 폴더. 폴더는 맥이 아는 폴더 목록에서 고르거나 직접 쓴다. 만든 뒤에는 방의 「수정」으로 고친다(edit-project.tsx) */
export function CreateProjectSheet({ open, hosts, onClose, onCreated, onError }: { open: boolean; hosts: CcHost[]; onClose: () => void; onCreated: (p: ProjectView) => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [dir, setDir] = useState("");
  const [busy, setBusy] = useState(false);
  const [browse, setBrowse] = useState(false);
  const on = host || hosts[0]?.name || "";
  useEffect(() => {
    if (!open) setBrowse(false);
  }, [open]);
  const pick = (p: string) => {
    setDir(p);
    if (!name.trim()) setName(baseName(p));
  };
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const path = await fullPath(on, dir);
      const p = await projectsApi.create(name.trim(), path ? [{ host: on, path }] : []);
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
        <FolderPick active={open} hosts={hosts} host={on} onHost={setHost} dir={dir} onDir={setDir} onPick={pick} browse={browse} onBrowse={setBrowse} note={t("workshop.workshopListRepoNote")} />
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
