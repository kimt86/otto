// 목차 단(넓은 화면 왼쪽 232px) — docs/design.md §4.3.
// 위 워드마크 ❛TT❛(O-36) → 「OTTO」 → 「내 기록」 여섯(날짜로 보기 · 주제로 보기 · 가계부 · 운동 · 식사 · 일기) → 심부름 · 작업실 · 들은 것(O-77).
//   대화가 첫 화면이라 그 아래는 OTTO 가 정리해 둔 기록과 맡겨 둔 일이다. 오늘·계획은 아래 묶음 낱말로(주소는 그대로, 위쪽 탭으로도 연다).
// 켜진 줄 앞 인주 점. 심부름·작업실·들은 것 아래 caption 한 줄 살아 있는 요약.
// 질문·승인 카드를 기다리는 프로젝트만 「OTTO」 바로 아래(높이 900 에서도 굴리지 않고 보이게) 강조 줄(asking.tsx — 인주 물 + 왼쪽 인주 괘 + 「질문」·「승인」, O-68) + 그 세션 이름 한 줄(누르면 그 세션).
//   나머지 프로젝트는 작업실과 위쪽 탭이 맡는다(O-77).
// 맨 아래 「오늘」·「계획」 · 「도구」(O-39) · 「자료실」(O-34) · 「알림함」(안 본 수 — O-32) · 사용량 한 줄(O-40 — usage-glance.tsx) · 상태 점 + 「나와 OTTO」 + 말로 조작 켜기(O-43). 아이콘 없음.
import { VoiceToggle } from "../voice/voice-toggle.tsx";
import type { ReactNode } from "react";
import { INBOX_HASH, PAGES_HASH, RECORDS_HASH, TABS, tabPathHash, TALK_HASH, TOOLS_HASH, WORKSHOP_DRAFTS_HASH, type Tab, type TabId } from "../nav.ts";
import { countText } from "../inbox-model.ts";
import { recordName } from "./tabs.ts";
import { projectHash } from "../projects/room-model.ts";
import { Wordmark } from "../design/otto-dot.tsx";
import { goKeyOf } from "./keys.ts";
import type { PlaceAlert } from "./place-row.tsx";
import { t, useT } from "../i18n.ts";
import { StatusDot } from "./status-dot.tsx";
import type { ContentsProject } from "./summaries.ts";
import { AskMark, askHl, useAsking, type AskKind } from "../asking.tsx";
import { askRowFace, useSessionTitle } from "../projects/ask-row.tsx";

/** 「내 기록」 줄 — 기존 기록장(날·렌즈)과 주제 쪽 목록을 가리킨다. ref 는 위쪽 탭의 기록 대상과 같은 이름 */
export const CONTENTS_RECORDS: { ref: string; hash: string }[] = [
  { ref: "all", hash: RECORDS_HASH },
  { ref: "topics", hash: PAGES_HASH },
  ...["money", "body", "food", "words"].map((ref) => ({ ref, hash: tabPathHash("records", ref) })),
];
const WORK: readonly TabId[] = ["errands", "workshop", "heard"];
const LATER: readonly TabId[] = ["today", "plan"];

/** 목차 단 자리 줄 title: 「오늘 · G O」(단축키 O-38 — 마우스를 올리면 보인다. 아래 도구·자료실·알림함 열쇠는 단축키 표에) */
const keyTitle = (label: string, to: string): string => {
  const k = goKeyOf(to);
  return k ? `${label} · ${k}` : label;
};

export function ContentsColumn({
  current,
  currentProject,
  talkOn = false,
  recordOn = null,
  lines,
  alerts,
  projects,
  hashOf,
  onPick,
  onAgain,
  onMe,
  alert,
  inbox,
  libraryOn = false,
  toolsOn = false,
  usage,
}: {
  current: Tab;
  /** 지금 연 프로젝트 방 id */
  currentProject: string | null;
  /** 지금 대화 한 장(#/otto)인가 */
  talkOn?: boolean;
  /** 지금 보는 기록(위쪽 탭 대상의 ref — all·topics·money …). 기록이 아니면 null */
  recordOn?: string | null;
  lines: Record<TabId, string>;
  alerts: Record<TabId, PlaceAlert>;
  projects: ContentsProject[];
  hashOf: (t: TabId) => string;
  onPick?: () => void;
  onAgain?: () => void;
  onMe: () => void;
  /** 상태 점 옆 「확인할 것」(새 버전·Google 다시 연결) */
  alert: boolean;
  /** 알림함(O-32): 안 본 수 · 지금 알림함인가 */
  inbox?: { unseen: number; on: boolean };
  /** 지금 자료실(#/workshop/drafts…)인가(O-34) */
  libraryOn?: boolean;
  /** 지금 도구(#/tools…)인가(O-39) */
  toolsOn?: boolean;
  /** 늘 보이는 사용량 한 줄(O-40) */
  usage?: ReactNode;
}) {
  useT();
  const asks = useAsking();
  const titleOf = useSessionTitle();
  const askOf = (p: ContentsProject): AskKind | null => asks.many(p.sessions ?? []) ?? (!p.sessions && p.approvals > 0 ? "approval" : null);
  const shown = projects.filter((p) => !!askOf(p));
  const again = (on: boolean, href: string) => (e: { preventDefault: () => void }) => {
    if (on && href === location.hash) {
      e.preventDefault();
      onAgain?.();
      return;
    }
    onPick?.();
  };
  /** 자리 알림: 숫자 또는 점(켜진 자리에는 점을 그리지 않는다 — 앞의 켜짐 점과 겹쳐서, J1-5) */
  const alertOf = (tab: TabId, on: boolean) => {
    const a = alerts[tab];
    if (!a) return null;
    if (a.kind === "count") return <span className="shell-toc__count">{a.n}</span>;
    return on ? <span className="d-sr">{` — ${a.label}`}</span> : <span className={`shell-toc__alert${a.kind === "breathe" ? " shell-toc__alert--breathe" : ""}`} aria-label={a.label} role="img" />;
  };
  return (
    <nav className="shell-contents" aria-label={t("shell.contentsLabel")}>
      {/* 위(워드마크·자리·프로젝트)만 단 안에서 스크롤하고, 아래 묶음(도구·자료실·알림함·사용량·나와 OTTO)은 늘 제자리(O-40) */}
      <div className="shell-contents__scroll">
        <a className="shell-contents__mark" href={TALK_HASH} aria-label={t("shell.homeLabel")} onClick={onPick}>
          <Wordmark />
        </a>
        <ul className="shell-contents__places">
          <li>
            <a className={`shell-toc${talkOn ? " shell-toc--on" : ""}`} href={TALK_HASH} aria-current={talkOn ? "page" : undefined} title={keyTitle(t("shell.talk"), TALK_HASH)} onClick={again(talkOn, TALK_HASH)}>
              <span className="shell-toc__name">{t("shell.talk")}</span>
            </a>
          </li>
        </ul>
        {shown.length > 0 && (
          <div className="shell-contents__projects">
            <p className="t-label shell-contents__eyebrow">{t("shell.waitingProjects")}</p>
            <ul>
              {shown.map((p) => {
                const asking = askOf(p);
                const face = asking && p.sessions ? askRowFace(p.sessions, titleOf, asks.of) : null;
                return (
                  <li key={p.id} className={askHl(asking).trim() || undefined} data-ask={asking ? "1" : undefined}>
                    <a className={`shell-proj${p.quiet && !asking ? " shell-proj--quiet" : ""}${currentProject === p.id ? " shell-proj--on" : ""}`} href={projectHash(p.id)} aria-current={currentProject === p.id ? "page" : undefined}>
                      <span className="shell-proj__name">{p.name}</span>
                      <AskMark kind={asking} />
                    </a>
                    {face && (
                      <a className="shell-proj__ask t-caption" href={face.href}>
                        <span className="shell-proj__ask-title">{face.title}</span>
                        {face.more > 0 && <span className="shell-proj__ask-more">{t("workshop.askRowMore", { n: face.more })}</span>}
                        <span aria-hidden="true"> →</span>
                      </a>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <p className="t-label shell-contents__eyebrow" id="contents-records">
          {t("shell.myRecords")}
        </p>
        <ul className="shell-contents__places" aria-labelledby="contents-records">
          {CONTENTS_RECORDS.map((r) => {
            const on = recordOn === r.ref;
            const label = recordName(r.ref);
            return (
              <li key={r.ref}>
                <a className={`shell-toc shell-toc--small${on ? " shell-toc--on" : ""}`} href={r.hash} aria-current={on ? "page" : undefined} title={r.ref === "all" ? keyTitle(label, "records") : undefined} onClick={again(on, r.hash)}>
                  <span className="shell-toc__name">{label}</span>
                </a>
              </li>
            );
          })}
        </ul>
        <ul className="shell-contents__places shell-contents__places--work">
          {WORK.map((tab) => {
            const x = TABS.find((p) => p.tab === tab)!;
            const on = current === tab;
            const href = hashOf(tab);
            return (
              <li key={tab}>
                <a className={`shell-toc${on ? " shell-toc--on" : ""}`} href={href} aria-current={on ? "page" : undefined} title={keyTitle(x.label, tab)} onClick={again(on, href)}>
                  <span className="shell-toc__name">
                    {x.label}
                    {alertOf(tab, on)}
                  </span>
                  {lines[tab] && <span className="shell-toc__sum">{lines[tab]}</span>}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="shell-contents__dock">
        <div className="shell-contents__links">
          {LATER.map((tab) => {
            const x = TABS.find((p) => p.tab === tab)!;
            const on = current === tab && !talkOn;
            const href = hashOf(tab);
            return (
              <a key={tab} className={`shell-contents__link${on ? " shell-contents__link--on" : ""}`} href={href} aria-current={on ? "page" : undefined} title={keyTitle(x.label, tab)} onClick={again(on, href)}>
                {x.label}
                {alertOf(tab, on)}
              </a>
            );
          })}
          <a className={`shell-contents__link${toolsOn ? " shell-contents__link--on" : ""}`} href={TOOLS_HASH} aria-current={toolsOn ? "page" : undefined} onClick={onPick}>
            {t("shell.tools")}
          </a>
          <a className={`shell-contents__link${libraryOn ? " shell-contents__link--on" : ""}`} href={WORKSHOP_DRAFTS_HASH} aria-current={libraryOn ? "page" : undefined} onClick={onPick}>
            {t("shell.library")}
          </a>
          {inbox && (
            <a className={`shell-contents__link${inbox.on ? " shell-contents__link--on" : ""}`} href={INBOX_HASH} aria-current={inbox.on ? "page" : undefined} onClick={onPick}>
              {t("shell.inbox")}
              {inbox.unseen > 0 && <span className="shell-toc__count">{countText(inbox.unseen)}</span>}
              {inbox.unseen > 0 && <span className="d-sr">{t("shell.newInboxSr", { count: inbox.unseen })}</span>}
            </a>
          )}
        </div>
        {usage}
        <div className="shell-contents__foot">
          <StatusDot alert={alert} onClick={onMe} />
          <button type="button" className="shell-contents__me" onClick={onMe} aria-haspopup="dialog">
            {t("shell.meAndOtto")}
          </button>
          {/* 말로 조작 켜기(O-43): 앱 전체를 조작하니 늘 보이는 이 묶음에 — 세션 화면에서도 보인다 */}
          <VoiceToggle keyHint />
        </div>
      </div>
    </nav>
  );
}
