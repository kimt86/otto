// 목차 단(넓은 화면 왼쪽 232px) — docs/design.md §4.3.
// 위 워드마크 ❛TT❛(O-36). `01 오늘 … 05 들은 것`(번호 serif caption ink-3, 이름 serif 19). 켜진 자리 앞 인주 점.
// 자리마다 아래 caption 한 줄 살아 있는 요약. 그 아래 괘선, 프로젝트 이름 목록(최근 들른 순 — project-visits.ts, 조용한 것은 ink-3).
// 질문·승인 카드를 기다리는 세션이 있는 프로젝트는 강조(asking.tsx — 인주 물 + 왼쪽 인주 괘 + 이름 옆 「질문」·「승인」, O-68) + 아래 그 세션 이름 한 줄(누르면 그 세션).
//   그런 프로젝트는 목록 맨 위로 올리고 9개 너머라도 남긴다(단이 낮아 프로젝트 칸이 두세 줄뿐 — 스크롤 없이 보이게).
// 「내 차례」 표시는 뺐다(2026-12-11 사용자 「전혀 공감이 안 됨」). 내가 답할 것은 작업실 자리 줄 숫자·승인함이 알린다.
// 맨 아래 「도구」(O-39 — OTTO 안 작은 앱, 수 없음) · 「자료실」(O-34 — 작업실 시안 모음, 수 없음) · 「알림함」(안 본 수 — O-32) · 사용량 한 줄(O-40 — usage-glance.tsx) · 상태 점 + 「나와 OTTO」 + 말로 조작 켜기(O-43). 아이콘 없음.
import { VoiceToggle } from "../voice/voice-toggle.tsx";
import type { ReactNode } from "react";
import { INBOX_HASH, TABS, TOOLS_HASH, WORKSHOP_DRAFTS_HASH, type Tab, type TabId } from "../nav.ts";
import { countText } from "../inbox-model.ts";
import { projectHash } from "../projects/room-model.ts";
import { Wordmark } from "../design/otto-dot.tsx";
import { goKeyOf } from "./keys.ts";
import type { PlaceAlert } from "./place-row.tsx";
import { t, useT } from "../i18n.ts";
import { StatusDot } from "./status-dot.tsx";
import type { ContentsProject } from "./summaries.ts";
import { AskMark, askHl, useAsking, type AskKind } from "../asking.tsx";
import { askRowFace, useSessionTitle } from "../projects/ask-row.tsx";

/** 프로젝트 목록에 보일 수(넘치면 「모든 프로젝트 N」) */
export const CONTENTS_PROJECTS = 9;

/** 목차 단 자리 줄 title: 「오늘 · G O」(단축키 O-38 — 마우스를 올리면 보인다. 아래 도구·자료실·알림함 열쇠는 단축키 표에) */
const keyTitle = (label: string, to: string): string => {
  const k = goKeyOf(to);
  return k ? `${label} · ${k}` : label;
};

export function ContentsColumn({
  current,
  currentProject,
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
  // 기다리는 프로젝트는 맨 위로(단 높이 900px 에서 프로젝트 칸이 두세 줄이라 스크롤 없이 보이게), 9개 너머라도 남긴다
  const waiting = projects.filter((p) => !!askOf(p));
  const shown = [...waiting, ...projects.filter((p) => !askOf(p)).slice(0, Math.max(0, CONTENTS_PROJECTS - waiting.length))];
  return (
    <nav className="shell-contents" aria-label={t("shell.contentsLabel")}>
      {/* 위(워드마크·자리·프로젝트)만 단 안에서 스크롤하고, 아래 묶음(도구·자료실·알림함·사용량·나와 OTTO)은 늘 제자리(O-40) */}
      <div className="shell-contents__scroll">
        <a className="shell-contents__mark" href="#/today" aria-label={t("shell.homeLabel")} onClick={onPick}>
          <Wordmark />
        </a>
        <ol className="shell-contents__places">
          {TABS.map((x, i) => {
            const on = current === x.tab;
            const a = alerts[x.tab];
            const href = hashOf(x.tab);
            return (
              <li key={x.tab}>
                <a
                  className={`shell-toc${on ? " shell-toc--on" : ""}`}
                  href={href}
                  aria-current={on ? "page" : undefined}
                  title={keyTitle(x.label, x.tab)}
                  onClick={(e) => {
                    if (on && href === location.hash) {
                      e.preventDefault();
                      onAgain?.();
                      return;
                    }
                    onPick?.();
                  }}
                >
                  <span className="shell-toc__no" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  {/* 켜진 자리에는 알림 점을 그리지 않는다 — 앞의 켜짐 점과 겹쳐서(J1-5, 자리 줄과 같은 규칙) */}
                  <span className="shell-toc__name">
                    {x.label}
                    {a?.kind === "count" ? <span className="shell-toc__count">{a.n}</span> : a && !on ? <span className={`shell-toc__alert${a.kind === "breathe" ? " shell-toc__alert--breathe" : ""}`} aria-label={a.label} role="img" /> : a ? <span className="d-sr">{` — ${a.label}`}</span> : null}
                  </span>
                  {lines[x.tab] && <span className="shell-toc__sum">{lines[x.tab]}</span>}
                </a>
              </li>
            );
          })}
        </ol>
        {shown.length > 0 && (
          <div className="shell-contents__projects">
            <p className="t-label shell-contents__eyebrow">{t("shell.projects")}</p>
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
            {projects.length > shown.length && (
              <a className="shell-contents__more t-caption" href="#/workshop/projects">
                {t("shell.allProjects", { count: projects.length })}
              </a>
            )}
          </div>
        )}
      </div>
      <div className="shell-contents__dock">
        <div className="shell-contents__links">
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
