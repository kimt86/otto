// 맡긴 일(Aside) — 작업실 안 #/workshop/aside(tasks-nav.ts). docs/design.md §3 부품과 §5.4 작업실 말투로 새로 짠 화면(J1-1, 2026-12-09).
// 모양은 옛 화면(떠 있는 + 단추·회색 판 줄·색 상태 점·테두리 입력창)에서 아무것도 가져오지 않았다. 자료·호출은 tasks-model.ts·api.ts 그대로.
//   목록(TaskList): display 「맡긴 일」 + OTTO 문장(「확인할 일」을 누르면 그 장으로) + 낱말 링크(새로 맡기기 · 마스터 · 새로 읽기)
//     → 인주 label 장 「확인 필요 n」(내 차례가 맨 위, §5.4) → 장 「도는 중」 → 장 「지난 일」(프로필이 둘 이상이면 label 소제목) → 장 「대본」.
//     줄 = 제목(body-strong) + 상태 낱말(도는 중 + 숨쉬는 점 / 끝남 ink-3 / 확인 필요 인주 / 멈춤) + caption 한 줄(프로필 · 프로젝트 · 언제).
//   새로 맡기기(TaskNew): display 질문 「무엇을 맡길까요?」 아래 명조 밑줄 입력 한 칸(글이 있으면 밑줄 오른쪽 인주 ↑ — 폰에서 키보드 위로 바로 보냄)
//     → 「누구에게」 낱말 고르기 → 「어느 프로젝트」 한 줄(「OTTO 권함 · 바꾸기」, 누르면 최근 넷 + 더 보기) → 주 단추 「~에게 맡기기」.
//     프로젝트를 「OTTO 권함」(기본)으로 두면 보낼 때 권함을 받아 OTTO 문장(Lead)으로 한 번 묻는다(권함이 없으면 「그 밖」으로 바로, O-19).
//   대화(TaskChatView): 머리에 상태 낱말 + (확인 필요면) 까닭 한 줄 + 낱말 「이어서 말하기」(입력으로 뛰어 초점). 도는 중·확인 필요면 마지막 줄로 열린다.
//     내 말은 오른쪽 paper-sunk 칩, Aside 답은 왼쪽 본문 + label 「Aside · 시각」. 도는 중이면 숨쉬는 점 + 지난 시간(중간 글이 마지막 답과 같으면 뺀다).
//     입력은 지면 끝 밑줄 한 줄(TaskLine): 도는 중이면 끼어들기(steer), 끝났으면 이어 말하기. 답에 ```js 가 있으면 낱말 「대본으로 저장」.
//   대본(TaskScriptView): 이름 Field · 코드(paper-sunk 바닥, mono, 글 따라 자라는 높이) · 낱말 링크(저장 · 되돌리기 · 만든 대화 · 지우기) · 주 단추 「실행」 · 장 「실행 기록」.
//   마스터(MasterView): 대화와 같은 꼴. 눈썹 글은 사람 말(「여러 프로필에 나눠 맡기기」), 모델 이름은 「모델」을 눌렀을 때만.
//     잇단 맡김은 「두 곳에 맡김」 묶음 줄(누구 · 무엇 · 상태 낱말).
// 바뀌면 core 가 tasks.updated · tasks.script_updated 를 내고 App 이 signal 을 올린다(다시 읽음).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import { api, NotFoundError, type AsideProfiles, type AsideProjectPick, type MasterLine, type MasterSummary, type Project, type TaskChat, type TaskMessage, type TaskScript, type TaskScriptRun } from "./api.ts";
import { CodeBlock } from "./code-block.tsx";
import { MD_PLUGINS } from "./markdown-links.ts";
import { DictateButton } from "./dictate-button.tsx";
import { drafts, useDraft } from "./drafts.ts";
import { TASKS_HASH, TASKS_MASTER_HASH, TASKS_NEW_HASH, taskChatHash, taskScriptHash } from "./tasks-nav.ts";
import { ago } from "./sessions.tsx";
import {
  asideImageSrc,
  chatGroups,
  durationText,
  extractScripts,
  ofProfile,
  pickProfile,
  profileGroups,
  profileName,
  PROJECT_AUTO,
  PROJECT_NONE,
  projectIdOf,
  scriptName,
  shownProfiles,
} from "./tasks-model.ts";
import { Button, Chapter, EmptyLine, Field, Icon, Lead, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
import { toast } from "./ui/index.ts";
import "./tasks.css";

export interface TaskListData {
  available: boolean;
  chats: TaskChat[];
  scripts: TaskScript[];
  /** Aside 프로필(못 읽으면 null — 프로필 묶음 없이 한 장) */
  profiles?: AsideProfiles | null;
  /** 마스터 요약(없으면 마스터 낱말 없음) */
  master?: MasterSummary | null;
}

/** 목록 읽기(App 이 한 번). signal 이 오르면 다시 읽는다. 프로필은 공간에 들어올 때 한 번 */
export function useTaskList(signal: number, on: boolean, onError: (e: unknown) => void): { data: TaskListData | null; reload: () => void } {
  const [list, setList] = useState<Omit<TaskListData, "profiles"> | null>(null);
  const [profiles, setProfiles] = useState<AsideProfiles | null>(null);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    api
      .taskList()
      .then(setList)
      .catch((e: unknown) => err.current(e));
  }, []);
  useEffect(() => {
    if (on) load();
  }, [on, signal, load]);
  useEffect(() => {
    if (!on) return;
    api
      .asideProfiles()
      .then(setProfiles)
      .catch(() => setProfiles(null));
  }, [on]);
  return { data: list ? { ...list, profiles } : null, reload: load };
}

// ── 맡길 곳(마스터 또는 프로필 — 이 기기에 기억) ──
const PROFILE_KEY = "otto.aside.profile";
/** 맡길 곳 값: 마스터 */
export const MASTER_TARGET = "master";
const PROFILE_EVENT = "otto-aside-profile";
const readSaved = (): string | null => {
  try {
    return localStorage.getItem(PROFILE_KEY);
  } catch {
    return null;
  }
};
let memSaved: string | null = null;
const savedProfile = () => readSaved() ?? memSaved;
const subscribeProfile = (f: () => void) => {
  window.addEventListener(PROFILE_EVENT, f);
  window.addEventListener("storage", f);
  return () => {
    window.removeEventListener(PROFILE_EVENT, f);
    window.removeEventListener("storage", f);
  };
};
export function chooseProfile(account: string): void {
  memSaved = account;
  try {
    localStorage.setItem(PROFILE_KEY, account);
  } catch {
    /* 저장 못 해도 이번 화면에선 memSaved 로 */
  }
  window.dispatchEvent(new Event(PROFILE_EVENT));
}

/**
 * 맡길 곳과 보일 프로필들. 저장한 값이 「master」이고 마스터가 있으면 마스터,
 * 아니면 저장한 프로필 → 기본 프로필 → 열린 첫 프로필. 프로필을 못 읽으면 마스터(있으면).
 */
export function useAsideTarget(data: TaskListData | null): { target: string | null; shown: AsideProfiles["profiles"]; p: AsideProfiles | null } {
  const saved = useSyncExternalStore(subscribeProfile, savedProfile, () => null);
  const p = data?.profiles ?? null;
  const hasMaster = !!data?.master;
  if (!data) return { target: null, shown: [], p };
  if (saved === MASTER_TARGET && hasMaster) return { target: MASTER_TARGET, shown: p ? listedProfiles(data, p) : [], p };
  if (!p) return { target: hasMaster ? MASTER_TARGET : null, shown: [], p };
  const shown = listedProfiles(data, p);
  return { target: pickProfile(saved, shown, p.defaultAccount) ?? (hasMaster ? MASTER_TARGET : null), shown, p };
}

const listedProfiles = (data: TaskListData, p: AsideProfiles) => shownProfiles(p, [...data.chats.map((c) => c.account), ...data.scripts.map((x) => x.account)]);

/** 프로필 한 줄 이름(대화 머리 등) */
export function profileLabel(p: AsideProfiles | null | undefined, account: string | null): string {
  if (!p) return "";
  const a = account ?? p.defaultAccount;
  const x = p.profiles.find((y) => y.account === a);
  return x ? profileName(x, p.profiles).name : "";
}

/** 프로젝트 목록(보관 안 한 것). 못 읽으면 빈 목록 */
function useProjects(): Project[] {
  const [list, setList] = useState<Project[]>([]);
  useEffect(() => {
    let live = true;
    api
      .projects()
      .then((r) => live && setList(r.projects))
      .catch(() => live && setList([]));
    return () => {
      live = false;
    };
  }, []);
  return list;
}

// ── 낱말·줄 ─────────────────────────────

/** 상태 낱말(색 점 대신 낱말): 도는 중 + 숨쉬는 점 · 끝남 ink-3 · 확인 필요 인주 · 멈춤 ink-3 */
export type TaskState = "running" | "done" | "check" | "stopped";
export const TASK_WORD: Record<TaskState, string> = { running: "도는 중", done: "끝남", check: "확인 필요", stopped: "멈춤" };
const chatState = (s: TaskChat["status"]): TaskState => (s === "failed" ? "check" : s);
const runState = (s: TaskScriptRun["status"]): TaskState => (s === "ok" ? "done" : s === "failed" ? "check" : "running");

export function StateText({ state, children }: { state: TaskState; children?: ReactNode }) {
  return (
    <span className={`tasks-state tasks-state--${state} t-label`} data-state={state}>
      {state === "running" && <span className="tasks-state__pulse" aria-hidden="true" />}
      {children ?? TASK_WORD[state]}
    </span>
  );
}

/** 줄 하나: 제목 + 상태 낱말, 아래 caption 한 줄. 지금 연 것은 앞에 인주 점 */
function TaskRow({ href, title, state, last, on = false, pulse = false }: { href: string; title: string; state?: TaskState | undefined; last?: string; on?: boolean; pulse?: boolean }) {
  return (
    <li className={`tasks-line${on ? " tasks-line--on" : ""}`}>
      <a className="tasks-line__in" href={href} aria-current={on ? "page" : undefined}>
        <span className="tasks-line__top">
          <span className="tasks-line__title t-body-strong">{title}</span>
          {state && <StateText state={state} />}
        </span>
        {last && (
          <span className="tasks-line__last t-caption">
            {pulse && <span className="tasks-state__pulse tasks-line__pulse" aria-hidden="true" />}
            {last}
          </span>
        )}
      </a>
    </li>
  );
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
const dayTime = (iso: string) => new Date(iso).toLocaleString("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const sinceText = (sec: number) => (sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${sec % 60}초`);
const join = (xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(" · ");

/** 지면 머리: 위 label(맡긴 일 · …) + 명조 표제 + 아래 한 줄(상태·낱말 링크) */
function Head({ crumb = true, eyebrow, title, size = "display", below }: { crumb?: boolean; eyebrow?: string; title: ReactNode; size?: "display" | "title"; below?: ReactNode }) {
  return (
    <header className="tasks-head">
      <p className="t-label tasks-head__eyebrow">
        {crumb ? (
          <a className="tasks-head__crumb" href={TASKS_HASH}>
            맡긴 일
          </a>
        ) : (
          "Aside"
        )}
        {eyebrow ? <span> · {eyebrow}</span> : null}
      </p>
      <h1 className={`${size === "display" ? "t-display" : "t-title"} tasks-head__title`}>{title}</h1>
      {below !== undefined && <div className="tasks-head__below">{below}</div>}
    </header>
  );
}

/** 읽는 동안: 글자 대신 빈 지면(표제·괘선이 먼저, 줄은 들어오며) */
const Wait = () => <div className="tasks-wait" aria-busy="true" aria-label="읽는 중" />;

// ── 목록 ─────────────────────────────

/** 프로필 묶음 하나에 처음 보일 줄 수(나머지는 「n개 더」) */
const GROUP_ROWS = 5;
const SOURCE_WORD: Record<TaskChat["source"], string> = { otto: "", aside: "직접", master: "마스터가 맡김" };

const runLast = (r: TaskScriptRun | null, now: number) =>
  !r ? "아직 안 돌림" : r.status === "running" ? "도는 중" : join([r.status === "failed" ? "실패" : "성공", r.ms !== null ? durationText(r.ms) : "", ago(r.endedAt ?? r.startedAt, now)]);

/** 새로 읽기: 맥의 Aside 에서 직접 한 대화를 지금 가져온다 */
function useSync(onReload?: () => void): WordLinkProps {
  const [busy, setBusy] = useState(false);
  return {
    label: busy ? "읽는 중" : "새로 읽기",
    ariaLabel: "Aside 대화 새로 읽기",
    disabled: busy,
    onClick: () => {
      setBusy(true);
      api
        .asideSync()
        .then((r) => {
          onReload?.();
          const n = r.added + r.updated;
          toast(n ? `대화 ${n}개를 가져왔어요` : "새로 가져올 대화가 없어요", { tone: r.failed ? "warn" : "info", key: "aside-sync", ...(r.failed ? { body: `${r.failed}곳은 읽지 못했어요` } : {}) });
        })
        .catch(() => toast("Aside 를 읽지 못했어요", { tone: "warn", key: "aside-sync" }))
        .finally(() => setBusy(false));
    },
  };
}

const COUNT_WORD = ["", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];
/** 1~10 은 낱말(하나·둘…), 그 위는 「11개」 */
export const countWord = (n: number) => COUNT_WORD[n] ?? `${n}개`;

/** 「확인 필요」 장의 id(OTTO 문장의 「확인할 일」이 이리로 뛴다) */
export const CHECK_ID = "tasks-check";

/** 목록 머리의 OTTO 문장 조각: 도는 것 · 확인할 것(「확인할 일」 낱말과 그 뒤) · 할 일 없음 */
function listSayParts(data: TaskListData, running: number): { run: string; check: [string, string] | null; idle: string } {
  const check = data.chats.filter((c) => c.status === "failed").length;
  const m = data.master?.running ? 1 : 0;
  return {
    run: running + m ? `지금 도는 일이 ${countWord(running + m)} 있어요.` : "",
    check: check ? [`확인할 일${running + m ? "도" : "이"}`, ` ${countWord(check)} 있어요.`] : null,
    idle: !running && !m && !check && data.chats.length ? "도는 일은 없어요. 맡긴 일은 모두 끝났어요." : "",
  };
}

/** 목록 머리의 OTTO 한두 문장(지금 도는 것 · 확인할 것). 할 말이 없으면 null */
export function listSay(data: TaskListData, running: number): string | null {
  const x = listSayParts(data, running);
  const s = [x.run, x.check ? x.check.join("") : "", x.idle].filter(Boolean).join(" ");
  return s || null;
}

/** OTTO 문장. 「확인할 일」은 낱말 링크 — 누르면 「확인 필요」 장으로 뛴다 */
function ListSay({ data, running }: { data: TaskListData; running: number }) {
  const x = listSayParts(data, running);
  if (!x.run && !x.check && !x.idle) return null;
  const jump = x.check ? (
    <>
      <button
        type="button"
        className="tasks-jump"
        onClick={() => {
          const el = document.getElementById(CHECK_ID);
          if (typeof el?.scrollIntoView === "function") el.scrollIntoView({ block: "start", behavior: "smooth" });
        }}
      >
        {x.check[0]}
      </button>
      {x.check[1]}
    </>
  ) : null;
  if (x.idle) return <Lead>{x.idle}</Lead>;
  return <Lead>{x.run ? [x.run, jump] : [jump]}</Lead>;
}

/** 빈 목록 예시(누르면 새로 맡기기 입력칸에 채움) */
export const TASK_EXAMPLES = ["다음 달 하프 마라톤 대회를 찾아 줘", "이사 업체 세 곳 견적을 표로 비교해 줘", "장바구니에 담아 둔 것 중 품절된 것 알려 줘"];

export function TaskList({
  data,
  current,
  now,
  projects = [],
  onReload,
}: {
  data: TaskListData | null;
  current: { chat?: string; script?: number; fresh?: boolean; master?: boolean };
  now: number;
  projects?: { key: string; name: string }[];
  onReload?: () => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const sync = useSync(onReload);
  const p = data?.profiles ?? null;
  const def = p?.defaultAccount ?? null;
  const shown = data && p ? listedProfiles(data, p) : [];
  const nameOf = (account: string | null) => {
    const x = shown.find((y) => y.account === (account ?? def));
    return x ? profileName(x, shown).name : "";
  };
  const projName = (id: string | null) => (id ? (projects.find((x) => x.key === id)?.name ?? "") : "");
  const g = data ? chatGroups(data.chats) : null;
  // 확인 필요(실패)는 내 차례 — 「지난 일」 묶음에서 빼서 맨 위 장으로
  const checks = g ? g.rest.filter((c) => c.status === "failed") : [];
  const past = g ? g.rest.filter((c) => c.status !== "failed") : [];
  const groups = g ? (p ? profileGroups(past, shown, def) : [{ profile: null, items: past }]).filter((x) => x.items.length > 0) : [];
  const live = g?.running ?? [];
  const master = data?.master ?? null;
  const empty = !!data && data.chats.length === 0 && data.scripts.length === 0;
  const links: WordLinkProps[] = [
    { label: "새로 맡기기", href: TASKS_NEW_HASH, ...(data?.available === false ? {} : { seal: true }) },
    ...(master ? [{ label: "마스터", href: TASKS_MASTER_HASH, current: !!current.master }] : []),
    ...(data?.available ? [sync] : []),
  ];
  return (
    <article className="ws-page tasks tasks--list" aria-label="맡긴 일">
      <Head
        crumb={false}
        eyebrow="웹 일을 대신"
        title="맡긴 일"
        below={
          <>
            {data && <ListSay data={data} running={live.length} />}
            <WordLinks className="tasks-head__links" items={links} />
            {data && !data.available && <p className="t-caption tasks-head__note">지금은 Aside 에 닿지 않아요. 지난 일과 대본은 읽을 수 있어요.</p>}
          </>
        }
      />
      {!data || !g ? (
        <Wait />
      ) : empty ? (
        <EmptyLine
          sentence="아직 맡긴 일이 없어요."
          sub="웹에서 해야 할 일을 Aside 에게 맡기면 여기 쌓여요."
          examples={TASK_EXAMPLES}
          onExample={(x) => {
            drafts.set("tasks:new", x);
            location.hash = TASKS_NEW_HASH;
          }}
        />
      ) : (
        <div className="tasks-chapters">
          {checks.length > 0 && (
            <Chapter id={CHECK_ID} small title={`확인 필요 ${checks.length}`} className="tasks-ch tasks-ch--check">
              <ul className="tasks-lines">
                {checks.map((c) => (
                  <TaskRow
                    key={c.id}
                    href={taskChatHash(c.id)}
                    on={current.chat === c.id}
                    title={c.title}
                    last={join([c.error, nameOf(c.account), projName(c.projectId), ago(c.updatedAt, now)])}
                  />
                ))}
              </ul>
            </Chapter>
          )}
          {(live.length > 0 || master?.running) && (
            <Chapter title="도는 중" className="tasks-ch tasks-ch--live">
              <ul className="tasks-lines">
                {master?.running && <TaskRow href={TASKS_MASTER_HASH} on={!!current.master} title="마스터" last="여러 프로필에 나눠 맡기는 중" pulse />}
                {live.map((c) => (
                  <TaskRow
                    key={c.id}
                    href={taskChatHash(c.id)}
                    on={current.chat === c.id}
                    title={c.title}
                    pulse
                    last={join([c.progress ?? "하는 중", nameOf(c.account), c.turnAt ? ago(c.turnAt, now) : ""])}
                  />
                ))}
              </ul>
            </Chapter>
          )}
          {groups.length > 0 && (
            <Chapter title="지난 일" className="tasks-ch">
              {groups.map(({ profile, items }) => {
                const key = profile?.account ?? "-";
                const label = profile ? profileName(profile, shown).name : "다른 프로필";
                const more = open.has(key) ? 0 : Math.max(0, items.length - GROUP_ROWS);
                const rows = more ? items.slice(0, GROUP_ROWS) : items;
                return (
                  <section key={key} className="tasks-group" aria-label={`${label} ${items.length}`}>
                    {groups.length > 1 && (
                      <h3 className="t-label tasks-group__name">
                        {label}
                        {profile && !profile.connected && <span className="tasks-group__off"> · 닫힘</span>}
                      </h3>
                    )}
                    <ul className="tasks-lines">
                      {rows.map((c) => (
                        <TaskRow
                          key={c.id}
                          href={taskChatHash(c.id)}
                          on={current.chat === c.id}
                          title={c.title}
                          state={chatState(c.status)}
                          last={join([SOURCE_WORD[c.source], projName(c.projectId), ago(c.updatedAt, now)])}
                        />
                      ))}
                    </ul>
                    {more > 0 && (
                      <p className="tasks-group__more">
                        <WordLink label={`${more}개 더`} onClick={() => setOpen((s) => new Set([...s, key]))} />
                      </p>
                    )}
                  </section>
                );
              })}
            </Chapter>
          )}
          {data.scripts.length > 0 && (
            <Chapter title="대본" meta="저장해 두고 다시 돌리는 일" className="tasks-ch">
              <ul className="tasks-lines">
                {data.scripts.map((s) => (
                  <TaskRow
                    key={s.id}
                    href={taskScriptHash(s.id)}
                    on={current.script === s.id}
                    title={s.name}
                    state={s.lastRun?.status === "running" ? "running" : s.lastRun?.status === "failed" ? "check" : undefined}
                    last={join([nameOf(s.account), runLast(s.lastRun, now)])}
                  />
                ))}
              </ul>
            </Chapter>
          )}
        </div>
      )}
    </article>
  );
}

// ── 입력 한 줄(지면 끝) ─────────────────────────────

const coarse = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** 글 높이만큼 자라는 입력(최대 줄 수까지) */
function useGrow(el: React.RefObject<HTMLTextAreaElement | null>, value: string, max = 5) {
  useEffect(() => {
    const t = el.current;
    if (!t) return;
    t.style.height = "auto";
    const line = parseFloat(getComputedStyle(t).lineHeight) || 26;
    t.style.height = `${Math.min(t.scrollHeight, line * max + 16)}px`;
  }, [el, value, max]);
}

/**
 * 지면 끝 입력 한 줄: 테두리 없이 아래 먹 괘선, 초점이면 인주. 글이 없으면 마이크, 있으면 인주 원 안 ↑.
 * PC 는 Enter 로 보내고(설명 줄은 없다), 폰은 ↑ 로만 보낸다.
 */
export function TaskLine({ draftKey, label, placeholder, disabled = false, onSend }: { draftKey: string; label: string; placeholder: string; disabled?: boolean; onSend: (t: string) => void }) {
  const [text, setText] = useDraft(draftKey);
  const ref = useRef<HTMLTextAreaElement>(null);
  useGrow(ref, text);
  const send = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText("");
  };
  return (
    <form
      className={`tasks-say${disabled ? " tasks-say--off" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <label className="d-sr" htmlFor={`tasks-say-${draftKey}`}>
        {label}
      </label>
      <textarea
        id={`tasks-say-${draftKey}`}
        ref={ref}
        className="tasks-say__input t-body"
        rows={1}
        value={text}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !coarse()) {
            e.preventDefault();
            send();
          }
        }}
      />
      {text.trim() ? (
        <button type="submit" className="tasks-say__send" aria-label="보내기" disabled={disabled}>
          <Icon name="send" size={18} />
        </button>
      ) : (
        <DictateButton target={() => ref.current} className="tasks-say__mic" disabled={disabled} />
      )}
    </form>
  );
}

// ── 새로 맡기기 ─────────────────────────────

/** 「바꾸기」를 펼쳤을 때 처음 보일 프로젝트 수(최근 것부터 — 나머지는 「더 보기」) */
export const PICK_ROWS = 4;

/**
 * 「어느 프로젝트 일인가요」: 기본은 한 줄(「OTTO 권함 · 바꾸기」). 「바꾸기」를 누르면 OTTO 권함 · 그 밖 · 최근 프로젝트 넷 · 더 보기.
 * 낱말 사이 점은 줄 머리에서 잘린다(.tasks-pick__clip) — 둘째 줄이 「· 」로 시작하지 않게.
 * pending 이 있으면(보낼 때 권함이 나옴) OTTO 가 문장으로 묻고 권한 프로젝트 · 그 밖으로 · 그만 낱말을 보인다.
 */
export function ProjectPicker({
  projects,
  value,
  onChange,
  pending,
  onPick,
  onCancel,
  disabled,
  defaultOpen = false,
}: {
  projects: { key: string; name: string }[];
  value: string;
  onChange: (v: string) => void;
  pending: { text: string; picks: AsideProjectPick[] } | null;
  onPick: (projectId: string | null) => void;
  onCancel: () => void;
  disabled?: boolean | undefined;
  /** 처음부터 펼쳐 둘지(기본은 한 줄로 접음) */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [all, setAll] = useState(false);
  if (pending)
    return (
      <div className="tasks-ask" role="group" aria-label="OTTO 권함">
        <Lead
          after={
            <WordLinks
              items={[
                ...pending.picks.map((x) => ({ label: x.name, seal: true, disabled: !!disabled, onClick: () => onPick(x.id), ...(x.why.length ? { ariaLabel: `${x.name} — 겹친 낱말 ${x.why.join(", ")}` } : {}) })),
                { label: "그 밖으로", disabled: !!disabled, onClick: () => onPick(null) },
                { label: "그만", disabled: !!disabled, onClick: onCancel },
              ]}
            />
          }
        >
          {["이 일은 어느 프로젝트 일인가요?", pending.picks.length > 1 ? "겹치는 낱말로 보면 이쪽들이에요." : "겹치는 낱말로 보면 이쪽이에요."]}
        </Lead>
      </div>
    );
  const chosen = value === PROJECT_AUTO ? "OTTO 권함" : value === PROJECT_NONE ? "그 밖" : (projects.find((x) => x.key === value)?.name ?? "OTTO 권함");
  // 최근 넷(고른 것이 그 밖에 있으면 끝에 하나 더) — 「더 보기」를 누르면 모두
  const head = projects.slice(0, PICK_ROWS);
  const picked = projects.find((x) => x.key === value);
  const few = picked && !head.includes(picked) ? [...head, picked] : head;
  // 하나만 숨게 되면 「1개 더 보기」 대신 그냥 다 보인다
  const list = all || projects.length - few.length < 2 ? projects : few;
  const hidden = projects.length - list.length;
  return (
    <section className="tasks-pick" aria-labelledby="tasks-pick-proj">
      <h2 className="t-label tasks-pick__name" id="tasks-pick-proj">
        어느 프로젝트
      </h2>
      {!open ? (
        <WordLinks
          className="tasks-pick__words"
          items={[
            { label: chosen, current: true, disabled: !!disabled, onClick: () => setOpen(true) },
            { label: "바꾸기", disabled: !!disabled, onClick: () => setOpen(true) },
          ]}
        />
      ) : (
        <div className="tasks-pick__clip">
          <WordLinks
            className="tasks-pick__words tasks-pick__words--all"
            items={[
              { label: "OTTO 권함", current: value === PROJECT_AUTO, disabled: !!disabled, onClick: () => onChange(PROJECT_AUTO) },
              { label: "그 밖", ariaLabel: "그 밖(프로젝트 없음)", current: value === PROJECT_NONE, disabled: !!disabled, onClick: () => onChange(PROJECT_NONE) },
              ...list.map((x) => ({ label: x.name, current: value === x.key, disabled: !!disabled, onClick: () => onChange(x.key) })),
              ...(hidden > 0 ? [{ label: `${hidden}개 더 보기`, onClick: () => setAll(true) }] : []),
            ]}
          />
        </div>
      )}
      <p className="t-caption tasks-pick__note">{value === PROJECT_AUTO ? "보낼 때 OTTO 가 맞는 프로젝트를 한 번 물어요." : value === PROJECT_NONE ? "프로젝트에 묶지 않아요." : "이 프로젝트 방 「맡긴 일」에 함께 보여요."}</p>
    </section>
  );
}

/** 새로 맡기기: 무엇을(명조 밑줄 입력) → 누구에게 → 어느 프로젝트 → 주 단추 「맡기기」 */
export function TaskNew({ available, list, now, onError }: { available: boolean; list: TaskListData | null; now: number; onError: (e: unknown) => void }) {
  const [text, setText] = useDraft("tasks:new");
  const area = useRef<HTMLTextAreaElement>(null);
  useGrow(area, text, 8);
  const [busy, setBusy] = useState(false);
  const projects = useProjects();
  const [proj, setProj] = useState<string>(PROJECT_AUTO);
  const [pending, setPending] = useState<{ text: string; picks: AsideProjectPick[] } | null>(null);
  const { target, shown, p } = useAsideTarget(list);
  const toMaster = target === MASTER_TARGET;
  const cur = toMaster ? null : (p?.profiles.find((x) => x.account === target) ?? null);
  const curName = cur ? profileName(cur, shown).name : "";
  const closed = !!cur && !cur.connected;
  const def = p?.defaultAccount ?? null;
  const chats = list?.chats ?? [];
  const master = list?.master ?? null;
  const blocked = !available || closed || (!target && !!p);
  const start = (t: string, projectId: string | null) =>
    api.taskStart(t, target, projectId).then(({ chat }) => {
      setPending(null);
      setText("");
      location.hash = taskChatHash(chat.id);
    });
  const send = () => {
    const t = text.trim();
    if (!t || busy || blocked || pending) return;
    setBusy(true);
    let work: Promise<unknown>;
    if (toMaster)
      work = api.masterSay(t).then(() => {
        setText("");
        location.hash = TASKS_MASTER_HASH;
      });
    else if (proj === PROJECT_AUTO)
      work = api
        .asideProjectSuggest(t)
        .catch(() => ({ picks: [] as AsideProjectPick[] }))
        .then(({ picks }) => (picks.length ? setPending({ text: t, picks }) : start(t, null)));
    else work = start(t, projectIdOf(proj));
    work.catch(onError).finally(() => setBusy(false));
  };
  const pick = (projectId: string | null) => {
    if (!pending) return;
    setBusy(true);
    start(pending.text, projectId)
      .catch(onError)
      .finally(() => setBusy(false));
  };
  const profileNote = (x: AsideProfiles["profiles"][number]) => {
    if (!x.connected) return "Aside 에서 닫혀 있어요. 맥의 Aside 에서 이 프로필을 열면 맡길 수 있어요.";
    const mine = ofProfile(chats, x.account, def);
    const run = mine.filter((c) => c.status === "running").length;
    if (run) return `지금 ${run}개를 하는 중이에요.`;
    const last = mine.reduce<string | null>((a, c) => (!a || c.updatedAt > a ? c.updatedAt : a), null);
    return last ? `마지막으로 맡긴 때 ${ago(last, now)}` : "이 프로필에는 아직 맡긴 일이 없어요.";
  };
  const whoNote = toMaster ? (master?.running ? "마스터가 지금 나눠 맡기는 중이에요." : "프로필 여럿에 나눠 맡기고 결과를 모아 알려 줘요.") : cur ? profileNote(cur) : "";
  return (
    <article className="ws-page tasks tasks--new" aria-label="새로 맡기기">
      <Head eyebrow="새로 맡기기" title="무엇을 맡길까요?" />
      <form
        className="tasks-new"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="tasks-new__what">
          <label className="d-sr" htmlFor="tasks-new-text">
            맡길 일
          </label>
          <textarea
            id="tasks-new-text"
            ref={area}
            className="tasks-new__input t-lead"
            rows={2}
            value={text}
            placeholder={toMaster ? "예: 세 계정 메일함에서 안 읽은 청구서 찾아 줘" : "예: example.com 을 열고 제목 알려 줘"}
            disabled={busy || !!pending}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !coarse()) {
                e.preventDefault();
                send();
              }
            }}
          />
          {text.trim() && !pending ? (
            <button type="submit" className="tasks-say__send tasks-new__send" aria-label={toMaster ? "마스터에게 맡기기" : curName ? `${curName} 에게 맡기기` : "맡기기"} disabled={busy || blocked}>
              <Icon name="send" size={18} />
            </button>
          ) : (
            <DictateButton target={() => area.current} className="tasks-new__mic" disabled={busy || !!pending} />
          )}
        </div>
        {!list ? (
          <Wait />
        ) : (
          <>
            {(master || shown.length > 0) && (
              <section className="tasks-pick" aria-labelledby="tasks-pick-who">
                <h2 className="t-label tasks-pick__name" id="tasks-pick-who">
                  누구에게
                </h2>
                <WordLinks
                  className="tasks-pick__words"
                  items={[
                    ...(master ? [{ label: "마스터", current: toMaster, onClick: () => chooseProfile(MASTER_TARGET) }] : []),
                    ...shown.map((x) => ({ label: profileName(x, shown).name, current: target === x.account, onClick: () => chooseProfile(x.account) })),
                  ]}
                />
                {whoNote && <p className={`t-caption tasks-pick__note${closed ? " t-seal" : ""}`}>{whoNote}</p>}
              </section>
            )}
            {!toMaster && (
              <ProjectPicker
                projects={[...projects].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0)).map((x) => ({ key: x.key, name: x.name }))}
                value={proj}
                onChange={setProj}
                pending={pending}
                onPick={pick}
                onCancel={() => setPending(null)}
                disabled={busy}
              />
            )}
            {!available && <p className="t-caption tasks-new__note">지금은 Aside 에 닿지 않아 맡길 수 없어요. 쓴 글은 남겨 둘게요.</p>}
            {!pending && (
              <div className="tasks-new__go">
                <Button type="submit" busy={busy} disabled={!text.trim() || blocked}>
                  {toMaster ? "마스터에게 맡기기" : curName ? `${curName} 에게 맡기기` : "맡기기"}
                </Button>
                <p className="t-caption tasks-new__after">{toMaster ? "끝나면 결과가 마스터 대화로 모여요." : "몇 초에서 몇 분 걸려요. 답에 코드가 있으면 대본으로 남길 수 있어요."}</p>
              </div>
            )}
          </>
        )}
      </form>
    </article>
  );
}

// ── 대화 ─────────────────────────────

/** 답 속 그림: 로컬 스크린샷 경로는 core 그림 주소로. 누르면 새 창에 원본 */
function AsideImg({ node: _node, src, alt, ...rest }: ComponentPropsWithoutRef<"img"> & { node?: unknown }) {
  const url = asideImageSrc(typeof src === "string" ? src : undefined);
  return (
    <a className="tasks-shot" href={url} target="_blank" rel="noopener noreferrer">
      <img {...rest} src={url} alt={alt ?? ""} loading="lazy" />
    </a>
  );
}

/** 답 속 링크: Aside 로컬 파일은 core 그림 주소로, 모두 새 창 */
function AsideLink({ node: _node, href, children, ...rest }: ComponentPropsWithoutRef<"a"> & { node?: unknown }) {
  return (
    <a {...rest} href={asideImageSrc(href)} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

const MD = { pre: CodeBlock, img: AsideImg, a: AsideLink };

/** 답 아래 「대본으로 저장」: js 블록마다 낱말 하나, 누르면 이름 Field */
function SaveScripts({ codes, title, chatId, onSaved, onError }: { codes: string[]; title: string; chatId: string; onSaved: () => void; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  if (codes.length === 0) return null;
  const save = (i: number) => {
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    api
      .taskScriptSave({ name: n, code: codes[i]!, chatId })
      .then(({ script }) => {
        setOpen(null);
        onSaved();
        toast("대본으로 남겼어요", { tone: "success", body: script.name, key: "task-script" });
        location.hash = taskScriptHash(script.id);
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };
  if (open === null)
    return (
      <WordLinks
        className="tasks-said__acts"
        items={codes.map((_, i) => ({
          label: codes.length > 1 ? `대본 ${i + 1} 저장` : "대본으로 저장",
          onClick: () => {
            setName(scriptName(title, i, codes.length));
            setOpen(i);
          },
        }))}
      />
    );
  return (
    <div className="tasks-said__save">
      <Field label="대본 이름" value={name} onChange={(v) => setName(v.slice(0, 80))} onSubmit={() => save(open)} autoFocus />
      <WordLinks
        items={[
          { label: busy ? "남기는 중" : "저장", seal: true, disabled: busy || !name.trim(), onClick: () => save(open) },
          { label: "그만", onClick: () => setOpen(null) },
        ]}
      />
    </div>
  );
}

export function TaskMessageView({ m, title, chatId, onSaved, onError }: { m: TaskMessage; title: string; chatId: string; onSaved: () => void; onError: (e: unknown) => void }) {
  if (m.role === "me")
    return (
      <li className={`tasks-me${m.kind === "steer" ? " tasks-me--steer" : ""}`}>
        <p className="tasks-me__chip t-ui">
          {m.kind === "steer" && <span className="t-label tasks-me__tag">끼어들기</span>}
          {m.text}
        </p>
        <span className="t-caption tasks-me__time">{clock(m.createdAt)}</span>
      </li>
    );
  if (m.kind === "error")
    return (
      <li className="tasks-note tasks-note--bad" role="alert">
        <span className="t-label t-seal">확인 필요</span>
        <span className="t-body">{m.text}</span>
      </li>
    );
  if (m.kind === "stopped")
    return (
      <li className="tasks-note">
        <span className="t-caption">{m.text}</span>
      </li>
    );
  return (
    <li className="tasks-said">
      <p className="t-label tasks-said__who">Aside · {clock(m.createdAt)}</p>
      <div className="tasks-md t-body">
        <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
          {m.text}
        </Markdown>
      </div>
      <SaveScripts codes={extractScripts(m.text)} title={title} chatId={chatId} onSaved={onSaved} onError={onError} />
    </li>
  );
}

/**
 * 말이 늘면 끝(입력 줄)이 보이게. 처음 열 때는 atEnd 면(도는 중 · 확인 필요 — 지금 일이 끝에 있다) 끝에서, 아니면 머리부터.
 */
function useScrollOnMore(end: React.RefObject<HTMLElement | null>, count: number, atEnd = false) {
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (count === 0) return;
    const el = end.current;
    const first = seen.current === null;
    if (typeof el?.scrollIntoView === "function" && ((first && atEnd) || (!first && count > seen.current!))) el.scrollIntoView({ block: "end", behavior: first ? "auto" : "smooth" });
    seen.current = count;
  }, [end, count, atEnd]);
}

/** 입력 줄로 뛰어 초점(머리의 「이어서 말하기」) */
const focusLine = (draftKey: string) => {
  const t = document.getElementById(`tasks-say-${draftKey}`);
  if (!(t instanceof HTMLTextAreaElement)) return;
  if (typeof t.scrollIntoView === "function") t.scrollIntoView({ block: "center", behavior: "smooth" });
  t.focus({ preventScroll: true });
};

/** 도는 중: 숨쉬는 점 · 지난 시간 · Aside 중간 글 */
function Working({ since, text, label = "도는 중" }: { since: string | null; text?: string | null; label?: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = since ? Math.max(0, Math.round((now - Date.parse(since)) / 1000)) : null;
  return (
    <li className="tasks-working" aria-live="polite">
      <StateText state="running">{sec !== null ? `${label} · ${sinceText(sec)}` : label}</StateText>
      {text && <p className="t-body tasks-working__text">{text}</p>}
    </li>
  );
}

/** 도는 중 줄의 중간 글: 마지막 Aside 답과 같으면 null(같은 문장을 두 번 쓰지 않는다) */
export function workingText(chat: Pick<TaskChat, "progress">, messages: TaskMessage[]): string | null {
  const lastSaid = [...messages].reverse().find((m) => m.role === "aside")?.text.trim() ?? "";
  return chat.progress && chat.progress.trim() !== lastSaid ? chat.progress : null;
}

/** 대화 머리: 눈썹 글 · 표제 · 상태 낱말 줄. 확인 필요면 까닭 한 줄 + 낱말 「이어서 말하기」(입력으로 뛴다) */
export function ChatHead({ chat, profiles, onStop, onJump }: { chat: TaskChat; profiles?: AsideProfiles | null | undefined; onStop?: () => void; onJump?: () => void }) {
  const running = chat.status === "running";
  const state = chatState(chat.status);
  const gone = isGoneChat(chat);
  return (
    <Head
      eyebrow={join([profileLabel(profiles, chat.account), SOURCE_WORD[chat.source]])}
      title={chat.title}
      size={chat.title.length > 18 ? "title" : "display"}
      below={
        <>
          <p className="tasks-head__state">
            {!running && <StateText state={state} />}
            <span className="t-caption">{dayTime(chat.createdAt)} 시작</span>
            {running && <WordLink label="멈추기" {...(onStop ? { onClick: onStop } : {})} />}
            {state === "check" && !gone && <WordLink label="이어서 말하기" {...(onJump ? { onClick: onJump } : {})} />}
          </p>
          {state === "check" && chat.error && <p className="t-body tasks-head__why">{chat.error}</p>}
        </>
      }
    />
  );
}

export function TaskChatView({ id, signal, profiles, onListChanged, onError }: { id: string; signal: number; now?: number; profiles?: AsideProfiles | null; onListChanged: () => void; onError: (e: unknown) => void }) {
  const [data, setData] = useState<{ chat: TaskChat; messages: TaskMessage[] } | null>(null);
  const [missing, setMissing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    api
      .taskChat(id)
      .then((d) => {
        setData(d);
        setMissing(false);
      })
      .catch((e: unknown) => {
        if (e instanceof NotFoundError) setMissing(true);
        else err.current(e);
      });
  }, [id]);
  useEffect(() => load(), [load, signal]);
  // 새 말이 오면 끝(입력 줄)이 보이게. 도는 중 · 확인 필요는 처음부터 끝에서 연다
  const count = data ? data.messages.length + (data.chat.progress ? 1 : 0) : 0;
  useScrollOnMore(end, count, data ? data.chat.status === "running" || data.chat.status === "failed" : false);

  if (missing)
    return (
      <article className="ws-page tasks">
        <Head title="대화" />
        <EmptyLine sentence="이 대화를 찾을 수 없어요." action={<WordLink label="맡긴 일로" href={TASKS_HASH} />} />
      </article>
    );
  if (!data)
    return (
      <article className="ws-page tasks">
        <Head title={" "} />
        <Wait />
      </article>
    );
  const { chat, messages } = data;
  const running = chat.status === "running";
  const gone = isGoneChat(chat);
  const act = (p: Promise<unknown>, done?: string) =>
    p
      .then(() => {
        if (done) toast(done, { tone: "info", key: "task-act" });
        load();
        onListChanged();
      })
      .catch(onError);
  const draftKey = `tasks:${chat.id}`;
  return (
    <article className="ws-page tasks tasks--chat" aria-label={chat.title}>
      <ChatHead chat={chat} profiles={profiles} onStop={() => void act(api.taskStop(chat.id), "멈추라고 했어요")} onJump={() => focusLine(draftKey)} />
      <ol className="tasks-talk">
        {messages.map((m) => (
          <TaskMessageView key={m.id} m={m} title={chat.title} chatId={chat.id} onSaved={onListChanged} onError={onError} />
        ))}
        {running && <Working since={chat.turnAt} text={workingText(chat, messages)} />}
      </ol>
      <div ref={end} className="tasks-end">
        {gone ? (
          <GoneLine chat={chat} messages={messages} />
        ) : (
          <TaskLine
            draftKey={draftKey}
            label={running ? "끼어들어 말하기" : "이어서 말하기"}
            placeholder={running ? "끼어들어 말하기" : "이어서 말하기"}
            onSend={(t) => void (running ? act(api.taskSteer(chat.id, t), "끼어들어 말했어요") : act(api.taskSay(chat.id, t)))}
          />
        )}
      </div>
    </article>
  );
}

/** core tasks/service.ts ASIDE_GONE 과 같은 글 — Aside 가 「저장 안 함」 세션을 지운 대화 */
export const ASIDE_GONE = "Aside 가 이 세션을 지웠습니다";
/** 이 판 전에 실패한 대화는 Aside 글(「Session not found: …」) 그대로 남아 있다 */
export const isGoneChat = (c: Pick<TaskChat, "status" | "error">): boolean => c.status === "failed" && !!c.error && (c.error.startsWith(ASIDE_GONE) || /session not found/i.test(c.error));

/** 지워진 세션 대화의 입력 자리: 한 문장 + 낱말 하나(같은 프로필을 고르고 마지막 말을 새로 맡기기 칸에 채운다 — 보내지는 않는다) */
function GoneLine({ chat, messages }: { chat: TaskChat; messages: TaskMessage[] }) {
  const last = [...messages].reverse().find((m) => m.role === "me" && m.kind === "say")?.text ?? "";
  return (
    <div className="tasks-gone" role="status">
      <p className="t-body tasks-gone__text">Aside 가 이 대화를 지워서 이어 말할 수 없어요.</p>
      <WordLink
        label="마지막 말로 새로 맡기기"
        onClick={() => {
          if (chat.account) chooseProfile(chat.account);
          if (last) drafts.set("tasks:new", last);
          location.hash = TASKS_NEW_HASH;
        }}
      />
    </div>
  );
}

// ── 대본 ─────────────────────────────

function RunItem({ r, now }: { r: TaskScriptRun; now: number }) {
  return (
    <li className="tasks-run">
      <p className="tasks-run__head">
        <StateText state={runState(r.status)}>{r.status === "ok" ? "성공" : r.status === "failed" ? "실패" : "도는 중"}</StateText>
        <span className="t-caption">{join([ago(r.startedAt, now), r.ms !== null ? `${durationText(r.ms)} 걸림` : ""])}</span>
      </p>
      {r.output && <pre className="tasks-pre">{r.output}</pre>}
      {r.error && <pre className="tasks-pre tasks-pre--bad">{r.error}</pre>}
      {r.status !== "running" && !r.output && !r.error && <p className="t-caption tasks-run__none">출력이 없었어요.</p>}
    </li>
  );
}

export function TaskScriptView({
  id,
  signal,
  now,
  available,
  profiles,
  onListChanged,
  onError,
}: {
  id: number;
  signal: number;
  now: number;
  available: boolean;
  profiles?: AsideProfiles | null;
  onListChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const [data, setData] = useState<{ script: TaskScript; runs: TaskScriptRun[] } | null>(null);
  const [missing, setMissing] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState<"" | "save" | "run" | "delete">("");
  const codeRef = useRef<HTMLTextAreaElement>(null);
  // 코드 칸은 손잡이 없이 글 따라 자란다(60줄까지, 넘으면 그 안에서 민다)
  useGrow(codeRef, code ?? data?.script.code ?? "", 60);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    api
      .taskScript(id)
      .then((d) => {
        setData(d);
        setMissing(false);
      })
      .catch((e: unknown) => {
        if (e instanceof NotFoundError) setMissing(true);
        else err.current(e);
      });
  }, [id]);
  useEffect(() => load(), [load, signal]);
  useEffect(() => {
    setCode(null);
    setName(null);
  }, [id]);
  if (missing)
    return (
      <article className="ws-page tasks">
        <Head title="대본" />
        <EmptyLine sentence="이 대본을 찾을 수 없어요." action={<WordLink label="맡긴 일로" href={TASKS_HASH} />} />
      </article>
    );
  if (!data)
    return (
      <article className="ws-page tasks">
        <Head title={" "} />
        <Wait />
      </article>
    );
  const { script, runs } = data;
  const curCode = code ?? script.code;
  const curName = name ?? script.name;
  const dirty = curCode !== script.code || curName.trim() !== script.name;
  const running = runs[0]?.status === "running";
  const save = () => {
    setBusy("save");
    api
      .taskScriptEdit(script.id, { name: curName.trim(), code: curCode })
      .then(() => {
        setCode(null);
        setName(null);
        load();
        onListChanged();
        toast("대본을 고쳤어요", { tone: "success", key: "task-script" });
      })
      .catch(onError)
      .finally(() => setBusy(""));
  };
  const run = () => {
    setBusy("run");
    api
      .taskScriptRun(script.id)
      .then(() => {
        load();
        onListChanged();
      })
      .catch(onError)
      .finally(() => setBusy(""));
  };
  const del = () => {
    if (!confirm(`「${script.name}」 대본을 지울까요? 실행 기록도 함께 지워져요.`)) return;
    setBusy("delete");
    api
      .taskScriptDelete(script.id)
      .then(() => {
        onListChanged();
        location.hash = TASKS_HASH;
      })
      .catch(onError)
      .finally(() => setBusy(""));
  };
  return (
    <article className="ws-page tasks tasks--script" aria-label={script.name}>
      <Head
        eyebrow={join(["대본", profileLabel(profiles, script.account)])}
        title={script.name}
        size={script.name.length > 18 ? "title" : "display"}
        below={
          <p className="tasks-head__state">
            {runs[0] && <StateText state={runState(runs[0].status)}>{runs[0].status === "ok" ? "지난번 성공" : runs[0].status === "failed" ? "지난번 실패" : "도는 중"}</StateText>}
            <span className="t-caption">{dayTime(script.updatedAt)} 고침</span>
          </p>
        }
      />
      <div className="tasks-script">
        <Field label="이름" value={curName} onChange={(v) => setName(v.slice(0, 80))} />
        <div className="tasks-script__code">
          <label className="t-label tasks-script__label" htmlFor={`tasks-code-${script.id}`}>
            대본 · JavaScript, 한 번에 120초까지
          </label>
          <textarea
            id={`tasks-code-${script.id}`}
            ref={codeRef}
            className="tasks-code"
            value={curCode}
            spellCheck={false}
            onChange={(e) => setCode(e.target.value)}
            rows={4}
          />
        </div>
        <WordLinks
          className="tasks-script__acts"
          items={[
            { label: busy === "save" ? "저장하는 중" : "저장", disabled: !dirty || !!busy || !curName.trim() || !curCode.trim(), onClick: save },
            ...(dirty
              ? [
                  {
                    label: "되돌리기",
                    onClick: () => {
                      setCode(null);
                      setName(null);
                    },
                  },
                ]
              : []),
            ...(script.chatId ? [{ label: "만든 대화", href: taskChatHash(script.chatId) }] : []),
            { label: busy === "delete" ? "지우는 중" : "지우기", disabled: !!busy || running, onClick: del },
          ]}
        />
        <div className="tasks-script__go">
          <Button busy={busy === "run"} disabled={!available || running || dirty || !!busy} onClick={run}>
            실행
          </Button>
          <p className="t-caption tasks-script__after">{!available ? "지금은 Aside 에 닿지 않아 돌릴 수 없어요." : dirty ? "고친 것을 먼저 저장해 주세요." : "Aside 브라우저에서 이 대본을 돌려요."}</p>
        </div>
      </div>
      <Chapter title="실행 기록" meta={runs.length ? `${runs.length}번` : undefined} className="tasks-ch">
        {runs.length === 0 ? <p className="t-caption tasks-script__none">아직 돌린 적이 없어요.</p> : <ul className="tasks-runs">{runs.map((r) => <RunItem key={r.id} r={r} now={now} />)}</ul>}
      </Chapter>
    </article>
  );
}

// ── 마스터 ─────────────────────────────

/** 마스터 모델 고르기 칸에 보일 것(OpenRouter 이름 — 다른 것은 직접 써도 된다) */
export const MASTER_MODELS = ["anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5", "anthropic/claude-opus-5.5", "deepseek/deepseek-v4.1-flash", "google/gemini-3.7-flash"];

const KO_COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];

/** 맡김 묶음: 마스터가 한 번에 맡긴 것들을 줄로 — 누구에게 · 무엇을 · 그 대화 상태(누르면 그 대화로) */
function Dispatch({ cards, chats }: { cards: { id: number; card: NonNullable<MasterLine["card"]> }[]; chats: Map<string, TaskChat> }) {
  const ok = cards.filter((x) => x.card.ok && x.card.kind === "assign").length;
  return (
    <li className="tasks-disp" aria-label={ok ? `${ok}곳에 맡김` : "마스터가 한 일"}>
      {ok > 0 && <p className="t-label tasks-disp__head">{KO_COUNT[ok] ?? ok} 곳에 맡김</p>}
      <ul className="tasks-lines">
        {cards.map(({ id, card }) => {
          const chat = card.chatId ? chats.get(card.chatId) : undefined;
          const verb = !card.ok ? "못 함" : card.kind === "follow_up" ? "이어서" : card.kind === "stop" ? "멈춤" : "";
          const who = join([card.profile ?? "?", verb]);
          const task = card.task || (card.ok ? "" : "까닭 없음");
          if (card.chatId && card.ok) return <TaskRow key={id} href={taskChatHash(card.chatId)} title={task} state={chat ? chatState(chat.status) : undefined} last={who} />;
          return (
            <li key={id} className="tasks-line">
              <span className="tasks-line__in">
                <span className="tasks-line__top">
                  <span className="tasks-line__title t-body-strong">{task}</span>
                  {!card.ok && <StateText state="check" />}
                </span>
                <span className="tasks-line__last t-caption">{who}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </li>
  );
}

/** 마스터 줄 → 그릴 것: 잇달아 나온 도구 줄(카드 있는 것)은 맡김 묶음 하나로 */
type MasterItem = { kind: "line"; l: MasterLine } | { kind: "disp"; id: number; cards: { id: number; card: NonNullable<MasterLine["card"]> }[] };
export function masterItems(lines: MasterLine[]): MasterItem[] {
  const out: MasterItem[] = [];
  for (const l of lines) {
    if (l.role === "tool") {
      if (!l.card) continue;
      const last = out.at(-1);
      if (last?.kind === "disp") last.cards.push({ id: l.id, card: l.card });
      else out.push({ kind: "disp", id: l.id, cards: [{ id: l.id, card: l.card }] });
      continue;
    }
    // 도구를 부르며 쓴 글은 core 가 비워 보낸다 — 빈 글은 묶음을 끊지 않는다
    if (l.role === "master" && !l.text.trim()) continue;
    out.push({ kind: "line", l });
  }
  return out;
}

export function MasterView({ signal, list, onError }: { signal: number; list: TaskListData | null; onError: (e: unknown) => void }) {
  const [data, setData] = useState<{ lines: MasterLine[]; running: boolean; model: string; keyReady: boolean } | null>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [model, setModel] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    api
      .master()
      .then(setData)
      .catch((e: unknown) => err.current(e));
  }, []);
  useEffect(() => load(), [load, signal]);
  const count = data ? data.lines.length + (data.running ? 1 : 0) : 0;
  useScrollOnMore(end, count, !!data?.running);
  if (!data)
    return (
      <article className="ws-page tasks">
        <Head eyebrow="여러 프로필에 나눠 맡기기" title="마스터" />
        <Wait />
      </article>
    );
  const chats = new Map((list?.chats ?? []).map((c) => [c.id, c]));
  const act = (p: Promise<unknown>, done?: string) =>
    p
      .then(() => {
        if (done) toast(done, { tone: "info", key: "master-act" });
        load();
      })
      .catch(onError);
  return (
    <article className="ws-page tasks tasks--chat" aria-label="마스터">
      <Head
        eyebrow="여러 프로필에 나눠 맡기기"
        title="마스터"
        below={
          <WordLinks
            className="tasks-head__links"
            items={[
              {
                label: "모델",
                current: modelOpen,
                onClick: () => {
                  setModel(data.model);
                  setModelOpen((v) => !v);
                },
              },
              { label: "새로 시작", disabled: data.running, onClick: () => void act(api.masterReset(), "새로 시작해요. 앞 대화는 화면에만 남아요.") },
            ]}
          />
        }
      />
      {modelOpen && (
        <form
          className="tasks-model"
          onSubmit={(e) => {
            e.preventDefault();
            void act(api.masterModel(model.trim()), "모델을 바꿨어요").then(() => setModelOpen(false));
          }}
        >
          <p className="t-caption tasks-model__now">지금 모델 · {data.model}</p>
          <Field label="OpenRouter 모델" value={model} onChange={setModel} onSubmit={() => undefined} />
          <WordLinks
            className="tasks-model__picks"
            items={MASTER_MODELS.map((m) => ({ label: m.split("/")[1] ?? m, current: model.trim() === m, onClick: () => setModel(m) }))}
          />
          <WordLinks
            items={[
              { label: "바꾸기", seal: true, disabled: !model.trim() || model.trim() === data.model, onClick: () => void act(api.masterModel(model.trim()), "모델을 바꿨어요").then(() => setModelOpen(false)) },
              { label: "그만", onClick: () => setModelOpen(false) },
            ]}
          />
        </form>
      )}
      {!data.keyReady && (
        <p className="tasks-key">
          <span className="t-label t-seal">확인 필요</span>
          <span className="t-caption">
            OpenRouter 키가 없어요. 맥 Keychain 에 <code>otto-aside-openrouter</code> 항목(계정 otto, 값은 base64)을 넣어 주세요.
          </span>
        </p>
      )}
      {data.lines.length === 0 ? (
        <EmptyLine sentence="무엇을 나눠 맡길까요?" sub="마스터가 프로필마다 Aside 를 열어 일을 시키고, 모두 끝나면 결과를 모아 여기에 써요." />
      ) : (
        <ol className="tasks-talk">
          {masterItems(data.lines).map((it) =>
            it.kind === "disp" ? (
              <Dispatch key={`d${it.id}`} cards={it.cards} chats={chats} />
            ) : it.l.role === "me" ? (
              <li key={it.l.id} className="tasks-me">
                <p className="tasks-me__chip t-ui">{it.l.text}</p>
                <span className="t-caption tasks-me__time">{clock(it.l.createdAt)}</span>
              </li>
            ) : it.l.role === "event" ? (
              <li key={it.l.id} className="tasks-note">
                <span className="t-caption">{it.l.text}</span>
              </li>
            ) : (
              <li key={it.l.id} className="tasks-said">
                <p className="t-label tasks-said__who">마스터 · {clock(it.l.createdAt)}</p>
                <div className="tasks-md t-body">
                  <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
                    {it.l.text}
                  </Markdown>
                </div>
              </li>
            ),
          )}
          {data.running && <Working since={null} label="나눠 맡기는 중" />}
        </ol>
      )}
      <div ref={end} className="tasks-end">
        <TaskLine
          draftKey="tasks:master"
          label="마스터에게 시킬 일"
          placeholder="마스터에게 시킬 일"
          disabled={data.running || !data.keyReady}
          onSend={(t) => void act(api.masterSay(t))}
        />
        {data.running && (
          <p className="tasks-end__stop">
            <WordLink label="멈추기" onClick={() => void act(api.masterStop(), "멈추라고 했어요")} />
          </p>
        )}
      </div>
    </article>
  );
}

/** 맡긴 일 자리: 목록(폰·넓은 화면 같음) · 새로 맡기기 · 대화 · 대본 · 마스터 */
export function TasksSpace({
  route,
  list,
  signal,
  now,
  onListChanged,
  onError,
}: {
  route: { chat?: string; script?: number; fresh?: boolean; master?: boolean };
  list: TaskListData | null;
  /** 옛 꼴 맞춤(넓은 화면도 목록이 첫 자리다 — docs/open-items/J1-1.md) */
  wide?: boolean;
  signal: number;
  now: number;
  onListChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const available = list?.available ?? true;
  const profiles = list?.profiles ?? null;
  const projects = useProjects();
  if (route.master) return <MasterView signal={signal} list={list} onError={onError} />;
  if (route.chat) return <TaskChatView key={route.chat} id={route.chat} signal={signal} now={now} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  if (route.script !== undefined)
    return <TaskScriptView key={route.script} id={route.script} signal={signal} now={now} available={available} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  if (route.fresh) return <TaskNew available={available} list={list} now={now} onError={onError} />;
  return <TaskList data={list} current={route} now={now} projects={projects} onReload={onListChanged} />;
}
