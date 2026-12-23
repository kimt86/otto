// 왼쪽 단(넓은 화면 264px) — docs/design.md §4.3(O-79). 위에서 아래로 「크게 다섯 → 자주 → 지금 → 드물게」.
//   워드마크 ❛TT❛(O-36) + 찾기 → 큰 메뉴 다섯 「OTTO · ASIDE · WORK · LIVE · TOOL」 → 자주 가는 작은 줄 넷 「오늘 · 계획 · 기록 · 알림함」(오른쪽에 지금 값)
//   → 「지금 볼 것」·「도는 중」(recommend.ts — 없으면 묶음째 없다) → 맨 아래 사용량 한 줄(O-40) · 한 줄에 「자료실 · 설정」 + 말로 조작 켜기(O-43).
//   큰 메뉴는 「돌과 한 줄」(O-91): 둥근 돌에 아이콘(OTTO 는 인주 구슬) + 이름 + 지금 상태 한 줄. 상태가 없으면 그 자리의 우리말 이름.
//   상태는 그 한 줄이 다 말한다(O-93): 인주 점 + 「승인 기다림 2」 · 도는 고리 + 「도는 중 1」. 오른쪽 숫자 배지는 두지 않는다. 켜진 줄은 패이고 돌이 인주로 찬다.
//   모든 줄이 링크라 ⌘클릭하면 새 탭으로 열린다(tab-nav.ts).
import { VoiceToggle } from "../voice/voice-toggle.tsx";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { INBOX_HASH, SETTINGS_HASH, TABS, TALK_HASH, TOOLS_HASH, WORKSHOP_DRAFTS_HASH, type Route, type TabId } from "../nav.ts";
import { Icon, PlaceIcon, type PlaceIconId } from "../design/icon.tsx";
import { Wordmark } from "../design/otto-dot.tsx";
import { goKeyOf } from "./keys.ts";
import type { PlaceAlert } from "./place-row.tsx";
import { t, useT } from "../i18n.ts";
import { CONN_WORD, useConnState } from "./status-dot.tsx";
import { AskMark, askHl } from "../asking.tsx";
import { RunRing } from "../running.tsx";
import type { SessionPick } from "./recommend.ts";

/** 큰 메뉴의 자리들 — 폰 아래 메뉴(place-row.tsx)도 이 차례 그대로 쓴다 */
export const BIG_TABS = ["errands", "workshop", "heard"] as const satisfies readonly TabId[];
/** 상태가 없을 때 둘째 줄: 영문 이름이 무엇인지 우리말로 */
const PLAIN = { talk: "shell.menuTalk", errands: "shell.menuErrands", workshop: "shell.menuWorkshop", heard: "shell.menuHeard", tools: "shell.menuTools" } as const;

/** 왼쪽 단에서 켜지는 줄. 문서처럼 어느 줄도 아니면 null */
export type Here = TabId | "talk" | "inbox" | "tools" | "library" | "settings" | null;
export function hereOf(r: Route): Here {
  if (r.view === "tab") return r.tab === "workshop" && r.path[0] === "drafts" ? "library" : r.tab;
  if (r.view === "session") return "workshop";
  if (r.view === "pages" || r.view === "board") return "records";
  return r.view === "doc" ? null : r.view;
}

/** 메뉴 title: 「WORK · G W」(단축키 O-38 — 마우스를 올리면 보인다) */
const keyTitle = (label: string, to: string): string => {
  const k = goKeyOf(to);
  return k ? `${label} · ${k}` : label;
};

/** 세 자리부터는 「99+」 — 1037 은 읽어도 할 일이 달라지지 않는다. 「승인 기다림 2」의 수만 굵게 — 낱말과 수의 차례는 언어가 정한다(영어는 수가 앞) */
export const countText = (n: number): string => (n > 99 ? "99+" : String(n));
function Counted({ text, n }: { text: string; n: number }) {
  const at = text.indexOf(String(n));
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <b>{countText(n)}</b>
      {text.slice(at + String(n).length)}
    </>
  );
}

/** 큰 메뉴 둘째 줄: 답을 기다리는 것 · 도는 것. 둘 다 없으면 우리말 이름 */
function NowLine({ a, run, plain }: { a: PlaceAlert; run: number; plain: string }) {
  if (!a && !run) return <span className="shell-big__now">{plain}</span>;
  return (
    <span className="shell-big__now">
      {a && (
        <span className={`shell-big__ask${a.kind === "breathe" ? " shell-big__ask--breathe" : ""}`}>
          <span className="shell-big__asktext">{a.kind === "count" ? <Counted text={a.label} n={a.n} /> : a.label}</span>
        </span>
      )}
      {a && run > 0 && (
        <span className="shell-big__sep" aria-hidden="true">
          ·
        </span>
      )}
      {run > 0 && (
        <span className="shell-big__run">
          <RunRing size={10} />
          {t("common.runningN", { n: run })}
        </span>
      )}
    </span>
  );
}

/**
 * 묶음마다 몇 줄을 보일까(순수). head: 묶음 위 여백 + 이름 줄, rows: 줄 높이(사이 여백 포함).
 * 묶음마다 이름과 첫 줄은 먼저 자리를 잡아 둔다(O-104) — 위 묶음이 길어도 「도는 중」이 통째로 사라지지 않는다. 남은 자리는 앞 묶음부터.
 * 그만큼도 안 들어가는 낮은 창은 접지 않고 굴린다(null).
 */
export function fitPicks(room: number, groups: readonly { head: number; rows: readonly number[] }[]): number[] | null {
  let left = room - groups.reduce((n, g) => n + g.head + (g.rows[0] ?? 0), 0);
  if (left < 0) return null;
  return groups.map((g) => {
    let n = Math.min(1, g.rows.length);
    while (n < g.rows.length && g.rows[n]! <= left) left -= g.rows[n++]!;
    return n;
  });
}

/**
 * 볼 세션이 단 높이를 넘으면 다 들어가는 줄까지만 보이고 나머지는 그 묶음 이름 오른쪽 「n개 더」로 접는다(O-93 — 글 중간에서 잘린 카드는 덜 만든 화면으로 보인다).
 * 줄 높이는 글자 크기 설정과 언어에 따라 달라 그린 뒤에 잰다.
 */
function useFoldPicks(open: boolean, sign: string) {
  const ref = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState<Readonly<Record<string, number>>>({});
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box?.querySelectorAll) return;
    const fit = () => {
      const groups = [...box.querySelectorAll<HTMLElement>(".shell-picks")].map((g) => ({ g, rows: [...g.querySelectorAll<HTMLElement>(".shell-pick")] }));
      for (const { rows } of groups) for (const e of rows) e.hidden = false;
      const measure = (): number[] | null => {
        const top = box.getBoundingClientRect().top - box.scrollTop;
        // 앞 줄의 아래에서 이 줄의 아래까지가 이 줄의 몫(여백 포함)
        let y = groups[0]!.g.previousElementSibling?.getBoundingClientRect().bottom ?? top;
        // 그림자가 아래 묶음에 닿지 않게 8 을 남긴다
        const room = box.clientHeight - 8 - (y - top);
        const sizes = groups.map(({ g, rows }) => {
          const head = (rows[0]?.getBoundingClientRect().top ?? g.getBoundingClientRect().bottom) - y;
          y += head;
          return {
            head,
            rows: rows.map((e) => {
              const end = e.getBoundingClientRect().bottom;
              const h = end - y;
              y = end;
              return h;
            }),
          };
        });
        return fitPicks(room, sizes);
      };
      box.removeAttribute("data-tight");
      let keep: number[] | null = null;
      if (!open && groups.length) {
        keep = measure();
        // 다 안 들어가면 「지금 볼 것」 카드도 한 줄로 줄여 다시 잰다(O-104)
        if (!keep || keep.some((n, k) => n < groups[k]!.rows.length)) {
          box.setAttribute("data-tight", "");
          keep = measure();
        }
      }
      const next: Record<string, number> = {};
      groups.forEach(({ g, rows }, k) => {
        const n = keep?.[k] ?? rows.length;
        rows.forEach((e, i) => (e.hidden = i >= n));
        next[g.getAttribute("aria-labelledby") ?? ""] = rows.length - n;
      });
      setHidden((was) => (Object.keys({ ...was, ...next }).every((k) => (was[k] ?? 0) === (next[k] ?? 0)) ? was : next));
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    // 단 높이뿐 아니라 메뉴 높이(글꼴이 늦게 옴·글자 크기 설정)가 바뀌어도 다시 잰다
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    const menu = box.querySelector(".shell-big");
    if (menu) ro.observe(menu);
    return () => ro.disconnect();
  }, [open, sign]);
  return { ref, hidden };
}

/** 도는 세션은 한 줄(O-104): 고리 · 이름 · 지금 하는 일 · 얼마나. 여럿이 돌아도 다 보이게 */
function RunRow({ p, on }: { p: SessionPick; on: boolean }) {
  return (
    <li className="shell-pick shell-pick--run" data-kind={p.kind}>
      <a className="shell-pick__in" href={p.href} aria-current={on ? "page" : undefined} title={[p.title, p.project, p.doing].filter(Boolean).join(" — ")}>
        <RunRing size={12} label={t("common.running")} />
        <span className="shell-pick__title">{p.title}</span>
        <span className="shell-pick__more t-caption">{p.doing || p.project}</span>
        <span className="shell-pick__when t-caption">{p.when}</span>
      </a>
    </li>
  );
}

function PickRow({ p, on }: { p: SessionPick; on: boolean }) {
  const ask = p.kind === "question" || p.kind === "approval" ? p.kind : null;
  if (p.kind === "running") return <RunRow p={p} on={on} />;
  return (
    <li className={`shell-pick${askHl(ask)}`} data-kind={p.kind}>
      <a className="shell-pick__in" href={p.href} aria-current={on ? "page" : undefined} title={[p.title, p.project, p.doing].filter(Boolean).join(" — ")}>
        <span className="shell-pick__title">{p.title}</span>
        <span className="shell-pick__sub t-caption">
          {ask ? (
            <AskMark kind={ask} />
          ) : (
            <span className={`shell-pick__word t-label shell-pick__word--${p.kind}`}>{t(p.kind === "error" ? "shell.pickError" : "shell.pickDone")}</span>
          )}
          <span className="shell-pick__when">{p.when}</span>
          {p.project && <span className="shell-pick__more">{p.project}</span>}
        </span>
      </a>
    </li>
  );
}

export function ContentsColumn({
  here,
  alerts,
  hashOf,
  talkWaiting = 0,
  todayNote = "",
  inboxUnseen = 0,
  picks = [],
  currentSession = null,
  boards = [],
  currentHash = "",
  errandsRunning = 0,
  onPick,
  onAgain,
  onFind,
  findKey = null,
  alert,
  usage,
  inSheet = false,
}: {
  here: Here;
  alerts: Record<TabId, PlaceAlert>;
  hashOf: (t: TabId) => string;
  /** 대화에서 기다리는 승인 수 */
  talkWaiting?: number;
  /** 오늘 줄 오른쪽: 남은 할 일·일정 */
  todayNote?: string;
  inboxUnseen?: number;
  /** 볼 세션(recommend.ts sessionPicks — 차례대로) */
  picks?: readonly SessionPick[];
  /** 지금 연 세션 키 */
  currentSession?: string | null;
  /** 「대시보드」 아래에 세울 자주 보는 것(O-81) */
  boards?: readonly { key: string; name: string; href: string }[];
  /** 지금 주소(그 줄을 켠다) */
  currentHash?: string;
  /** 지금 도는 심부름 수 */
  errandsRunning?: number;
  onPick?: () => void;
  onAgain?: () => void;
  onFind?: () => void;
  /** 찾기 단축키 글(⌘K) */
  findKey?: string | null;
  /** 설정 줄의 「확인할 것」(새 버전·Google 다시 연결) */
  alert: boolean;
  /** 늘 보이는 사용량 한 줄(O-40) */
  usage?: ReactNode;
  /** 폰 「메뉴」 시트 안(O-100): 워드마크는 시트 머리가 맡고, 시트가 굴리니 접지 않는다 */
  inSheet?: boolean;
}) {
  useT();
  const conn = useConnState();
  const look = picks.filter((p) => p.kind !== "running");
  const running = picks.filter((p) => p.kind === "running");
  const again = (on: boolean, href: string) => (e: { preventDefault: () => void }) => {
    if (on && href === location.hash) {
      e.preventDefault();
      onAgain?.();
      return;
    }
    onPick?.();
  };
  const menu = [
    {
      id: "talk" as keyof typeof PLAIN,
      label: t("shell.talk"),
      href: TALK_HASH,
      to: TALK_HASH,
      a: (talkWaiting ? { kind: "count", n: talkWaiting, label: t("shell.workshopAsks", { count: talkWaiting }) } : null) as PlaceAlert,
      run: 0,
    },
    ...BIG_TABS.map((tab) => ({
      id: tab as keyof typeof PLAIN,
      label: TABS.find((p) => p.tab === tab)!.label,
      href: hashOf(tab),
      to: tab as string,
      a: alerts[tab] ?? null,
      run: tab === "workshop" ? running.length : tab === "errands" ? errandsRunning : 0,
    })),
    { id: "tools" as keyof typeof PLAIN, label: t("shell.tools"), href: TOOLS_HASH, to: TOOLS_HASH, a: null as PlaceAlert, run: 0 },
  ];
  const often: { id: Here; label: string; href: string; to: string; note: ReactNode }[] = [
    { id: "today", label: t("shell.tabToday"), href: hashOf("today"), to: "today", note: todayNote },
    { id: "plan", label: t("shell.tabPlan"), href: hashOf("plan"), to: "plan", note: alerts.plan ? t("shell.planDue") : "" },
    { id: "records", label: t("shell.tabRecords"), href: hashOf("records"), to: "records", note: "" },
    { id: "inbox", label: t("shell.inbox"), href: INBOX_HASH, to: INBOX_HASH, note: inboxUnseen ? <Counted text={t("shell.newInbox", { count: inboxUnseen })} n={inboxUnseen} /> : "" },
  ];
  const seldom = [
    { id: "library", label: t("shell.library"), href: WORKSHOP_DRAFTS_HASH },
    { id: "settings", label: t("shell.settings"), href: SETTINGS_HASH },
  ];
  const lost = conn === "reconnecting";
  const [open, setOpen] = useState(false);
  const first = look.length ? "picks-now" : "picks-running";
  const fold = useFoldPicks(open || inSheet, [...look, ...running].map((p) => p.key).join() + `|${boards.length}|${lost}`);
  return (
    <nav className={`shell-contents${inSheet ? " shell-contents--sheet" : ""}`} aria-label={t("shell.contentsLabel")}>
      {/* 위만 단 안에서 스크롤하고, 아래 묶음(사용량·드물게 가는 줄)은 늘 제자리(O-40) */}
      <div className="shell-contents__scroll" ref={fold.ref}>
        <div className="shell-contents__top">
          {!inSheet && (
            <a className="shell-contents__mark" href={TALK_HASH} aria-label={t("shell.homeLabel")} onClick={onPick}>
              <Wordmark />
            </a>
          )}
          {onFind && (
            <button type="button" className="shell-contents__find" onClick={onFind} aria-haspopup="dialog">
              <Icon name="search" size={14} />
              {t("shell.find")}
              {findKey && <kbd className="shell-contents__key">{findKey}</kbd>}
            </button>
          )}
        </div>
        <ul className="shell-big">
          {menu.map((m) => {
            const on = here === m.id;
            return (
              <li key={m.id}>
                <a className={`shell-big__in${on ? " shell-big__in--on" : ""}`} href={m.href} aria-current={on ? "page" : undefined} title={keyTitle(m.label, m.to)} onClick={again(on, m.href)}>
                  <span className="shell-big__stone" aria-hidden="true">
                    {m.id === "talk" ? <span className="shell-big__bead" /> : <PlaceIcon name={m.id as PlaceIconId} size={22} />}
                  </span>
                  <span className="shell-big__text">
                    <span className="shell-big__name">{m.label}</span>
                    <NowLine a={m.a} run={m.run} plain={t(PLAIN[m.id])} />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
        <ul className="shell-often">
          {often.map((m) => (
            <li key={m.id}>
              <a className="shell-often__in" href={m.href} aria-current={here === m.id ? "page" : undefined} title={keyTitle(m.label, m.to)} onClick={again(here === m.id, m.href)}>
                <span>{m.label}</span>
                {m.note && <span className="shell-often__note t-caption">{m.note}</span>}
              </a>
              {m.id === "records" && boards.length > 0 && (
                <ul className="shell-boards">
                  {boards.map((b) => (
                    <li key={b.key}>
                      <a className="shell-boards__in" href={b.href} aria-current={currentHash === b.href || currentHash.startsWith(`${b.href}/`) ? "page" : undefined} onClick={onPick}>
                        {b.name}
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        {(
          [
            ["picks-now", t("shell.picksNow"), look],
            ["picks-running", t("shell.picksRunning", { n: running.length }), running],
          ] as const
        ).map(
          ([id, label, rows]) =>
            rows.length > 0 && (
              <section key={id} className="shell-picks" aria-labelledby={id}>
                <div className="shell-picks__head">
                  <h2 className="t-label shell-picks__label" id={id}>
                    {label}
                  </h2>
                  {((fold.hidden[id] ?? 0) > 0 || (open && id === first)) && !inSheet && (
                    <button type="button" className="shell-picks__more" aria-expanded={open} onClick={() => setOpen(!open)}>
                      {open ? t("shell.picksLess") : t("shell.picksMore", { count: fold.hidden[id] ?? 0 })}
                    </button>
                  )}
                </div>
                <ul className="shell-picks__list">
                  {rows.map((p) => (
                    <PickRow key={p.key} p={p} on={p.key === currentSession} />
                  ))}
                </ul>
              </section>
            ),
        )}
      </div>
      <div className="shell-contents__dock">
        {lost && (
          <p className="shell-contents__conn t-caption t-seal" role="status">
            {CONN_WORD[conn]}
          </p>
        )}
        {usage}
        <div className="shell-contents__foot">
          {seldom.map((m) => (
            <a key={m.id} className="shell-seldom" href={m.href} aria-current={here === m.id ? "page" : undefined} title={keyTitle(m.label, m.href)} onClick={again(here === m.id, m.href)}>
              {m.label}
              {m.id === "settings" && alert && <span className="shell-seldom__dot" role="img" aria-label={t("shell.needsCheckWord")} />}
            </a>
          ))}
          {/* 말로 조작 켜기(O-43): 앱 전체를 조작하니 늘 보이는 이 묶음에 — 세션 화면에서도 보인다 */}
          <VoiceToggle keyHint />
        </div>
      </div>
    </nav>
  );
}
