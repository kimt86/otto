// 맡긴 일(Aside) 화면(U34 — 모모 apps/web/src/tasks-view.tsx 를 옮김. 모모 첫 판 2026-12-03, 모모 docs/routines/design.md 방향 B).
// OTTO: 자리는 작업실 탭 안 #/workshop/aside(tasks-nav.ts — 모모 #/tasks), 입력칸은 OTTO 입력창(otto-chat.tsx Composer).
//   새로 맡기기에 「어느 프로젝트 일인가요」 — 프로젝트를 고르거나, 「OTTO 권함」(기본)이면 보낼 때 낱말 겹침 권함을 받아 한 번 묻는다
//   (권함이 없으면 「그 밖」으로 바로). 고른 프로젝트는 aside_chats.project_id 로 간다(O-19).
// 아래는 모모 판 머리 주석 그대로(#/tasks 는 지금 #/workshop/aside).
// 이번 판은 Aside 대화 + 대본 저장·실행까지. 예약·반복 실행(일정 엔진)·승인 카드는 다음 판.
//   목록(TaskList): 머리(맡긴 일 · 새로 맡기기) → 하는 중 → 지난 대화 → 대본. 넓은 화면은 왼쪽 목록(side-nav.tsx), 폰은 #/tasks 첫 화면 그대로.
//   대화(TaskChatView): 내 말과 Aside 답(마크다운 · 스크린샷)을 차례로, 하는 중이면 중간 글 + 멈추기, 입력칸은 OTTO 입력창(Composer — 받아쓰기 마이크 포함)을 그대로 —
//     하는 중엔 끼어들기(steer), 끝났으면 이어 말하기(resume). 답에 ```js 블록이 있으면 「대본으로 저장」.
//   대본(TaskScriptView): 글 고치기 · 실행(`aside repl --file`, core 백그라운드) · 실행 기록(출력 · 성공 여부 · 걸린 시간) · 지우기.
// 바뀌면 core 가 tasks.updated · tasks.script_updated 를 내고 App 이 signal 을 올린다(다시 읽음).
// 12-03 둘째 판: 메뉴 이름 「Aside」, Aside 로고 아이콘, 프로필별 대화 — 목록 머리 아래 프로필 줄에서 고르면 그 프로필의 대화·대본만 보이고
//   새로 맡기기도 그 프로필(core 가 `aside --account u<n>:<프로필 id>`)로 간다. 고른 프로필은 이 기기에 기억(localStorage, 없어도 기본 프로필로 동작).
// 12-03 셋째 판: 마스터(MasterView — 목록 맨 위 한 줄, #/tasks/master)는 OpenRouter 모델이 일을 프로필마다 나눠 맡기고 결과를 모아 보고한다.
//   맥서버 Aside 에서 직접 한 대화도 core 가 가져와 목록에 「직접」으로 보인다(목록 머리 새로 읽기 단추 = 지금 가져오기).
// 12-04 리디자인(사용자 「지금 너무 구리다」): 프로필 칩 줄을 없애고 목록은 맨 위 「지금」 띠(마스터 + 하는 중) → 프로필 묶음(5줄 넘으면 더 보기) → 대본.
//   새로 맡기기는 「누구에게 맡길까요」 라디오 줄(마스터 · 프로필, 고른 것은 이 기기에 기억)과 입력창 — 마스터를 고르면 마스터 대화로 보낸다.
//   머리 상태는 배지 대신 점 + 글, 마스터의 맡김 카드는 잇단 것을 띠 하나(누구 · 무엇 · 상태 줄)로.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentPropsWithoutRef } from "react";
import Markdown from "react-markdown";
import { api, NotFoundError, type AsideProfiles, type AsideProjectPick, type MasterLine, type MasterSummary, type Project, type TaskChat, type TaskMessage, type TaskScript, type TaskScriptRun } from "./api.ts";
import { CodeBlock } from "./code-block.tsx";
import { MD_PLUGINS } from "./markdown-links.ts";
import { fullTime } from "./mo-parts.tsx";
import { Composer, type ComposerHandle } from "./otto-chat.tsx";
import { drafts } from "./drafts.ts";
import { TASKS_HASH, TASKS_MASTER_HASH, TASKS_NEW_HASH, taskChatHash, taskScriptHash } from "./tasks-nav.ts";
import { ago } from "./sessions.tsx";
import {
  asideImageSrc,
  CHAT_STATE,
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
  RUN_STATE,
  scriptName,
  shownProfiles,
} from "./tasks-model.ts";
import { Badge, Button, Empty, Icon, Skeleton, Spinner, toast } from "./ui/index.ts";
import "./workshop-list.css";
import "./tasks.css";

export interface TaskListData {
  available: boolean;
  chats: TaskChat[];
  scripts: TaskScript[];
  /** Aside 프로필(못 읽으면 null — 프로필 줄 없이 첫 판처럼) */
  profiles?: AsideProfiles | null;
  /** 마스터 요약(없으면 마스터 줄 없음) */
  master?: MasterSummary | null;
}

/** 목록 읽기(App 이 한 번 — 넓은 화면 왼쪽 목록과 가운데가 같이 쓴다). signal 이 오르면 다시 읽는다. 프로필은 공간에 들어올 때 한 번 */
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

// ── 맡길 곳(마스터 또는 프로필 — 이 기기에 기억, 12-04 리디자인) ──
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
 * 맡길 곳과 보일 프로필들(새로 맡기기가 쓴다). 저장한 값이 「master」이고 마스터가 있으면 마스터,
 * 아니면 저장한 프로필 → 기본 프로필 → 열린 첫 프로필. 프로필을 못 읽으면 마스터(있으면).
 */
export function useAsideTarget(data: TaskListData | null): { target: string | null; shown: AsideProfiles["profiles"]; p: AsideProfiles | null } {
  const saved = useSyncExternalStore(subscribeProfile, savedProfile, () => null);
  const p = data?.profiles ?? null;
  const hasMaster = !!data?.master;
  if (!data) return { target: null, shown: [], p };
  if (saved === MASTER_TARGET && hasMaster) return { target: MASTER_TARGET, shown: p ? listedProfiles(data, p) : [], p };
  // 프로필을 못 읽으면 마스터(있으면), 아니면 null = Aside 기본 프로필(첫 판처럼)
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

/** 목록 한 줄(코드 목록 snav__li 꼴 — 점 · 이름 · 작은 글, 아래 한 줄) */
function Row({ href, on, dot, name, small, sub, title }: { href: string; on: boolean; dot: string; name: string; small: string; sub: string; title?: string }) {
  return (
    <a className={`snav__li snav__li--two${on ? " snav__li--on" : ""}`} href={href} aria-current={on ? "page" : undefined} title={title ?? name}>
      <span className="snav__lirow">
        <i className={`hr__dot${dot ? ` hr__dot--${dot}` : ""}`} aria-hidden="true" />
        <span className="snav__liname">{name}</span>
        {small && <small>{small}</small>}
      </span>
      {sub && <span className="snav__lisub">{sub}</span>}
    </a>
  );
}

const SOURCE_TAG: Record<TaskChat["source"], string> = { otto: "", aside: "직접, ", master: "마스터, " };
const chatSub = (c: TaskChat) =>
  (SOURCE_TAG[c.source] ?? "") + (c.status === "running" ? (c.progress ?? "하는 중") : c.status === "failed" ? `실패, ${c.error ?? ""}` : CHAT_STATE[c.status].label);
/** 프로필 묶음 하나에 처음 보일 줄 수(나머지는 「n개 더」) */
const GROUP_ROWS = 5;
const runSub = (r: TaskScriptRun | null, now: number) =>
  !r ? "아직 안 돌림" : r.status === "running" ? "도는 중" : `${RUN_STATE[r.status].label}${r.ms !== null ? `, ${durationText(r.ms)}` : ""}, ${ago(r.endedAt ?? r.startedAt, now)}`;

/** 왼쪽 목록(넓은 화면) · 폰 첫 화면(page) */
/** 새로 읽기: 맥서버 Aside 에서 직접 한 대화를 지금 가져온다 */
function SyncButton({ onReload }: { onReload?: (() => void) | undefined }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      icon="refresh"
      busy={busy}
      aria-label="맥서버 Aside 대화 새로 읽기"
      title="맥서버 Aside 에서 직접 한 대화 가져오기"
      onClick={() => {
        setBusy(true);
        api
          .asideSync()
          .then((r) => {
            onReload?.();
            const n = r.added + r.updated;
            toast(n ? `대화 ${n}개를 가져왔습니다` : "새로 가져올 대화가 없습니다", { tone: r.failed ? "warn" : "info", key: "aside-sync", ...(r.failed ? { body: `${r.failed}곳은 읽지 못했습니다` } : {}) });
          })
          .catch(() => toast("맥서버 Aside 를 읽지 못했습니다", { tone: "warn", key: "aside-sync" }))
          .finally(() => setBusy(false));
      }}
    />
  );
}

export function TaskList({
  data,
  current,
  now,
  page = false,
  onReload,
}: {
  data: TaskListData | null;
  current: { chat?: string; script?: number; fresh?: boolean; master?: boolean };
  now: number;
  page?: boolean;
  onReload?: () => void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const p = data?.profiles ?? null;
  const def = p?.defaultAccount ?? null;
  const shown = data && p ? listedProfiles(data, p) : [];
  const nameOf = (account: string | null) => {
    const x = shown.find((y) => y.account === (account ?? def));
    return x ? profileName(x, shown).name : "";
  };
  const g = data ? chatGroups(data.chats) : null;
  // 프로필 묶음: 프로필마다(Aside 차례), 프로필을 못 읽으면 한 묶음 「대화」
  const groups = g ? (p ? profileGroups(g.rest, shown, def) : [{ profile: null, items: g.rest }]) : [];
  const live = g?.running ?? [];
  const showNow = !!data?.master || live.length > 0;
  return (
    <nav className={`snav${page ? " snav--page atkl--page" : ""}`} aria-label="Aside">
      <div className="snav__scroll">
        <section className="snav__sec snav__sec--cc atkl" aria-label="Aside 목록">
          <div className="snav__head snav__head--on">
            <span className="snav__title">
              <Icon name="aside" size={16} />
              <span>Aside</span>
            </span>
            <span className="snav__tools">
              {data?.available && <SyncButton onReload={onReload} />}
              <a
                className={`ui-btn ui-btn--primary ui-btn--icon atkl__new${current.fresh ? " atkl__new--on" : ""}`}
                href={`${TASKS_HASH}/new`}
                aria-label="새로 맡기기"
                title="새로 맡기기"
                aria-current={current.fresh ? "page" : undefined}
              >
                <span className="ui-btn__in">
                  <Icon name="plus" size={18} />
                </span>
              </a>
            </span>
          </div>
          {!data || !g ? (
            <div className="snav__loading">
              <Skeleton lines={3} />
            </div>
          ) : (
            <>
              {!data.available && <p className="ccs-note">맥서버에 Aside 가 없어 지금은 맡길 수 없습니다. 지난 대화와 대본은 볼 수 있습니다.</p>}
              {/* 지금 띠(코드 「다음 할 일」 꼴): 마스터 + 하는 중인 대화 — 무엇이 돌고 있는지 맨 위 한 곳에서 */}
              {showNow && (
                <section className="cct atkl__now" aria-label={`지금${live.length ? `, 하는 중 ${live.length}` : ""}`}>
                  {data.master && (
                    <a className={`atkl__nowli${current.master ? " atkl__nowli--on" : ""}`} href={TASKS_MASTER_HASH} aria-current={current.master ? "page" : undefined}>
                      <span className="atkl__nowic">{data.master.running ? <Spinner small label="생각하는 중" /> : <Icon name="bot" size={16} />}</span>
                      <span className="atkl__nowtx">
                        <b>
                          마스터
                          {!data.master.running && data.master.at && <small>{ago(data.master.at, now)}</small>}
                        </b>
                        <span>{data.master.running ? "나눠 맡기는 중" : (data.master.last ?? "여러 프로필에 나눠 맡깁니다")}</span>
                      </span>
                    </a>
                  )}
                  {live.map((c) => (
                    <a key={c.id} className={`atkl__nowli${current.chat === c.id ? " atkl__nowli--on" : ""}`} href={taskChatHash(c.id)} aria-current={current.chat === c.id ? "page" : undefined} title={c.title}>
                      <span className="atkl__nowic">
                        <i className="hr__dot hr__dot--spin" aria-hidden="true" />
                      </span>
                      <span className="atkl__nowtx">
                        <b>
                          {c.title}
                          {c.turnAt && <small>{ago(c.turnAt, now)}</small>}
                        </b>
                        <span>{[nameOf(c.account), c.progress ?? "하는 중"].filter(Boolean).join(", ")}</span>
                      </span>
                    </a>
                  ))}
                </section>
              )}
              {data.chats.length === 0 && data.scripts.length === 0 && <p className="ccs-note">아직 맡긴 일이 없습니다. 위 ＋ 로 Aside 에게 웹 일을 맡겨 보세요.</p>}
              {groups.map(({ profile, items }) => {
                const key = profile?.account ?? "-";
                const label = profile ? profileName(profile, shown).name : p ? "다른 프로필" : "대화";
                if (!profile && items.length === 0) return null;
                const more = open.has(key) ? 0 : Math.max(0, items.length - GROUP_ROWS);
                const rows = more ? items.slice(0, GROUP_ROWS) : items;
                return (
                  <section key={key} className="snav__grp atkl__grp" aria-label={`${label} ${items.length}`}>
                    <h3 className="snav__grph">
                      {label}
                      {profile && !profile.connected && <span className="atkl__off">닫힘</span>}
                    </h3>
                    {items.length === 0 && <p className="atkl__empty">{profile?.connected ? "맡긴 일 없음" : "Aside 에서 열려 있지 않음"}</p>}
                    {rows.map((c) => (
                      <Row key={c.id} href={taskChatHash(c.id)} on={current.chat === c.id} dot={CHAT_STATE[c.status].dot} name={c.title} small={ago(c.updatedAt, now)} sub={chatSub(c)} />
                    ))}
                    {more > 0 && (
                      <button type="button" className="atkl__more" onClick={() => setOpen((s) => new Set([...s, key]))}>
                        {more}개 더 보기
                      </button>
                    )}
                  </section>
                );
              })}
              {data.scripts.length > 0 && (
                <section className="snav__grp atkl__grp" aria-label={`대본 ${data.scripts.length}`}>
                  <h3 className="snav__grph">대본</h3>
                  {data.scripts.map((s) => (
                    <Row
                      key={s.id}
                      href={taskScriptHash(s.id)}
                      on={current.script === s.id}
                      dot={s.lastRun?.status === "running" ? "spin" : s.lastRun?.status === "failed" ? "warn" : ""}
                      name={s.name}
                      small=""
                      sub={[nameOf(s.account), runSub(s.lastRun, now)].filter(Boolean).join(", ")}
                    />
                  ))}
                </section>
              )}
            </>
          )}
        </section>
      </div>
    </nav>
  );
}

/** 화면 머리: 폰은 ‹ Aside, 넓은 화면은 이름 줄. 상태는 배지 대신 목록과 같은 점 + 글(코드 세션 머리 꼴) */
function Head({ title, sub, state, actions }: { title: string; sub?: string; state?: { label: string; dot: string } | undefined; actions?: React.ReactNode }) {
  return (
    <header className="atk-head">
      <a className="ui-btn ui-btn--ghost ui-btn--icon atk-head__back" href={TASKS_HASH} aria-label="Aside 목록" title="Aside 목록">
        <span className="ui-btn__in">
          <Icon name="chevronLeft" size={20} />
        </span>
      </a>
      <div className="atk-head__titles">
        <h1 className="atk-head__title">
          <span className="atk-head__name">{title}</span>
          {state && (
            <span className="atk-head__st atk-head__st--top">
              <i className={`hr__dot${state.dot ? ` hr__dot--${state.dot}` : ""}`} aria-hidden="true" />
              {state.label}
            </span>
          )}
        </h1>
        {(sub || state) && (
          <p className="atk-head__sub">
            {/* 폰은 이름 칸이 좁아 상태를 아래 줄 앞에 */}
            {state && (
              <span className="atk-head__st atk-head__st--sub">
                <i className={`hr__dot${state.dot ? ` hr__dot--${state.dot}` : ""}`} aria-hidden="true" />
                {state.label}
                {sub ? ",\u00a0" : ""}
              </span>
            )}
            {sub}
          </p>
        )}
      </div>
      {actions && <div className="atk-head__actions">{actions}</div>}
    </header>
  );
}

/** 답 속 그림: 로컬 스크린샷 경로는 core 그림 엔드포인트로. 누르면 새 창에 원본 */
function AsideImg({ node: _node, src, alt, ...rest }: ComponentPropsWithoutRef<"img"> & { node?: unknown }) {
  const url = asideImageSrc(typeof src === "string" ? src : undefined);
  return (
    <a className="atk-shot" href={url} target="_blank" rel="noopener noreferrer" title={alt ? `${alt} — 새 창` : "새 창에서 보기"}>
      <img {...rest} src={url} alt={alt ?? ""} loading="lazy" />
    </a>
  );
}

/** 답 속 링크: Aside 로컬 파일(스크린샷을 링크로 줄 때 — 실측 12-03 「([스크린샷](/Users/…/shot0.png))」)은 core 그림 주소로, 모두 새 창 */
function AsideLink({ node: _node, href, children, ...rest }: ComponentPropsWithoutRef<"a"> & { node?: unknown }) {
  return (
    <a {...rest} href={asideImageSrc(href)} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

const MD = { pre: CodeBlock, img: AsideImg, a: AsideLink };

/** 맡길 곳 한 줄(라디오): 동그라미 · 이름 · 지금 상태 */
function TargetRow({ on, disabled = false, icon, name, sub, busy, onPick }: { on: boolean; disabled?: boolean; icon?: "bot"; name: string; sub: string; busy: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`atk-to__row${on ? " atk-to__row--on" : ""}${disabled ? " atk-to__row--off" : ""}`} onClick={onPick}>
      <span className="atk-to__ring" aria-hidden="true" />
      <span className="atk-to__name">
        {icon && <Icon name={icon} size={16} />}
        {name}
      </span>
      <span className="atk-to__sub">
        {busy && <i className="hr__dot hr__dot--spin" aria-hidden="true" />}
        {sub}
      </span>
    </button>
  );
}

/** 프로젝트 목록(보관 안 한 것) — 맡길 때 고르기. 못 읽으면 빈 목록(「그 밖」·「OTTO 권함」만) */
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

/**
 * 「어느 프로젝트 일인가요」(U34): OTTO 권함(기본 — 보낼 때 권함을 받아 묻는다) · 그 밖(프로젝트 없음) · 프로젝트 하나.
 * pending 이 있으면(보낼 때 권함이 나옴) 권한 프로젝트 단추와 「그 밖으로」·「취소」를 보인다.
 */
export function ProjectPicker({
  projects,
  value,
  onChange,
  pending,
  onPick,
  onCancel,
  disabled,
}: {
  projects: { key: string; name: string }[];
  value: string;
  onChange: (v: string) => void;
  pending: { text: string; picks: AsideProjectPick[] } | null;
  onPick: (projectId: string | null) => void;
  onCancel: () => void;
  disabled?: boolean | undefined;
}) {
  if (pending)
    return (
      <div className="atk-proj atk-proj--ask" role="group" aria-label="OTTO 권함">
        <p className="atk-proj__q">이 일은 어느 프로젝트 일인가요? OTTO 는 이렇게 권합니다.</p>
        <div className="atk-proj__picks">
          {pending.picks.map((x) => (
            <Button key={x.id} size="sm" variant="primary" disabled={disabled} onClick={() => onPick(x.id)} {...(x.why.length ? { title: `겹친 낱말: ${x.why.join(", ")}` } : {})}>
              {x.name}
            </Button>
          ))}
          <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onPick(null)}>
            그 밖으로
          </Button>
          <Button size="sm" variant="ghost" disabled={disabled} onClick={onCancel}>
            취소
          </Button>
        </div>
      </div>
    );
  return (
    <label className="atk-proj">
      <span className="atk-proj__label">프로젝트</span>
      <select className="atk-proj__sel" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value={PROJECT_AUTO}>OTTO 권함</option>
        <option value={PROJECT_NONE}>그 밖(프로젝트 없음)</option>
        {projects.map((x) => (
          <option key={x.key} value={x.key}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** 새로 맡기기(넓은 화면 #/workshop/aside 가운데도): 누구에게(마스터 · 프로필)·어느 프로젝트 일인지 고르고 입력창에 쓴다 */
export function TaskNew({ available, list, now, onError }: { available: boolean; list: TaskListData | null; now: number; onError: (e: unknown) => void }) {
  const handle = useRef<ComposerHandle | null>(null);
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
  const start = (t: string, projectId: string | null) =>
    api.taskStart(t, target, projectId).then(({ chat }) => {
      setPending(null);
      location.hash = taskChatHash(chat.id);
    });
  const send = (t: string) => {
    if (!t) return;
    setBusy(true);
    let work: Promise<unknown>;
    if (toMaster)
      work = api.masterSay(t).then(() => {
        location.hash = TASKS_MASTER_HASH;
      });
    else if (proj === PROJECT_AUTO)
      // OTTO 권함: 권할 것이 있으면 한 번 묻고(글은 pending 에 둠), 없으면 「그 밖」으로 바로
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
  const profileSub = (x: AsideProfiles["profiles"][number]) => {
    if (!x.connected) return "Aside 에서 닫힘";
    const mine = ofProfile(chats, x.account, def);
    const run = mine.filter((c) => c.status === "running").length;
    if (run) return `하는 중 ${run}개`;
    const last = mine.reduce<string | null>((a, c) => (!a || c.updatedAt > a ? c.updatedAt : a), null);
    return last ? `마지막 ${ago(last, now)}` : "맡긴 일 없음";
  };
  const master = list?.master ?? null;
  return (
    <div className="atk">
      <Head title="새로 맡기기" />
      <div className="conversation atk-body">
        <div className="column atk-new">
          <h2 className="atk-new__q" id="atk-to-q">
            누구에게 맡길까요
          </h2>
          {!list ? (
            <Skeleton lines={3} />
          ) : (
            <div className="atk-to" role="radiogroup" aria-labelledby="atk-to-q">
              {master && (
                <TargetRow
                  on={toMaster}
                  icon="bot"
                  name="마스터"
                  sub={master.running ? "나눠 맡기는 중" : "프로필 여럿에 나눠 맡기고 결과를 모읍니다"}
                  busy={master.running}
                  onPick={() => chooseProfile(MASTER_TARGET)}
                />
              )}
              {shown.map((x) => {
                const sub = profileSub(x);
                return <TargetRow key={x.account} on={target === x.account} disabled={!x.connected} name={profileName(x, shown).name} sub={sub} busy={sub.startsWith("하는 중")} onPick={() => chooseProfile(x.account)} />;
              })}
            </div>
          )}
          {list && !toMaster && (
            <ProjectPicker
              projects={projects}
              value={proj}
              onChange={setProj}
              pending={pending}
              onPick={pick}
              onCancel={() => {
                const t = pending?.text ?? "";
                setPending(null);
                if (t) handle.current?.fill(t);
              }}
              disabled={busy}
            />
          )}
          {closed && <p className="atk-warn">{curName} 프로필은 Aside 에서 열려 있지 않습니다. 맥서버 Aside 에서 프로필을 연 뒤 맡기세요.</p>}
          {!available && <p className="atk-warn">맥서버에 Aside 가 없어 지금은 맡길 수 없습니다.</p>}
          {list && <p className="atk-new__tip">{toMaster ? "끝나면 결과가 마스터 대화로 모입니다." : "답은 몇 초에서 몇 분 걸립니다. 답에 js 코드가 있으면 대본으로 저장해 다시 돌릴 수 있습니다."}</p>}
        </div>
      </div>
      <Composer
        handle={handle}
        draftKey="tasks:new"
        disabled={busy || !available || closed || (!target && !!p) || !!pending}
        suggest={false}
        placeholder={toMaster ? "마스터에게 시킬 일 — 예: 세 계정 메일함에서 안 읽은 청구서 찾아 줘" : curName ? `${curName} 에게 맡길 일 — 예: example.com 을 열고 제목 알려 줘` : "맡길 일을 말해 주세요"}
        onSend={(t) => send(t)}
        onStop={() => {}}
        onFocus={() => {}}
      />
    </div>
  );
}

/** 답 아래 「대본으로 저장」: js 블록마다 단추 하나, 누르면 이름 칸 */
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
        toast("대본으로 저장했습니다", { tone: "success", body: script.name, key: "task-script" });
        location.hash = taskScriptHash(script.id);
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };
  return (
    <div className="atk-save">
      {open === null ? (
        codes.map((_, i) => (
          <Button
            key={i}
            size="sm"
            icon="filePlus"
            onClick={() => {
              setName(scriptName(title, i, codes.length));
              setOpen(i);
            }}
          >
            {codes.length > 1 ? `대본 ${i + 1} 저장` : "대본으로 저장"}
          </Button>
        ))
      ) : (
        <form
          className="atk-save__form"
          onSubmit={(e) => {
            e.preventDefault();
            save(open);
          }}
        >
          <input className="atk-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="대본 이름" placeholder="대본 이름" autoFocus />
          <Button type="submit" size="sm" variant="primary" busy={busy} disabled={!name.trim()}>
            저장
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>
            취소
          </Button>
        </form>
      )}
    </div>
  );
}

export function TaskMessageView({ m, title, chatId, onSaved, onError }: { m: TaskMessage; title: string; chatId: string; onSaved: () => void; onError: (e: unknown) => void }) {
  if (m.role === "me")
    return (
      <p className={`msg msg--user${m.kind === "steer" ? " atk-steer" : ""}`} title={fullTime(m.createdAt)}>
        {m.kind === "steer" && <span className="atk-steer__tag">끼어들기, </span>}
        {m.text}
      </p>
    );
  if (m.kind === "error")
    return (
      <p className="atk-note atk-note--bad" role="alert">
        <Icon name="alert" size={15} />
        {m.text}
      </p>
    );
  if (m.kind === "stopped")
    return (
      <p className="atk-note">
        <Icon name="stop" size={14} />
        {m.text}
      </p>
    );
  return (
    <div className="atk-answer">
      <div className="msg msg--momo atk-md" title={fullTime(m.createdAt)}>
        <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
          {m.text}
        </Markdown>
      </div>
      <SaveScripts codes={extractScripts(m.text)} title={title} chatId={chatId} onSaved={onSaved} onError={onError} />
    </div>
  );
}

/** 하는 중 띠: 도는 표시 · 지난 시간 · Aside 중간 글 */
function Working({ chat }: { chat: TaskChat }) {
  // 지난 시간은 1초마다(앱 시계는 30초마다라)
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = chat.turnAt ? Math.max(0, Math.round((now - Date.parse(chat.turnAt)) / 1000)) : null;
  return (
    <div className="atk-working" aria-live="polite">
      <Spinner small label="하는 중" />
      <span className="atk-working__text">
        <b>하는 중{sec !== null ? `, ${sec < 60 ? `${sec}초` : `${Math.floor(sec / 60)}분 ${sec % 60}초`}` : ""}</b>
        {chat.progress && <span>{chat.progress}</span>}
      </span>
    </div>
  );
}

export function TaskChatView({ id, signal, now, profiles, onListChanged, onError }: { id: string; signal: number; now: number; profiles?: AsideProfiles | null; onListChanged: () => void; onError: (e: unknown) => void }) {
  const [data, setData] = useState<{ chat: TaskChat; messages: TaskMessage[] } | null>(null);
  const [missing, setMissing] = useState(false);
  const handle = useRef<ComposerHandle | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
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
  // 새 말이 오면 맨 아래로
  const count = data ? data.messages.length + (data.chat.progress ? 1 : 0) : 0;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  if (missing)
    return (
      <div className="atk">
        <Head title="대화" />
        <Empty icon="search" title="대화를 찾을 수 없습니다" />
      </div>
    );
  if (!data)
    return (
      <div className="atk">
        <Head title="불러오는 중" />
        <div className="conversation">
          <div className="column">
            <Skeleton lines={4} />
          </div>
        </div>
      </div>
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
  return (
    <div className="atk">
      <Head
        title={chat.title}
        sub={[profileLabel(profiles, chat.account), chat.source === "master" ? "마스터가 맡김" : chat.source === "aside" ? "맥서버에서 직접" : "", `${fullTime(chat.createdAt)} 시작`].filter(Boolean).join(", ")}
        state={CHAT_STATE[chat.status]}
        actions={
          running ? (
            <Button size="sm" variant="danger" icon="stop" onClick={() => void act(api.taskStop(chat.id), "멈추라고 했습니다")}>
              멈추기
            </Button>
          ) : undefined
        }
      />
      <div className="conversation atk-body" ref={scroller}>
        <div className="column">
          {messages.map((m) => (
            <TaskMessageView key={m.id} m={m} title={chat.title} chatId={chat.id} onSaved={onListChanged} onError={onError} />
          ))}
          {running && <Working chat={chat} />}
        </div>
      </div>
      {gone ? (
        <GoneBar chat={chat} messages={messages} />
      ) : (
        <Composer
          handle={handle}
          draftKey={`tasks:${chat.id}`}
          disabled={running}
          suggest={false}
          placeholder={running ? "끼어들어 말하기… 예: 6병짜리로" : "이어서 말하기"}
          onSend={(t) => void act(api.taskSay(chat.id, t))}
          onSteer={(t) => void act(api.taskSteer(chat.id, t), "끼어들어 말했습니다")}
          onStop={() => void act(api.taskStop(chat.id), "멈추라고 했습니다")}
          onFocus={() => {}}
        />
      )}
    </div>
  );
}

/** core tasks/service.ts ASIDE_GONE 과 같은 글 — Aside 가 「저장 안 함」 세션을 지운 대화 */
export const ASIDE_GONE = "Aside 가 이 세션을 지웠습니다";
/** 이 판 전에 실패한 대화는 Aside 글(「Session not found: …」) 그대로 남아 있다 */
export const isGoneChat = (c: Pick<TaskChat, "status" | "error">): boolean => c.status === "failed" && !!c.error && (c.error.startsWith(ASIDE_GONE) || /session not found/i.test(c.error));

/**
 * 지워진 세션 대화의 입력칸 자리(12-04): 이어 말할 수 없으니 「새로 맡기기」 — 같은 프로필을 고르고
 * 마지막으로 보낸 말을 새로 맡기기 입력칸에 채운다(보내지는 않는다).
 */
function GoneBar({ chat, messages }: { chat: TaskChat; messages: TaskMessage[] }) {
  const last = [...messages].reverse().find((m) => m.role === "me" && m.kind === "say")?.text ?? "";
  return (
    <div className="atk-gone" role="status">
      <p className="atk-gone__text">Aside 가 이 세션을 지워 이어서 말할 수 없습니다. 마지막 말을 채워 새로 맡길 수 있습니다.</p>
      <Button
        size="sm"
        icon="plus"
        onClick={() => {
          if (chat.account) chooseProfile(chat.account);
          if (last) drafts.set("tasks:new", last);
          location.hash = TASKS_NEW_HASH;
        }}
      >
        새로 맡기기
      </Button>
    </div>
  );
}

function RunItem({ r, now }: { r: TaskScriptRun; now: number }) {
  const st = RUN_STATE[r.status];
  return (
    <li className="atk-run">
      <p className="atk-run__head">
        <Badge tone={st.tone}>{st.label}</Badge>
        <span title={fullTime(r.startedAt)}>{ago(r.startedAt, now)}</span>
        {r.ms !== null && <span>{durationText(r.ms)} 걸림</span>}
        {r.status === "running" && <Spinner small label="도는 중" />}
      </p>
      {r.output && <pre className="atk-pre">{r.output}</pre>}
      {r.error && <pre className="atk-pre atk-pre--bad">{r.error}</pre>}
      {r.status !== "running" && !r.output && !r.error && <p className="atk-muted">출력 없음</p>}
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
      <div className="atk">
        <Head title="대본" />
        <Empty icon="search" title="대본을 찾을 수 없습니다" />
      </div>
    );
  if (!data)
    return (
      <div className="atk">
        <Head title="불러오는 중" />
        <div className="conversation">
          <div className="column">
            <Skeleton lines={4} />
          </div>
        </div>
      </div>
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
        toast("대본을 고쳤습니다", { tone: "success", key: "task-script" });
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
    if (!confirm(`「${script.name}」 대본을 지울까요? 실행 기록도 함께 지워집니다.`)) return;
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
    <div className="atk">
      <Head
        title={script.name}
        sub={["대본", profileLabel(profiles, script.account), `${fullTime(script.updatedAt)} 고침`].filter(Boolean).join(", ")}
        state={runs[0] ? RUN_STATE[runs[0].status] : undefined}
        actions={
          <Button size="sm" variant="primary" icon="play" busy={busy === "run"} disabled={!available || running || dirty || !!busy} onClick={run} title={dirty ? "고친 것을 먼저 저장하세요" : "Aside 브라우저에서 이 대본을 돌립니다"}>
            실행
          </Button>
        }
      />
      <div className="conversation atk-body">
        <div className="column atk-script">
          <label className="atk-label">
            이름
            <input className="atk-input" value={curName} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="atk-label">
            대본(JavaScript — Aside repl, 한 번에 120초까지)
            <textarea className="atk-code" value={curCode} spellCheck={false} onChange={(e) => setCode(e.target.value)} rows={Math.min(24, Math.max(6, curCode.split("\n").length + 1))} />
          </label>
          <div className="atk-script__btns">
            <Button size="sm" variant="primary" icon="check" busy={busy === "save"} disabled={!dirty || !!busy || !curName.trim() || !curCode.trim()} onClick={save}>
              저장
            </Button>
            {dirty && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setCode(null);
                  setName(null);
                }}
              >
                되돌리기
              </Button>
            )}
            {script.chatId && (
              <a className="atk-link" href={taskChatHash(script.chatId)}>
                만든 대화 보기
              </a>
            )}
            <span className="atk-grow" />
            <Button size="sm" variant="ghost" icon="trash" busy={busy === "delete"} disabled={!!busy || running} onClick={del}>
              지우기
            </Button>
          </div>
          <h2 className="atk-sec">실행 기록</h2>
          {runs.length === 0 ? <p className="atk-muted">아직 돌린 적이 없습니다. 「실행」을 누르면 맥서버 Aside 브라우저에서 돕니다.</p> : <ul className="atk-runs">{runs.map((r) => <RunItem key={r.id} r={r} now={now} />)}</ul>}
        </div>
      </div>
    </div>
  );
}

// ── 마스터(12-03 셋째 판) ──

/** 마스터 모델 고르기 칸에 보일 것(OpenRouter 이름 — 다른 것은 직접 써도 된다) */
export const MASTER_MODELS = ["anthropic/claude-sonnet-5.5", "anthropic/claude-haiku-5.5", "anthropic/claude-opus-5.5", "deepseek/deepseek-v4.1-flash", "google/gemini-3.7-flash"];

/** 맡김 띠(12-04 리디자인): 마스터가 한 번에 맡긴 것들을 띠 하나에 줄로 — 누구에게 · 무엇을 · 그 대화 상태(누르면 그 대화로) */
function Dispatch({ cards, chats }: { cards: { id: number; card: NonNullable<MasterLine["card"]> }[]; chats: Map<string, TaskChat> }) {
  const ok = cards.filter((x) => x.card.ok && x.card.kind === "assign").length;
  return (
    <section className="atk-disp" aria-label={ok ? `${ok}곳에 맡김` : "마스터가 한 일"}>
      {ok > 0 && <h3 className="atk-disp__head">{ok}곳에 맡김</h3>}
      {cards.map(({ id, card }) => {
        const chat = card.chatId ? chats.get(card.chatId) : undefined;
        const st = chat ? CHAT_STATE[chat.status] : null;
        const verb = !card.ok ? "못 함" : card.kind === "follow_up" ? "이어서" : card.kind === "stop" ? "멈춤" : "";
        const inner = (
          <>
            <span className="atk-disp__who">
              {card.profile ?? "?"}
              {verb && <small className={card.ok ? undefined : "atk-disp__bad"}>{verb}</small>}
            </span>
            <span className="atk-disp__task">{card.task || (card.ok ? "" : "까닭 없음")}</span>
            {st && (
              <span className="atk-disp__st">
                <i className={`hr__dot${st.dot ? ` hr__dot--${st.dot}` : ""}`} aria-hidden="true" />
                {st.label}
              </span>
            )}
          </>
        );
        return card.chatId && card.ok ? (
          <a key={id} className="atk-disp__row" href={taskChatHash(card.chatId)}>
            {inner}
          </a>
        ) : (
          <div key={id} className={`atk-disp__row${card.ok ? "" : " atk-disp__row--bad"}`}>
            {inner}
          </div>
        );
      })}
    </section>
  );
}

/** 마스터 줄 → 그릴 것: 잇달아 나온 도구 줄(카드 있는 것)은 맡김 띠 하나로 */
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
    // 도구를 부르며 쓴 글은 core 가 비워 보낸다 — 빈 글은 띠를 끊지 않는다
    if (l.role === "master" && !l.text.trim()) continue;
    out.push({ kind: "line", l });
  }
  return out;
}

export function MasterView({ signal, list, onError }: { signal: number; list: TaskListData | null; onError: (e: unknown) => void }) {
  const [data, setData] = useState<{ lines: MasterLine[]; running: boolean; model: string; keyReady: boolean } | null>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [model, setModel] = useState("");
  const handle = useRef<ComposerHandle | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);
  if (!data)
    return (
      <div className="atk">
        <Head title="마스터" />
        <div className="conversation">
          <div className="column">
            <Skeleton lines={4} />
          </div>
        </div>
      </div>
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
    <div className="atk">
      <Head
        title="마스터"
        sub={`OpenRouter, ${data.model}`}
        state={data.running ? { label: "생각하는 중", dot: "spin" } : undefined}
        actions={
          <>
            <Button
              size="sm"
              variant="ghost"
              icon="settings"
              onClick={() => {
                setModel(data.model);
                setModelOpen((v) => !v);
              }}
            >
              모델
            </Button>
            <Button size="sm" variant="ghost" icon="refresh" disabled={data.running} onClick={() => void act(api.masterReset(), "새로 시작합니다")} title="앞 대화를 마스터에게 넘기지 않습니다(화면엔 남음)">
              새로 시작
            </Button>
          </>
        }
      />
      <div className="conversation atk-body" ref={scroller}>
        <div className="column">
          {modelOpen && (
            <form
              className="atk-save__form atk-model"
              onSubmit={(e) => {
                e.preventDefault();
                void act(api.masterModel(model.trim()), "모델을 바꿨습니다").then(() => setModelOpen(false));
              }}
            >
              <input className="atk-input" value={model} list="atk-models" onChange={(e) => setModel(e.target.value)} aria-label="OpenRouter 모델" placeholder="예: anthropic/claude-sonnet-5.5" autoFocus />
              <datalist id="atk-models">
                {MASTER_MODELS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <Button type="submit" size="sm" variant="primary" disabled={!model.trim() || model.trim() === data.model}>
                바꾸기
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setModelOpen(false)}>
                취소
              </Button>
            </form>
          )}
          {!data.keyReady && (
            <p className="atk-warn">
              OpenRouter 키가 없습니다. 맥서버 Keychain 에 <code>otto-aside-openrouter</code> 항목(계정 otto, 값은 base64 — OTTO 비밀 저장소 꼴)을 넣어 주세요.
            </p>
          )}
          {data.lines.length === 0 && (
            <div className="atk-new">
              <h2 className="atk-new__q">무엇을 나눠 맡길까요</h2>
              <p className="atk-new__tip">마스터는 프로필마다 Aside 세션을 열어 명령하고, 세션이 모두 끝나면 결과를 받아 여기에 씁니다. 프로필을 정해 말해도 됩니다.</p>
            </div>
          )}
          {masterItems(data.lines).map((it) =>
            it.kind === "disp" ? (
              <Dispatch key={`d${it.id}`} cards={it.cards} chats={chats} />
            ) : it.l.role === "me" ? (
              <p key={it.l.id} className="msg msg--user" title={fullTime(it.l.createdAt)}>
                {it.l.text}
              </p>
            ) : it.l.role === "event" ? (
              <p key={it.l.id} className="atk-event">
                {it.l.text}
              </p>
            ) : (
              <div key={it.l.id} className="msg msg--momo atk-md" title={fullTime(it.l.createdAt)}>
                <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
                  {it.l.text}
                </Markdown>
              </div>
            ),
          )}
          {data.running && (
            <div className="atk-working" aria-live="polite">
              <Spinner small label="생각하는 중" />
              <span className="atk-working__text">
                <b>마스터가 생각하는 중</b>
              </span>
            </div>
          )}
        </div>
      </div>
      <Composer
        handle={handle}
        draftKey="tasks:master"
        disabled={data.running || !data.keyReady}
        suggest={false}
        placeholder="마스터에게 시킬 일 — 예: 세 계정 메일함에서 안 읽은 청구서 찾아 줘"
        onSend={(t) => void act(api.masterSay(t))}
        onStop={() => void act(api.masterStop(), "멈추라고 했습니다")}
        onFocus={() => {}}
      />
    </div>
  );
}

/** Aside 공간 가운데: 대화 · 대본 · 새로 맡기기(넓은 화면 #/tasks 도), 폰 #/tasks 는 목록 */
export function TasksSpace({
  route,
  list,
  wide,
  signal,
  now,
  onListChanged,
  onError,
}: {
  route: { chat?: string; script?: number; fresh?: boolean; master?: boolean };
  list: TaskListData | null;
  wide: boolean;
  signal: number;
  now: number;
  onListChanged: () => void;
  onError: (e: unknown) => void;
}) {
  const available = list?.available ?? true;
  let body;
  const profiles = list?.profiles ?? null;
  if (route.master) body = <MasterView signal={signal} list={list} onError={onError} />;
  else if (route.chat) body = <TaskChatView key={route.chat} id={route.chat} signal={signal} now={now} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  else if (route.script !== undefined)
    body = <TaskScriptView key={route.script} id={route.script} signal={signal} now={now} available={available} profiles={profiles} onListChanged={onListChanged} onError={onError} />;
  else if (route.fresh || wide) body = <TaskNew available={available} list={list} now={now} onError={onError} />;
  else
    body = (
      <div className="atk atk--list">
        <TaskList data={list} current={route} now={now} page onReload={onListChanged} />
      </div>
    );
  return <div className="atks">{body}</div>;
}
