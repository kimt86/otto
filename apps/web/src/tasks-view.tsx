// 심부름(Aside 맡긴 일)의 대화·대본·자세히 맡기기 — #/errands/…(tasks-nav.ts). 첫 화면(목록)은 O-31 부터 errands.tsx ErrandsHome.
// docs/design.md §3 부품과 §5.4 작업실 말투로 새로 짠 화면(J1-1, 2026-12-09). 아래 「목록(TaskList)」 설명은 옛 판(O-31 전) 기록이다.
// 모양은 옛 화면(떠 있는 + 단추·회색 판 줄·색 상태 점·테두리 입력창)에서 아무것도 가져오지 않았다. 자료·호출은 tasks-model.ts·api.ts 그대로.
//   목록(TaskList): display 「맡긴 일」 + OTTO 문장(「확인할 일」을 누르면 그 장으로) + 낱말 링크(새로 맡기기 · 새로 읽기)
//     → 인주 label 장 「확인 필요 n」(맨 위, §5.4) → 장 「도는 중」 → 장 「지난 일」(프로필이 둘 이상이면 label 소제목) → 장 「대본」.
//     줄 = 제목(body-strong) + 상태 낱말(도는 중 + 숨쉬는 점 / 끝남 ink-3 / 확인 필요 인주 / 멈춤) + caption 한 줄(프로필 · 프로젝트 · 언제).
//   새로 맡기기(TaskNew): display 질문 「무엇을 맡길까요?」 아래 명조 밑줄 입력 한 칸(글이 있으면 밑줄 오른쪽 인주 ↑ — 폰에서 키보드 위로 바로 보냄)
//     → 「누구에게」 낱말 고르기 → 「어느 프로젝트」 한 줄(「OTTO 권함 · 바꾸기」, 누르면 최근 넷 + 더 보기) → 주 단추 「~에게 맡기기」.
//     프로젝트를 「OTTO 권함」(기본)으로 두면 보낼 때 권함을 받아 OTTO 문장(Lead)으로 한 번 묻는다(권함이 없으면 「그 밖」으로 바로, O-19).
//   대화(TaskChatView): 머리에 상태 낱말 + (확인 필요면) 까닭 한 줄 + 낱말 「이어서 말하기」(입력으로 뛰어 초점). 도는 중·확인 필요면 마지막 줄로 열린다.
//     내 말은 오른쪽 paper-sunk 칩, Aside 답은 왼쪽 본문 + label 「Aside · 시각」. 도는 중이면 숨쉬는 점 + 지난 시간(중간 글이 마지막 답과 같으면 뺀다).
//     입력은 지면 끝 밑줄 한 줄(TaskLine): 도는 중이면 끼어들기(steer), 끝났으면 이어 말하기. 답에 ```js 가 있으면 낱말 「대본으로 저장」.
//   대본(TaskScriptView): 이름 Field · 코드(paper-sunk 바닥, mono, 글 따라 자라는 높이) · 낱말 링크(저장 · 되돌리기 · 만든 대화 · 지우기) · 주 단추 「실행」 · 장 「실행 기록」.
//   마스터(여러 프로필에 나눠 맡기기)는 O-33(2026-12-11)에 뺐다 — 저장해 둔 맡길 곳이 「master」면 기본 프로필로 돌아간다.
// 바뀌면 core 가 tasks.updated · tasks.script_updated 를 내고 App 이 signal 을 올린다(다시 읽음).
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef, type ReactNode } from "react";
import Markdown from "react-markdown";
import { api, NotFoundError, type AsideProfiles, type AsideRoutine, type AsideProjectPick, type Project, type TaskChat, type TaskMessage, type TaskScript, type TaskScriptRun } from "./api.ts";
import { CodeBlock } from "./code-block.tsx";
import { MD_PLUGINS } from "./markdown-links.ts";
import { DictateButton } from "./dictate-button.tsx";
import { drafts, useDraft } from "./drafts.ts";
import { TASKS_HASH, TASKS_NEW_HASH, taskChatHash, taskScriptHash } from "./tasks-nav.ts";
import { CHECK_WORD, seenByOpening, errandState } from "./errands-model.ts";
import { ago } from "./sessions.tsx";
import {
  asideImageSrc,
  durationText,
  extractScripts,
  ofProfile,
  pickProfile,
  profileName,
  PROJECT_AUTO,
  PROJECT_NONE,
  projectIdOf,
  scriptName,
  shownProfiles,
} from "./tasks-model.ts";
import { Button, Chapter, EmptyLine, Field, Icon, Lead, WordLink, WordLinks, type WordLinkProps } from "./design/index.ts";
import { toast } from "./ui/index.ts";
import { language, t as tr, useT } from "./i18n.ts";
import "./tasks.css";

export interface TaskListData {
  available: boolean;
  chats: TaskChat[];
  scripts: TaskScript[];
  /** Aside 프로필(못 읽으면 null — 프로필 묶음 없이 한 장) */
  profiles?: AsideProfiles | null;
  /** Aside 루틴(O-45). 못 읽으면(옛 core 등) 없음 */
  routines?: AsideRoutine[];
}

/** 목록 읽기(App 이 한 번). signal 이 오르면 다시 읽는다. 프로필은 공간에 들어올 때 한 번 */
export function useTaskList(signal: number, on: boolean, onError: (e: unknown) => void): { data: TaskListData | null; reload: () => void } {
  const [list, setList] = useState<Omit<TaskListData, "profiles" | "routines"> | null>(null);
  const [profiles, setProfiles] = useState<AsideProfiles | null>(null);
  const [routines, setRoutines] = useState<AsideRoutine[]>([]);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    api
      .asideRoutines()
      .then((r) => setRoutines(r.routines))
      .catch(() => {});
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
  return { data: list ? { ...list, profiles, routines } : null, reload: load };
}

// ── 맡길 곳(프로필 — 이 기기에 기억) ──
const PROFILE_KEY = "otto.aside.profile";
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
 * 맡길 곳과 보일 프로필들: 저장한 프로필 → 기본 프로필 → 열린 첫 프로필.
 * 마스터를 뺀 O-33 전에 저장한 「master」는 프로필에 없으니 기본 프로필로 돌아간다. 프로필을 못 읽으면 null(core 가 기본 계정으로).
 */
export function useAsideTarget(data: TaskListData | null): { target: string | null; shown: AsideProfiles["profiles"]; p: AsideProfiles | null } {
  const saved = useSyncExternalStore(subscribeProfile, savedProfile, () => null);
  const p = data?.profiles ?? null;
  if (!data || !p) return { target: null, shown: [], p };
  const shown = listedProfiles(data, p);
  return { target: pickProfile(saved, shown, p.defaultAccount), shown, p };
}

const listedProfiles = (data: TaskListData, p: AsideProfiles) => shownProfiles(p, [...data.chats, ...data.scripts, ...(data.routines ?? [])].map((x) => x.account));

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
export const TASK_WORD: Record<TaskState, string> = {
  get running() {
    return tr("errands.taskRunning");
  },
  get done() {
    return tr("errands.taskDone");
  },
  get check() {
    return tr("errands.taskCheck");
  },
  get stopped() {
    return tr("errands.taskStopped");
  },
};
/** 대화 → 상태 낱말(core 심부름 사실 state 가 있으면 그것 — 물음으로 끝난 답도 확인 필요) */
const chatState = (c: Pick<TaskChat, "status" | "state">): TaskState => errandState(c);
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

const loc = () => (language() === "en" ? "en-US" : "ko-KR");
const clock = (iso: string) => new Date(iso).toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit", hour12: false });
const dayTime = (iso: string) => new Date(iso).toLocaleString(loc(), { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const sinceText = (sec: number) => (sec < 60 ? tr("errands.secs", { n: sec }) : tr("errands.minSecs", { m: Math.floor(sec / 60), s: sec % 60 }));
const join = (xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(" · ");

/** 지면 머리: 위 label(맡긴 일 · …) + 명조 표제 + 아래 한 줄(상태·낱말 링크) */
export function Head({ crumb = true, eyebrow, title, size = "display", below }: { crumb?: boolean; eyebrow?: string; title: ReactNode; size?: "display" | "title"; below?: ReactNode }) {
  const t = useT();
  return (
    <header className="tasks-head">
      <p className="t-label tasks-head__eyebrow">
        {crumb ? (
          <a className="tasks-head__crumb" href={TASKS_HASH}>
            {t("errands.pageLabel")}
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
const Wait = () => <div className="tasks-wait" aria-busy="true" aria-label={useT()("errands.reading")} />;

// ── 목록 ─────────────────────────────

const SOURCE_WORD: Record<TaskChat["source"], string> = {
  otto: "",
  get aside() {
    return tr("errands.sourceAside");
  },
};


/** 새로 읽기: 맥의 Aside 에서 직접 한 대화를 지금 가져온다 */
export function useSync(onReload?: () => void): WordLinkProps {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return {
    label: busy ? t("errands.reading") : t("errands.sync"),
    ariaLabel: t("errands.syncLabel"),
    disabled: busy,
    onClick: () => {
      setBusy(true);
      api
        .asideSync()
        .then((r) => {
          onReload?.();
          const n = r.added + r.updated;
          toast(n ? tr("errands.synced", { count: n }) : tr("errands.syncNone"), { tone: r.failed ? "warn" : "info", key: "aside-sync", ...(r.failed ? { body: tr("errands.syncSomeFailed", { count: r.failed }) } : {}) });
        })
        .catch(() => toast(tr("errands.syncFailed"), { tone: "warn", key: "aside-sync" }))
        .finally(() => setBusy(false));
    },
  };
}

// 한국어 셈 낱말(영어는 숫자 그대로)
const COUNT_WORD = ["", "하나", "둘", "셋", "넷", "다섯", "여섯", "일곱", "여덟", "아홉", "열"]; // i18n-ignore
/** 1~10 은 낱말(하나·둘…), 그 위는 「11개」. 영어는 숫자 */
export const countWord = (n: number) => (language() === "en" ? String(n) : (COUNT_WORD[n] ?? `${n}개`)); // i18n-ignore

// ── 입력 한 줄(지면 끝) ─────────────────────────────

export const coarse = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

/** 글 높이만큼 자라는 입력(최대 줄 수까지) */
export function useGrow(el: React.RefObject<HTMLTextAreaElement | null>, value: string, max = 5) {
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
  const t = useT();
  const [text, setText] = useDraft(draftKey);
  const ref = useRef<HTMLTextAreaElement>(null);
  useGrow(ref, text);
  const send = () => {
    const body = text.trim();
    if (!body || disabled) return;
    onSend(body);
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
        <button type="submit" className="tasks-say__send" aria-label={t("errands.sendLabel")} disabled={disabled}>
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
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  const [all, setAll] = useState(false);
  if (pending)
    return (
      <div className="tasks-ask" role="group" aria-label={t("errands.ottoPick")}>
        <Lead
          after={
            <WordLinks
              items={[
                ...pending.picks.map((x) => ({ label: x.name, seal: true, disabled: !!disabled, onClick: () => onPick(x.id), ...(x.why.length ? { ariaLabel: t("errands.overlapWords", { name: x.name, words: x.why.join(", ") }) } : {}) })),
                { label: t("errands.toOther"), disabled: !!disabled, onClick: () => onPick(null) },
                { label: t("errands.cancel"), disabled: !!disabled, onClick: onCancel },
              ]}
            />
          }
        >
          {[t("errands.askWhichProject"), pending.picks.length > 1 ? t("errands.overlapMany") : t("errands.overlapOne")]}
        </Lead>
      </div>
    );
  const chosen = value === PROJECT_AUTO ? t("errands.ottoPick") : value === PROJECT_NONE ? t("errands.other") : (projects.find((x) => x.key === value)?.name ?? t("errands.ottoPick"));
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
        {t("errands.whichProject")}
      </h2>
      {!open ? (
        <WordLinks
          className="tasks-pick__words"
          items={[
            { label: chosen, current: true, disabled: !!disabled, onClick: () => setOpen(true) },
            { label: t("errands.change"), disabled: !!disabled, onClick: () => setOpen(true) },
          ]}
        />
      ) : (
        <div className="tasks-pick__clip">
          <WordLinks
            className="tasks-pick__words tasks-pick__words--all"
            items={[
              { label: t("errands.ottoPick"), current: value === PROJECT_AUTO, disabled: !!disabled, onClick: () => onChange(PROJECT_AUTO) },
              { label: t("errands.other"), ariaLabel: t("errands.otherLabel"), current: value === PROJECT_NONE, disabled: !!disabled, onClick: () => onChange(PROJECT_NONE) },
              ...list.map((x) => ({ label: x.name, current: value === x.key, disabled: !!disabled, onClick: () => onChange(x.key) })),
              ...(hidden > 0 ? [{ label: t("errands.showMore", { count: hidden }), onClick: () => setAll(true) }] : []),
            ]}
          />
        </div>
      )}
      <p className="t-caption tasks-pick__note">{value === PROJECT_AUTO ? t("errands.pickAutoNote") : value === PROJECT_NONE ? t("errands.pickNoneNote") : t("errands.pickProjectNote")}</p>
    </section>
  );
}

/** 새로 맡기기: 무엇을(명조 밑줄 입력) → 누구에게 → 어느 프로젝트 → 주 단추 「맡기기」 */
export function TaskNew({ available, list, now, onError }: { available: boolean; list: TaskListData | null; now: number; onError: (e: unknown) => void }) {
  const t = useT();
  const [text, setText] = useDraft("tasks:new");
  const area = useRef<HTMLTextAreaElement>(null);
  useGrow(area, text, 8);
  const [busy, setBusy] = useState(false);
  const projects = useProjects();
  const [proj, setProj] = useState<string>(PROJECT_AUTO);
  const [pending, setPending] = useState<{ text: string; picks: AsideProjectPick[] } | null>(null);
  const { target, shown, p } = useAsideTarget(list);
  const cur = p?.profiles.find((x) => x.account === target) ?? null;
  const curName = cur ? profileName(cur, shown).name : "";
  const closed = !!cur && !cur.connected;
  const def = p?.defaultAccount ?? null;
  const chats = list?.chats ?? [];
  const blocked = !available || closed || (!target && !!p);
  const start = (body: string, projectId: string | null) =>
    api.taskStart(body, target, projectId).then(({ chat }) => {
      setPending(null);
      setText("");
      location.hash = taskChatHash(chat.id);
    });
  const send = () => {
    const body = text.trim();
    if (!body || busy || blocked || pending) return;
    setBusy(true);
    let work: Promise<unknown>;
    if (proj === PROJECT_AUTO)
      work = api
        .asideProjectSuggest(body)
        .catch(() => ({ picks: [] as AsideProjectPick[] }))
        .then(({ picks }) => (picks.length ? setPending({ text: body, picks }) : start(body, null)));
    else work = start(body, projectIdOf(proj));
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
    if (!x.connected) return t("errands.profileClosed");
    const mine = ofProfile(chats, x.account, def);
    const run = mine.filter((c) => c.status === "running").length;
    if (run) return t("errands.profileRunning", { count: run });
    const last = mine.reduce<string | null>((a, c) => (!a || c.updatedAt > a ? c.updatedAt : a), null);
    return last ? t("errands.profileLast", { ago: ago(last, now) }) : t("errands.profileNone");
  };
  const whoNote = cur ? profileNote(cur) : "";
  return (
    <article className="ws-page tasks tasks--new" aria-label={t("errands.newTitle")}>
      <Head eyebrow={t("errands.newTitle")} title={t("errands.newQuestion")} />
      <form
        className="tasks-new"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <div className="tasks-new__what">
          <label className="d-sr" htmlFor="tasks-new-text">
            {t("errands.newLabel")}
          </label>
          <textarea
            id="tasks-new-text"
            ref={area}
            className="tasks-new__input t-lead"
            rows={2}
            value={text}
            placeholder={t("errands.newPlaceholder")}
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
            <button type="submit" className="tasks-say__send tasks-new__send" aria-label={curName ? t("errands.assignTo", { who: curName }) : t("errands.assign")} disabled={busy || blocked}>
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
            {shown.length > 0 && (
              <section className="tasks-pick" aria-labelledby="tasks-pick-who">
                <h2 className="t-label tasks-pick__name" id="tasks-pick-who">
                  {t("errands.toWhom")}
                </h2>
                <WordLinks
                  className="tasks-pick__words"
                  items={shown.map((x) => ({ label: profileName(x, shown).name, current: target === x.account, onClick: () => chooseProfile(x.account) }))}
                />
                {whoNote && <p className={`t-caption tasks-pick__note${closed ? " t-seal" : ""}`}>{whoNote}</p>}
              </section>
            )}
            <ProjectPicker
              projects={[...projects].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0)).map((x) => ({ key: x.key, name: x.name }))}
              value={proj}
              onChange={setProj}
              pending={pending}
              onPick={pick}
              onCancel={() => setPending(null)}
              disabled={busy}
            />
            {!available && <p className="t-caption tasks-new__note">{t("errands.newUnavailable")}</p>}
            {!pending && (
              <div className="tasks-new__go">
                <Button type="submit" busy={busy} disabled={!text.trim() || blocked}>
                  {curName ? t("errands.assignTo", { who: curName }) : t("errands.assign")}
                </Button>
                <p className="t-caption tasks-new__after">{t("errands.newAfter")}</p>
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
  const t = useT();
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
        toast(t("errands.scriptKept"), { tone: "success", body: script.name, key: "task-script" });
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
          label: codes.length > 1 ? t("errands.saveScriptN", { n: i + 1 }) : t("errands.saveScript"),
          onClick: () => {
            setName(scriptName(title, i, codes.length));
            setOpen(i);
          },
        }))}
      />
    );
  return (
    <div className="tasks-said__save">
      <Field label={t("errands.scriptName")} value={name} onChange={(v) => setName(v.slice(0, 80))} onSubmit={() => save(open)} autoFocus />
      <WordLinks
        items={[
          { label: busy ? t("errands.keeping") : t("errands.save"), seal: true, disabled: busy || !name.trim(), onClick: () => save(open) },
          { label: t("errands.cancel"), onClick: () => setOpen(null) },
        ]}
      />
    </div>
  );
}

export function TaskMessageView({ m, title, chatId, onSaved, onError }: { m: TaskMessage; title: string; chatId: string; onSaved: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  if (m.role === "me")
    return (
      <li className={`tasks-me${m.kind === "steer" ? " tasks-me--steer" : ""}`}>
        <p className="tasks-me__chip t-ui">
          {m.kind === "steer" && <span className="t-label tasks-me__tag">{t("errands.steerTag")}</span>}
          {m.text}
        </p>
        <span className="t-caption tasks-me__time">{clock(m.createdAt)}</span>
      </li>
    );
  if (m.kind === "error")
    return (
      <li className="tasks-note tasks-note--bad" role="alert">
        <span className="t-label t-seal">{t("errands.taskCheck")}</span>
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
 * 말이 늘면 끝(입력 줄)이 보이게. 처음 열 때는 atEnd 면 끝에서, 아니면 머리부터.
 * 심부름 대화는 늘 끝(최신 말 + 입력 줄)에서 연다 — 2026-12-20 폰 보고 「맨 위부터 보여 명령하려면 계속 내려야 해」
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
function Working({ since, text, label: given }: { since: string | null; text?: string | null; label?: string }) {
  const t = useT();
  const label = given ?? t("errands.runRunning");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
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

/**
 * 심부름 손질(O-45): 낱말 「고정하기/고정 풀기」 · 「이름 바꾸기」. 이름은 그 자리에서 적는다(Enter 로 저장).
 * 목록 줄의 ⋯ 아래와 대화 머리가 같은 것을 쓴다.
 */
export function ErrandTools({ chat, onChanged, onError, onDone }: { chat: Pick<TaskChat, "id" | "title" | "pinnedAt">; onChanged: () => void; onError: (e: unknown) => void; onDone?: () => void }) {
  const t = useT();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const edit = (patch: { title?: string; pinned?: boolean }, said: string) => {
    setBusy(true);
    api
      .errandEdit(chat.id, patch)
      .then(() => {
        toast(said, { tone: "success", key: "errand-edit" });
        setName(null);
        onChanged();
        onDone?.();
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };
  if (name === null)
    return (
      <WordLinks
        className="errand-tools"
        items={[
          { label: chat.pinnedAt ? t("errands.unpin") : t("errands.pin"), disabled: busy, onClick: () => edit({ pinned: !chat.pinnedAt }, chat.pinnedAt ? t("errands.unpinned") : t("errands.pinnedTop")) },
          { label: t("errands.rename"), disabled: busy, onClick: () => setName(chat.title) },
        ]}
      />
    );
  const next = name.trim();
  const save = () => {
    if (!next || busy) return;
    if (next === chat.title) setName(null);
    else edit({ title: next }, t("errands.renamed"));
  };
  return (
    <div className="errand-tools errand-tools--name">
      <Field label={t("errands.errandName")} value={name} onChange={(v) => setName(v.slice(0, 80))} onSubmit={save} autoFocus note={t("errands.renameNote")} />
      <WordLinks
        items={[
          { label: busy ? t("errands.renaming") : t("errands.save"), seal: true, disabled: busy || !next, onClick: save },
          { label: t("errands.cancel"), onClick: () => setName(null) },
        ]}
      />
    </div>
  );
}

/**
 * 대화 머리: 눈썹 글 · 표제 · 상태 낱말 줄. 확인 필요면 까닭 한 줄(실패 까닭 · Aside 의 물음) + 낱말 「이어서 말하기」(입력으로 뛴다) · 「확인함」.
 * 끝났으면 결과 한 줄을 표제 아래 lead 로(O-31 — 「결과 요약이 위에」). 결제·보내기·로그인 물음은 답을 보내야만 Aside 가 이어 간다(caption 으로 밝힘).
 */
export function ChatHead({ chat, profiles, onStop, onJump, onSeen, tools }: { chat: TaskChat; profiles?: AsideProfiles | null | undefined; onStop?: () => void; onJump?: () => void; onSeen?: () => void; tools?: ReactNode }) {
  const t = useT();
  const running = chat.status === "running";
  const state = chatState(chat);
  const gone = isGoneChat(chat);
  // 실패는 열어 보면 확인한 것이 된다(O-96) — 그래도 까닭과 「이어서 말하기」는 그 자리에 남는다
  const failedSeen = state === "done" && !!chat.settled && chat.why === "failed";
  const why = failedSeen ? chat.error : state === "check" ? (chat.why === "failed" || !chat.why ? chat.error : chat.ask) : null;
  const word = state === "check" && chat.why ? `${TASK_WORD.check} · ${CHECK_WORD[chat.why]}` : failedSeen ? CHECK_WORD.failed : undefined;
  return (
    <Head
      eyebrow={join([profileLabel(profiles, chat.account), SOURCE_WORD[chat.source]])}
      title={chat.title}
      size={chat.title.length > 18 ? "title" : "display"}
      below={
        <>
          <p className="tasks-head__state">
            {!running && <StateText state={state}>{word}</StateText>}
            <span className="t-caption">{t("errands.startedAt", { when: dayTime(chat.createdAt) })}</span>
            {running && <WordLink label={t("errands.stop")} {...(onStop ? { onClick: onStop } : {})} />}
            {(state === "check" || failedSeen) && !gone && <WordLink label={chat.why === "failed" || !chat.why ? t("errands.continue") : t("errands.reply")} {...(onJump ? { onClick: onJump } : {})} />}
            {state === "check" && onSeen && <WordLink label={t("errands.seen")} ariaLabel={t("errands.seenLabel")} onClick={onSeen} />}
          </p>
          {why && <p className={`t-body tasks-head__why${chat.why === "asks" || chat.why === "consent" ? " tasks-head__why--ask" : ""}`}>{why}</p>}
          {state === "check" && chat.why === "consent" && <p className="t-caption tasks-head__note">{t("errands.consentNote")}</p>}
          {state !== "check" && !running && chat.result && <p className="t-lead tasks-result">{chat.result}</p>}
          {tools}
        </>
      }
    />
  );
}

export function TaskChatView({ id, signal, profiles, onListChanged, onError }: { id: string; signal: number; now?: number; profiles?: AsideProfiles | null; onListChanged: () => void; onError: (e: unknown) => void }) {
  const t = useT();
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
  // 실패한 일은 열어 보는 것이 확인이다(O-96) — 따로 「확인함」을 누르지 않아도 자리의 수가 내려간다. 화면이 보일 때만, 같은 차례는 한 번
  const seenAt = useRef("");
  const fresh = data && seenByOpening(data.chat) ? data.chat.updatedAt : "";
  useEffect(() => {
    if (!fresh) return;
    const see = () => {
      if (document.visibilityState !== "visible" || seenAt.current === fresh) return;
      seenAt.current = fresh;
      // 못 적었으면(끊김) 다음에 열 때 다시 — 수가 그대로인 것으로 보인다
      api.errandSeen(id).catch(() => (seenAt.current = ""));
    };
    see();
    document.addEventListener("visibilitychange", see);
    return () => document.removeEventListener("visibilitychange", see);
  }, [fresh, id]);
  // 새 말이 오면 끝(입력 줄)이 보이게. 처음 열 때도 끝(최신 말 + 입력 줄)에서 연다
  const count = data ? data.messages.length + (data.chat.progress ? 1 : 0) : 0;
  useScrollOnMore(end, count, true);

  if (missing)
    return (
      <article className="ws-page tasks">
        <Head title={t("errands.chatTitle")} />
        <EmptyLine sentence={t("errands.chatMissing")} action={<WordLink label={t("errands.toErrands")} href={TASKS_HASH} />} />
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
  // Aside 가 묻고 끝냈으면(심부름 확인 필요 · 물음/승인) 입력은 「답하기」
  const asked = chatState(chat) === "check" && (chat.why === "asks" || chat.why === "consent");
  return (
    <article className="ws-page tasks tasks--chat" aria-label={chat.title}>
      <ChatHead
        chat={chat}
        profiles={profiles}
        onStop={() => void act(api.taskStop(chat.id), t("errands.stopAsked"))}
        onJump={() => focusLine(draftKey)}
        onSeen={() => void act(api.errandSeen(chat.id), t("errands.movedDone"))}
        tools={
          <ErrandTools
            chat={chat}
            onChanged={() => {
              load();
              onListChanged();
            }}
            onError={onError}
          />
        }
      />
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
            label={running ? t("errands.steer") : asked ? t("errands.replyAside") : t("errands.continue")}
            placeholder={running ? t("errands.steer") : asked ? t("errands.replyAside") : t("errands.continue")}
            onSend={(said) => void (running ? act(api.taskSteer(chat.id, said), t("errands.steered")) : act(api.taskSay(chat.id, said)))}
          />
        )}
      </div>
    </article>
  );
}

/** core tasks/service.ts ASIDE_GONE 과 같은 글 — Aside 가 「저장 안 함」 세션을 지운 대화 */
export const ASIDE_GONE = "Aside 가 이 세션을 지웠습니다"; // i18n-ignore — core 오류 글과 맞대는 열쇠(화면 글 아님)
/** 이 판 전에 실패한 대화는 Aside 글(「Session not found: …」) 그대로 남아 있다 */
export const isGoneChat = (c: Pick<TaskChat, "status" | "error">): boolean => c.status === "failed" && !!c.error && (c.error.startsWith(ASIDE_GONE) || /session not found/i.test(c.error));

/** 지워진 세션 대화의 입력 자리: 한 문장 + 낱말 하나(같은 프로필을 고르고 마지막 말을 새로 맡기기 칸에 채운다 — 보내지는 않는다) */
function GoneLine({ chat, messages }: { chat: TaskChat; messages: TaskMessage[] }) {
  const t = useT();
  const last = [...messages].reverse().find((m) => m.role === "me" && m.kind === "say")?.text ?? "";
  return (
    <div className="tasks-gone" role="status">
      <p className="t-body tasks-gone__text">{t("errands.goneText")}</p>
      <WordLink
        label={t("errands.goneAgain")}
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
  const t = useT();
  return (
    <li className="tasks-run">
      <p className="tasks-run__head">
        <StateText state={runState(r.status)}>{r.status === "ok" ? t("errands.runOk") : r.status === "failed" ? t("errands.runFailed") : t("errands.runRunning")}</StateText>
        <span className="t-caption">{join([ago(r.startedAt, now), r.ms !== null ? t("errands.took", { d: durationText(r.ms) }) : ""])}</span>
      </p>
      {r.output && <pre className="tasks-pre">{r.output}</pre>}
      {r.error && <pre className="tasks-pre tasks-pre--bad">{r.error}</pre>}
      {r.status !== "running" && !r.output && !r.error && <p className="t-caption tasks-run__none">{t("errands.noOutput")}</p>}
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
  const t = useT();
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
        <Head title={t("errands.scriptDefault")} />
        <EmptyLine sentence={t("errands.scriptMissing")} action={<WordLink label={t("errands.toTasks")} href={TASKS_HASH} />} />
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
        toast(t("errands.scriptEdited"), { tone: "success", key: "task-script" });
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
    if (!confirm(t("errands.scriptDeleteAsk", { name: script.name }))) return;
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
        eyebrow={join([t("errands.scriptDefault"), profileLabel(profiles, script.account)])}
        title={script.name}
        size={script.name.length > 18 ? "title" : "display"}
        below={
          <p className="tasks-head__state">
            {runs[0] && <StateText state={runState(runs[0].status)}>{runs[0].status === "ok" ? t("errands.lastOk") : runs[0].status === "failed" ? t("errands.lastFailed") : t("errands.runRunning")}</StateText>}
            <span className="t-caption">{t("errands.editedAt", { when: dayTime(script.updatedAt) })}</span>
          </p>
        }
      />
      <div className="tasks-script">
        <Field label={t("errands.name")} value={curName} onChange={(v) => setName(v.slice(0, 80))} />
        <div className="tasks-script__code">
          <label className="t-label tasks-script__label" htmlFor={`tasks-code-${script.id}`}>
            {t("errands.codeLabel")}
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
            { label: busy === "save" ? t("errands.savingEdit") : t("errands.save"), disabled: !dirty || !!busy || !curName.trim() || !curCode.trim(), onClick: save },
            ...(dirty
              ? [
                  {
                    label: t("errands.revert"),
                    onClick: () => {
                      setCode(null);
                      setName(null);
                    },
                  },
                ]
              : []),
            ...(script.chatId ? [{ label: t("errands.sourceChat"), href: taskChatHash(script.chatId) }] : []),
            { label: busy === "delete" ? t("errands.deleting") : t("errands.remove"), disabled: !!busy || running, onClick: del },
          ]}
        />
        <div className="tasks-script__go">
          <Button busy={busy === "run"} disabled={!available || running || dirty || !!busy} onClick={run}>
            {t("errands.run")}
          </Button>
          <p className="t-caption tasks-script__after">{!available ? t("errands.runUnavailable") : dirty ? t("errands.runDirty") : t("errands.runHint")}</p>
        </div>
      </div>
      <Chapter title={t("errands.runs")} meta={runs.length ? t("errands.runCount", { count: runs.length }) : undefined} className="tasks-ch">
        {runs.length === 0 ? <p className="t-caption tasks-script__none">{t("errands.runNone")}</p> : <ul className="tasks-runs">{runs.map((r) => <RunItem key={r.id} r={r} now={now} />)}</ul>}
      </Chapter>
    </article>
  );
}
