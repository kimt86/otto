// 심부름(O-31) — 아래 자리 「심부름」(#/errands). Aside 에게 웹 일을 시키고, 일은 뒤에서 돌고, 확인할 것만 나에게 돌아온다.
// 모양(docs/design.md §5.8): 지면 맨 위가 곧 입력 — 눈썹 label 「심부름 · Aside 가 대신」 아래 명조 display 크기 밑줄 입력 「무엇을 시킬까요?」
//   (글이 없으면 마이크, 있으면 인주 ↑ · PC 는 Enter 로 보냄). 맨 앞 「#프로젝트 」 꼬리표는 그 프로젝트에 묶는다(OTTO 줄 시키기와 같은 규칙).
//   아래 caption 한 줄 = 누구에게(프로필) · 낱말 「자세히」(#/errands/new — 프로필·프로젝트 고르기).
//   → 장 「확인 필요 n」(인주 label, Aside 가 묻거나 실패) → 장 「하는 중」(숨쉬는 점 + Aside 의 지금 한 줄) → 장 「끝남」(결과 한 줄) → 장 「대본」.
//   묶음 안은 최근 것 먼저. 「내 차례」 판단 없음(O-30) — 묶음은 core 사실(tasks/errand.ts).
//   비었으면 명조 한 문장 + 예시 셋(누르면 입력칸에 채움, 보내지 않음).
// O-45(2026-12-14): 맨 위 낱말 줄(LensRail)이 프로필 — 고른 프로필에게 시키고, 아래 목록·루틴·대본도 그 프로필 것만(기본 화면). 맨 끝 「모두」는 거르지 않는다
//   (이때 시키는 곳은 마지막에 고른 프로필). 다른 프로필에 확인 필요가 있으면 그 이름 위 인주 점. 장 「고정」이 맨 위, 「루틴」(Aside 가 정해진 때 저절로 하는 일)은 끝남 위에 늘.
//   줄 오른쪽 ⋯ → 고정하기 · 이름 바꾸기.
// 줄을 누르면 그 심부름 대화(tasks-view TaskChatView — 결과 한 줄이 위, 아래 이어 말하기·답하기 입력).
import { useEffect, useRef, useState } from "react";
import { useKeyAction, useRovingList } from "./shell/key-layer.tsx";
import { api, type AsideRoutine, type TaskChat } from "./api.ts";
import { DictateButton } from "./dictate-button.tsx";
import { useDraft } from "./drafts.ts";
import { ago } from "./sessions.tsx";
import { useT } from "./i18n.ts";
import { CHECK_WORD, errandExamples, errandGroups, errandLine, errandState, errandTag, GROUP_WORD, routineTime, routineWhen, splitPinned, type ErrandGroup } from "./errands-model.ts";
import { ofProfile, profileName } from "./tasks-model.ts";
import { TASKS_NEW_HASH, taskChatHash, taskScriptHash, tasksRoute } from "./tasks-nav.ts";
import { chooseProfile, coarse, ErrandTools, StateText, TaskChatView, TaskNew, TaskScriptView, TASK_WORD, useAsideTarget, useGrow, useSync, type TaskListData } from "./tasks-view.tsx";
import { Chapter, EmptyLine, Icon, LensRail, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
import { AutoList, AutoPage, useAutomations } from "./errands-auto.tsx";
import "./tasks.css";
import "./projects/workshop.css";
import "./errands.css";

/**
 * 자리 숫자·목차 단 한 줄·찾기용 가벼운 읽기(GET /api/aside/errands — Aside 를 부르지 않는다). signal 이 오르면(tasks.*) 다시.
 * 못 읽으면(옛 core·로그인 전) null — 숫자 없음.
 */
export function useErrands(signal: number): { check: number; running: number; errands: TaskChat[] } | null {
  const [v, setV] = useState<{ check: number; running: number; errands: TaskChat[] } | null>(null);
  useEffect(() => {
    let live = true;
    api
      .errands()
      .then((r) => live && setV(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [signal]);
  return v;
}

/** 끝남 장에 처음 보일 줄 수(나머지는 「n개 더」) */
export const DONE_ROWS = 8;
/** 입력 글 보관 열쇠(새로 맡기기 #/errands/new 와 같은 글) */
export const ERRAND_DRAFT = "tasks:new";
export const ERRAND_INPUT_ID = "errand-what";

const join = (xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(" · ");

type ProjectRef = { id: string; name: string; archivedAt: string | null };

/** 프로필 낱말 줄의 「모두」 */
const ALL = "all";
/** 「모두」를 보던 중인지 — 대화에 다녀와도 그대로, 앱을 새로 열면 프로필별(기본 화면) */
let allOpen = false;

/** 루틴 한 줄: 이름 + (쉬는 중·도는 중), 때 · 다음, 지난번 결과. 만든 대화가 OTTO 에 있으면 그리로 */
function RoutineRow({ r, now, who }: { r: AsideRoutine; now: number; who: string }) {
  const t = useT();
  const inner = (
    <>
      <span className="tasks-line__top">
        <span className="tasks-line__title t-body-strong">{r.name}</span>
        {r.last?.running ? <StateText state="running" /> : r.paused ? <StateText state="stopped">{t("errands.resting")}</StateText> : null}
      </span>
      <span className="errand__line t-body">{routineWhen(r, now) || t("errands.whenUnknown")}</span>
      <span className="tasks-line__last t-caption">
        {join([who, r.last ? t(r.last.running ? "errands.lastStarted" : "errands.lastRan", { when: routineTime(r.last.at, now) }) : t("errands.neverRan"), r.last?.result])}
      </span>
    </>
  );
  return (
    <li className="tasks-line errand-routine">
      {r.chatId ? (
        <a className="tasks-line__in" href={taskChatHash(r.chatId)} title={t("errands.routineChat")}>
          {inner}
        </a>
      ) : (
        <div className="tasks-line__in">{inner}</div>
      )}
    </li>
  );
}

/** 줄 하나: 제목 + 상태 낱말, 아래 한 줄(물음 · 지금 한 줄 · 결과) + caption(프로필 · 프로젝트 · 언제) */
function ErrandRow({ c, now, who, project, onChanged, onError }: { c: TaskChat; now: number; who: string; project: string; onChanged: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const state = errandState(c);
  const g: ErrandGroup = state === "stopped" ? "done" : state;
  const word = state === "check" && c.why ? `${CHECK_WORD[c.why]}` : c.settled ? t("errands.seen") : state === "stopped" ? TASK_WORD.stopped : undefined;
  return (
    <li className={`tasks-line errand errand--${g}`} data-state={state}>
      <a className="tasks-line__in" href={taskChatHash(c.id)}>
        <span className="tasks-line__top">
          <span className="tasks-line__title t-body-strong">{c.title}</span>
          {g === "check" ? <StateText state="check">{word}</StateText> : word ? <StateText state="done">{word}</StateText> : null}
        </span>
        <span className={`errand__line t-body${g === "check" ? " errand__line--check" : ""}`}>
          {g === "running" && <span className="tasks-state__pulse tasks-line__pulse" aria-hidden="true" />}
          {errandLine(c)}
        </span>
        <span className="tasks-line__last t-caption">{join([who, project, ago(g === "running" ? (c.turnAt ?? c.updatedAt) : c.updatedAt, now)])}</span>
      </a>
      <button type="button" className="errand__more" aria-label={t("errands.rowTools", { title: c.title })} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="more" size={20} />
      </button>
      {open && <ErrandTools chat={c} onChanged={onChanged} onError={onError} onDone={() => setOpen(false)} />}
    </li>
  );
}

/** 맨 위 입력: 명조 밑줄 한 칸 + 마이크/보내기. 맨 앞 #프로젝트 는 묶기 */
function ErrandInput({
  text,
  setText,
  area,
  list,
  projects,
  onSent,
  onError,
}: {
  text: string;
  setText: (s: string) => void;
  area: React.RefObject<HTMLTextAreaElement | null>;
  list: TaskListData | null;
  projects: ProjectRef[];
  onSent: () => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  useGrow(area, text, 6);
  const [busy, setBusy] = useState(false);
  const { target, shown, p } = useAsideTarget(list);
  const cur = p?.profiles.find((x) => x.account === target) ?? null;
  const closed = !!cur && !cur.connected;
  const available = list?.available ?? true;
  const blocked = !available || closed || (!target && !!p);
  const tag = errandTag(text, projects);
  const who = cur ? profileName(cur, shown).name : "";
  const send = () => {
    const body = text.trim();
    if (!body || busy || blocked) return;
    setBusy(true);
    api
      .taskStart(tag ? tag.body : body, target, tag ? tag.projectId : null)
      .then(() => {
        // 보낸 뒤 목록에 그대로 머문다(일은 뒤에서 돈다 — 줄의 「하는 중」이 바로 보임)
        setText("");
        onSent();
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };
  const note = !available
    ? t("errands.noteUnavailable")
    : closed
      ? t("errands.noteClosed", { who })
      : tag
        ? t("errands.noteTag", { name: tag.name })
        : who
          ? t("errands.noteWho", { who })
          : t("errands.noteHint");
  return (
    <form
      className="errand-ask"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label className="d-sr" htmlFor={ERRAND_INPUT_ID}>
        {t("errands.askLabel")}
      </label>
      <div className="errand-ask__what">
        <textarea
          id={ERRAND_INPUT_ID}
          ref={area}
          className="errand-ask__input"
          rows={1}
          value={text}
          placeholder={t("errands.askPlaceholder")}
          disabled={busy}
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !coarse()) {
              e.preventDefault();
              send();
            }
          }}
        />
        {text.trim() ? (
          <button type="submit" className="tasks-say__send errand-ask__send" aria-label={who ? t("errands.sendTo", { who }) : t("errands.sendPlain")} disabled={busy || blocked}>
            <Icon name="send" size={18} />
          </button>
        ) : (
          <DictateButton target={() => area.current} className="errand-ask__mic" disabled={busy} />
        )}
      </div>
      <p className={`t-caption errand-ask__note${!available || closed ? " t-seal" : ""}`}>
        {note} <WordLink label={t("errands.detail")} ariaLabel={t("errands.detailLabel")} href={TASKS_NEW_HASH} />
      </p>
    </form>
  );
}

/** 심부름 첫 화면 */
export function ErrandsHome({
  data,
  now,
  projects = [],
  signal = 0,
  onReload,
  onError,
}: {
  data: TaskListData | null;
  now: number;
  projects?: ProjectRef[];
  /** 자동화(O-116) 줄을 다시 읽을 때 오른다 */
  signal?: number;
  onReload: () => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const [more, setMore] = useState(false);
  const [autos] = useAutomations(signal);
  const [text, setText] = useDraft(ERRAND_DRAFT);
  const area = useRef<HTMLTextAreaElement>(null);
  // J/K 심부름 줄 · N 맡기기 칸(O-38)
  useRovingList(".errands", { items: "a.tasks-line__in" });
  useKeyAction("new", () => area.current?.focus());
  const sync = useSync(onReload);
  const p = data?.profiles ?? null;
  const { target, shown } = useAsideTarget(data);
  const [all, setAllState] = useState(allOpen);
  const setAll = (v: boolean) => {
    allOpen = v;
    setAllState(v);
  };
  // 프로필이 하나뿐이거나 못 읽었으면 거르지 않는다(낱말 줄도 없음)
  const rail = shown.length > 1 && !!target;
  const mine = rail && !all ? target : null;
  const def = p?.defaultAccount ?? null;
  const chats = ofProfile(data?.chats ?? [], mine, def);
  const scripts = ofProfile(data?.scripts ?? [], mine, def);
  const routines = ofProfile(data?.routines ?? [], mine, def);
  const checks = new Set((data?.chats ?? []).filter((c) => errandState(c) === "check").map((c) => c.account ?? def));
  const pickLens = (id: string) => {
    setMore(false);
    setAll(id === ALL);
    if (id !== ALL) chooseProfile(id);
  };
  // 걸러 보는 중엔 줄마다 프로필 이름을 되풀이하지 않는다
  const many = !mine && (p?.profiles.length ?? 0) > 1;
  const whoOf = (account: string | null) => {
    if (!p || !many) return "";
    const x = p.profiles.find((y) => y.account === (account ?? p.defaultAccount));
    return x ? profileName(x, p.profiles).name : "";
  };
  const projName = (id: string | null) => (id ? (projects.find((x) => x.id === id)?.name ?? "") : "");
  const { pinned, rest } = splitPinned(chats);
  const g = data ? errandGroups(rest) : null;
  const empty = !!data && chats.length === 0 && scripts.length === 0 && routines.length === 0 && !autos;
  const mineName = mine ? profileName(shown.find((x) => x.account === mine)!, shown).name : "";
  const done = g ? (more ? g.done : g.done.slice(0, DONE_ROWS)) : [];
  // 넓은 화면의 짜임(O-105 · O-107): 루틴이 있으면 오른쪽에 루틴, 없으면 지금 볼 것 | 지난 것, 한쪽뿐이면 줄을 둘씩
  const hasNow = !!g && (pinned.length > 0 || g.check.length > 0 || g.running.length > 0);
  const hasPast = !!g && (g.done.length > 0 || scripts.length > 0);
  const links: WordLinkProps[] = data?.available ? [sync] : [];
  const rows = (list: TaskChat[]) => (
    <ul className="tasks-lines">
      {list.map((c) => (
        <ErrandRow key={c.id} c={c} now={now} who={whoOf(c.account)} project={projName(c.projectId)} onChanged={onReload} onError={onError} />
      ))}
    </ul>
  );
  // 예시를 누르면 입력칸에 채우고 초점만(보내지 않는다)
  const fill = (x: string) => {
    setText(x);
    area.current?.focus();
  };
  return (
    <article className="ws-page tasks errands" aria-label={t("errands.pageLabel")}>
      <div className={`errands-cols${routines.length > 0 || autos ? " errands-cols--two" : hasNow && hasPast ? " errands-cols--halves" : " errands-cols--one"}`}>
        <header className="errands-head">
          <p className="t-label errands-head__eyebrow">{t("errands.eyebrow")}</p>
          {rail && (
            <LensRail
              label={t("errands.railLabel")}
              items={[
                ...shown.map((x) => {
                  const n = profileName(x, shown);
                  return { id: x.account, label: join([n.name, n.handle]), dot: checks.has(x.account) && x.account !== mine };
                }),
                { id: ALL, label: t("errands.all") },
              ]}
              value={mine ?? ALL}
              onChange={pickLens}
            />
          )}
          <ErrandInput text={text} setText={setText} area={area} list={data} projects={projects} onSent={onReload} onError={onError} />
        </header>
        {!data || !g ? (
          <div className="tasks-wait" aria-busy="true" aria-label={t("errands.reading")} />
        ) : empty ? (
          <EmptyLine sentence={mineName ? t("errands.emptyMine", { who: mineName }) : t("errands.empty")} sub={t("errands.emptySub")} examples={errandExamples()} onExample={fill} />
        ) : (
          <>
            {hasNow && (
            <div className="tasks-chapters errands-now">
            {pinned.length > 0 && (
              <Chapter small title={t("errands.pinned")} className="tasks-ch">
                {rows(pinned)}
              </Chapter>
            )}
            {g.check.length > 0 && (
              <Chapter id="errands-check" small title={`${GROUP_WORD.check} ${g.check.length}`} className="tasks-ch tasks-ch--check">
                {rows(g.check)}
              </Chapter>
            )}
            {g.running.length > 0 && (
              <Chapter small title={`${GROUP_WORD.running} ${g.running.length}`} className="tasks-ch errands-ch--running">
                {rows(g.running)}
              </Chapter>
            )}
            </div>
            )}
            {(routines.length > 0 || autos) && (
              <div className="tasks-chapters errands-side">
              {autos && (
                <Chapter small title={t("errands.auto")} className="tasks-ch">
                  <AutoList data={autos} />
                </Chapter>
              )}
              {routines.length > 0 && (
              <Chapter small title={t("errands.routines")} meta={t("errands.routinesMeta")} className="tasks-ch">
                <ul className="tasks-lines">
                  {routines.map((r) => (
                    <RoutineRow key={r.id} r={r} now={now} who={whoOf(r.account)} />
                  ))}
                </ul>
              </Chapter>
              )}
              </div>
            )}
            {hasPast && (
            <div className="tasks-chapters errands-past">
            {g.done.length > 0 && (
              <Chapter small title={GROUP_WORD.done} className="tasks-ch">
                {rows(done)}
                {g.done.length > done.length && (
                  <p className="tasks-group__more">
                    <WordLink label={t("errands.moreCount", { count: g.done.length - done.length })} onClick={() => setMore(true)} />
                  </p>
                )}
              </Chapter>
            )}
            {scripts.length > 0 && (
              <Chapter small title={t("errands.scripts")} meta={t("errands.scriptsMeta")} className="tasks-ch">
                <ul className="tasks-lines">
                  {scripts.map((s) => (
                    <li key={s.id} className="tasks-line">
                      <a className="tasks-line__in" href={taskScriptHash(s.id)}>
                        <span className="tasks-line__top">
                          <span className="tasks-line__title t-body-strong">{s.name}</span>
                          {s.lastRun?.status === "running" ? <StateText state="running" /> : s.lastRun?.status === "failed" ? <StateText state="check" /> : null}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </Chapter>
            )}
            </div>
            )}
          </>
        )}
        {links.length > 0 && <WordLinks className="errands-foot" items={links} />}
      </div>
    </article>
  );
}

/** 심부름 자리: 첫 화면 · 대화 · 대본 · 자세히 맡기기(프로필·프로젝트 고르기) */
export function ErrandsSpace({
  path,
  list,
  signal,
  now,
  projects,
  onListChanged,
  onError,
}: {
  path: string[];
  list: TaskListData | null;
  signal: number;
  now: number;
  projects?: ProjectRef[];
  onListChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const route = tasksRoute(path);
  const available = list?.available ?? true;
  const profiles = list?.profiles ?? null;
  // 대화를 보는 동안 목록도 새로(돌아오면 바로 맞는 묶음)
  const reload = useRef(onListChanged);
  reload.current = onListChanged;
  useEffect(() => {
    if (route.chat) reload.current();
  }, [route.chat]);
  if (route.chat) return <TaskChatView key={route.chat} id={route.chat} signal={signal} now={now} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  if (route.script !== undefined)
    return <TaskScriptView key={route.script} id={route.script} signal={signal} now={now} available={available} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  if (route.auto) return <AutoPage id={route.auto} signal={signal} now={now} onError={onError} />;
  if (route.fresh) return <TaskNew available={available} list={list} now={now} onError={onError} />;
  return <ErrandsHome data={list} now={now} signal={signal} {...(projects ? { projects } : {})} onReload={onListChanged} onError={onError} />;
}
