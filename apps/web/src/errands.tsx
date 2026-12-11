// 심부름(O-31) — 아래 자리 「심부름」(#/errands). Aside 에게 웹 일을 시키고, 일은 뒤에서 돌고, 확인할 것만 나에게 돌아온다.
// 모양(docs/design.md §5.8): 지면 맨 위가 곧 입력 — 눈썹 label 「심부름 · Aside 가 대신」 아래 명조 display 크기 밑줄 입력 「무엇을 시킬까요?」
//   (글이 없으면 마이크, 있으면 인주 ↑ · PC 는 Enter 로 보냄). 맨 앞 「#프로젝트 」 꼬리표는 그 프로젝트에 묶는다(OTTO 줄 시키기와 같은 규칙).
//   아래 caption 한 줄 = 누구에게(프로필·마스터) · 낱말 「자세히」(#/errands/new — 프로필·프로젝트 고르기).
//   → 장 「확인 필요 n」(인주 label, Aside 가 묻거나 실패) → 장 「하는 중」(숨쉬는 점 + Aside 의 지금 한 줄) → 장 「끝남」(결과 한 줄) → 장 「대본」.
//   묶음 안은 최근 것 먼저. 「내 차례」 판단 없음(O-30) — 묶음은 core 사실(tasks/errand.ts).
//   비었으면 명조 한 문장 + 예시 셋(누르면 입력칸에 채움, 보내지 않음).
// 줄을 누르면 그 심부름 대화(tasks-view TaskChatView — 결과 한 줄이 위, 아래 이어 말하기·답하기 입력).
import { useEffect, useRef, useState } from "react";
import { api, type TaskChat } from "./api.ts";
import { DictateButton } from "./dictate-button.tsx";
import { useDraft } from "./drafts.ts";
import { ago } from "./sessions.tsx";
import { CHECK_WORD, errandGroups, errandLine, errandState, errandTag, ERRAND_EXAMPLES, GROUP_WORD, type ErrandGroup } from "./errands-model.ts";
import { profileName } from "./tasks-model.ts";
import { TASKS_MASTER_HASH, TASKS_NEW_HASH, taskChatHash, taskScriptHash, tasksRoute } from "./tasks-nav.ts";
import { coarse, MASTER_TARGET, MasterView, StateText, TaskChatView, TaskNew, TaskScriptView, TASK_WORD, useAsideTarget, useGrow, useSync, type TaskListData } from "./tasks-view.tsx";
import { Chapter, EmptyLine, Icon, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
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

/** 줄 하나: 제목 + 상태 낱말, 아래 한 줄(물음 · 지금 한 줄 · 결과) + caption(프로필 · 프로젝트 · 언제) */
function ErrandRow({ c, now, who, project }: { c: TaskChat; now: number; who: string; project: string }) {
  const state = errandState(c);
  const g: ErrandGroup = state === "stopped" ? "done" : state;
  const word = state === "check" && c.why ? `${CHECK_WORD[c.why]}` : c.settled ? "확인함" : state === "stopped" ? TASK_WORD.stopped : undefined;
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
  setText: (t: string) => void;
  area: React.RefObject<HTMLTextAreaElement | null>;
  list: TaskListData | null;
  projects: ProjectRef[];
  onSent: () => void;
  onError: (e: unknown) => void;
}) {
  useGrow(area, text, 6);
  const [busy, setBusy] = useState(false);
  const { target, shown, p } = useAsideTarget(list);
  const toMaster = target === MASTER_TARGET;
  const cur = toMaster ? null : (p?.profiles.find((x) => x.account === target) ?? null);
  const closed = !!cur && !cur.connected;
  const available = list?.available ?? true;
  const blocked = !available || closed || (!target && !!p);
  const tag = errandTag(text, projects);
  const who = toMaster ? "마스터" : cur ? profileName(cur, shown).name : "";
  const send = () => {
    const t = text.trim();
    if (!t || busy || blocked) return;
    setBusy(true);
    const work = toMaster
      ? api.masterSay(t).then(() => {
          setText("");
          location.hash = TASKS_MASTER_HASH;
        })
      : api.taskStart(tag ? tag.body : t, target, tag ? tag.projectId : null).then(() => {
          // 보낸 뒤 목록에 그대로 머문다(일은 뒤에서 돈다 — 줄의 「하는 중」이 바로 보임)
          setText("");
          onSent();
        });
    work.catch(onError).finally(() => setBusy(false));
  };
  const note = !available
    ? "지금은 Aside 에 닿지 않아요. 쓴 글은 남겨 둘게요."
    : closed
      ? `「${who}」 프로필이 Aside 에서 닫혀 있어요.`
      : tag
        ? `#${tag.name} 프로젝트에 묶어요.`
        : who
          ? `${who} 에게 시켜요. 맨 앞에 #프로젝트 를 쓰면 그 프로젝트에 묶어요.`
          : "맨 앞에 #프로젝트 를 쓰면 그 프로젝트에 묶어요.";
  return (
    <form
      className="errand-ask"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label className="d-sr" htmlFor={ERRAND_INPUT_ID}>
        시킬 일
      </label>
      <div className="errand-ask__what">
        <textarea
          id={ERRAND_INPUT_ID}
          ref={area}
          className="errand-ask__input"
          rows={1}
          value={text}
          placeholder="무엇을 시킬까요?"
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
          <button type="submit" className="tasks-say__send errand-ask__send" aria-label={who ? `${who} 에게 시키기` : "시키기"} disabled={busy || blocked}>
            <Icon name="send" size={18} />
          </button>
        ) : (
          <DictateButton target={() => area.current} className="errand-ask__mic" disabled={busy} />
        )}
      </div>
      <p className={`t-caption errand-ask__note${!available || closed ? " t-seal" : ""}`}>
        {note} <WordLink label="자세히" ariaLabel="누구에게·어느 프로젝트 고르기" href={TASKS_NEW_HASH} />
      </p>
    </form>
  );
}

/** 심부름 첫 화면 */
export function ErrandsHome({
  data,
  now,
  projects = [],
  onReload,
  onError,
}: {
  data: TaskListData | null;
  now: number;
  projects?: ProjectRef[];
  onReload: () => void;
  onError: (e: unknown) => void;
}) {
  const [more, setMore] = useState(false);
  const [text, setText] = useDraft(ERRAND_DRAFT);
  const area = useRef<HTMLTextAreaElement>(null);
  const sync = useSync(onReload);
  const p = data?.profiles ?? null;
  const many = (p?.profiles.length ?? 0) > 1;
  const whoOf = (account: string | null) => {
    if (!p || !many) return "";
    const x = p.profiles.find((y) => y.account === (account ?? p.defaultAccount));
    return x ? profileName(x, p.profiles).name : "";
  };
  const projName = (id: string | null) => (id ? (projects.find((x) => x.id === id)?.name ?? "") : "");
  const g = data ? errandGroups(data.chats) : null;
  const master = data?.master ?? null;
  const empty = !!data && data.chats.length === 0 && data.scripts.length === 0;
  const done = g ? (more ? g.done : g.done.slice(0, DONE_ROWS)) : [];
  const links: WordLinkProps[] = [...(master ? [{ label: "마스터", href: TASKS_MASTER_HASH }] : []), ...(data?.available ? [sync] : [])];
  const rows = (list: TaskChat[]) => (
    <ul className="tasks-lines">
      {list.map((c) => (
        <ErrandRow key={c.id} c={c} now={now} who={whoOf(c.account)} project={projName(c.projectId)} />
      ))}
    </ul>
  );
  // 예시를 누르면 입력칸에 채우고 초점만(보내지 않는다)
  const fill = (x: string) => {
    setText(x);
    area.current?.focus();
  };
  return (
    <article className="ws-page tasks errands" aria-label="심부름">
      <header className="errands-head">
        <p className="t-label errands-head__eyebrow">심부름 · Aside 가 대신 해요</p>
        <ErrandInput text={text} setText={setText} area={area} list={data} projects={projects} onSent={onReload} onError={onError} />
      </header>
      {!data || !g ? (
        <div className="tasks-wait" aria-busy="true" aria-label="읽는 중" />
      ) : empty ? (
        <EmptyLine sentence="아직 시킨 심부름이 없어요." sub="웹에서 해야 할 일을 한 문장으로 시키면, 끝나거나 물어볼 게 생길 때 알려 드려요." examples={ERRAND_EXAMPLES} onExample={fill} />
      ) : (
        <div className="tasks-chapters">
          {g.check.length > 0 && (
            <Chapter id="errands-check" small title={`${GROUP_WORD.check} ${g.check.length}`} className="tasks-ch tasks-ch--check">
              {rows(g.check)}
            </Chapter>
          )}
          {(g.running.length > 0 || master?.running) && (
            <Chapter small title={`${GROUP_WORD.running} ${g.running.length + (master?.running ? 1 : 0)}`} className="tasks-ch errands-ch--running">
              {master?.running && (
                <ul className="tasks-lines">
                  <li className="tasks-line errand errand--running">
                    <a className="tasks-line__in" href={TASKS_MASTER_HASH}>
                      <span className="tasks-line__top">
                        <span className="tasks-line__title t-body-strong">마스터</span>
                      </span>
                      <span className="errand__line t-body">
                        <span className="tasks-state__pulse tasks-line__pulse" aria-hidden="true" />
                        여러 프로필에 나눠 맡기는 중
                      </span>
                    </a>
                  </li>
                </ul>
              )}
              {rows(g.running)}
            </Chapter>
          )}
          {g.done.length > 0 && (
            <Chapter small title={GROUP_WORD.done} className="tasks-ch">
              {rows(done)}
              {g.done.length > done.length && (
                <p className="tasks-group__more">
                  <WordLink label={`${g.done.length - done.length}개 더`} onClick={() => setMore(true)} />
                </p>
              )}
            </Chapter>
          )}
          {data.scripts.length > 0 && (
            <Chapter small title="대본" meta="저장해 두고 다시 돌리는 일" className="tasks-ch">
              <ul className="tasks-lines">
                {data.scripts.map((s) => (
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
      {links.length > 0 && <WordLinks className="errands-foot" items={links} />}
    </article>
  );
}

/** 심부름 자리: 첫 화면 · 대화 · 대본 · 마스터 · 자세히 맡기기(프로필·프로젝트 고르기) */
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
  if (route.master) return <MasterView signal={signal} list={list} onError={onError} />;
  if (route.chat) return <TaskChatView key={route.chat} id={route.chat} signal={signal} now={now} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  if (route.script !== undefined)
    return <TaskScriptView key={route.script} id={route.script} signal={signal} now={now} available={available} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  if (route.fresh) return <TaskNew available={available} list={list} now={now} onError={onError} />;
  return <ErrandsHome data={list} now={now} {...(projects ? { projects } : {})} onReload={onListChanged} onError={onError} />;
}
