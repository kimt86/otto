// 왼쪽 단(넓은 화면 232px) — docs/design.md §4.3(O-78).
// 위 워드마크 ❛TT❛(O-36) → 큰 메뉴 넷 「OTTO · ASIDE · WORK · LIVE」 → 「지금 볼 것」(추천 — recommend.ts) → 「도는 중」(지금 도는 세션).
//   메뉴 오른쪽에는 사실만: 답 기다림 수(인주 숫자) · 도는 수(소나무 고리 + 수, running.tsx) · 듣는 중이면 숨쉬는 점.
//   오늘·계획·기록·도구·자료실·알림함은 메뉴에서 걷었다 — 볼 일이 있을 때만 추천에 서고, 늘 가는 길은 「나와 OTTO」 시트·⌘K·G 단축키·위쪽 탭의 +.
// 맨 아래 사용량 한 줄(O-40 — usage-glance.tsx) · 상태 점 + 「나와 OTTO」 + 말로 조작 켜기(O-43). 아이콘 없음.
import { VoiceToggle } from "../voice/voice-toggle.tsx";
import type { ReactNode } from "react";
import { TABS, TALK_HASH, type Tab, type TabId } from "../nav.ts";
import { Wordmark } from "../design/otto-dot.tsx";
import { goKeyOf } from "./keys.ts";
import type { PlaceAlert } from "./place-row.tsx";
import { t, useT } from "../i18n.ts";
import { StatusDot } from "./status-dot.tsx";
import { AskMark, askHl } from "../asking.tsx";
import { RunMark, RunRing, runHl } from "../running.tsx";
import type { PlacePick, SessionPick } from "./recommend.ts";

const MENU: readonly TabId[] = ["errands", "workshop", "heard"];

/** 메뉴 title: 「WORK · G W」(단축키 O-38 — 마우스를 올리면 보인다) */
const keyTitle = (label: string, to: string): string => {
  const k = goKeyOf(to);
  return k ? `${label} · ${k}` : label;
};

function PickRow({ p, on }: { p: SessionPick; on: boolean }) {
  const ask = p.kind === "question" || p.kind === "approval" ? p.kind : null;
  const running = p.kind === "running";
  const sub = running ? p.doing || p.project : p.project;
  return (
    <li className={`shell-pick${askHl(ask)}${runHl(running)}`} data-kind={p.kind}>
      <a className="shell-pick__in" href={p.href} aria-current={on ? "page" : undefined} title={[p.title, p.project, p.doing].filter(Boolean).join(" — ")}>
        <span className="shell-pick__title">{p.title}</span>
        <span className="shell-pick__sub t-caption">
          {ask ? (
            <AskMark kind={ask} />
          ) : running ? (
            <RunMark time={p.when} />
          ) : (
            <span className={`shell-pick__word t-label shell-pick__word--${p.kind}`}>{t(p.kind === "error" ? "shell.pickError" : "shell.pickDone")}</span>
          )}
          {!running && <span className="shell-pick__when">{p.when}</span>}
          {sub && <span className="shell-pick__more">{sub}</span>}
        </span>
      </a>
    </li>
  );
}

export function ContentsColumn({
  current,
  talkOn = false,
  alerts,
  hashOf,
  picks = [],
  places = [],
  currentSession = null,
  errandsRunning = 0,
  onPick,
  onAgain,
  onMe,
  alert,
  usage,
}: {
  current: Tab;
  /** 지금 대화 한 장(#/otto)인가 */
  talkOn?: boolean;
  alerts: Record<TabId, PlaceAlert>;
  hashOf: (t: TabId) => string;
  /** 볼 세션(recommend.ts sessionPicks — 차례대로) */
  picks?: readonly SessionPick[];
  /** 세션이 아닌 볼 화면(placePicks) */
  places?: readonly PlacePick[];
  /** 지금 연 세션 키 */
  currentSession?: string | null;
  /** 지금 도는 심부름 수 */
  errandsRunning?: number;
  onPick?: () => void;
  onAgain?: () => void;
  onMe: () => void;
  /** 상태 점 옆 「확인할 것」(새 버전·Google 다시 연결) */
  alert: boolean;
  /** 늘 보이는 사용량 한 줄(O-40) */
  usage?: ReactNode;
}) {
  useT();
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
    { id: "talk", label: t("shell.talk"), href: TALK_HASH, on: talkOn, to: TALK_HASH, a: null as PlaceAlert, run: 0 },
    ...MENU.map((tab) => ({
      id: tab as string,
      label: TABS.find((p) => p.tab === tab)!.label,
      href: hashOf(tab),
      on: !talkOn && current === tab,
      to: tab as string,
      a: alerts[tab] ?? null,
      run: tab === "workshop" ? running.length : tab === "errands" ? errandsRunning : 0,
    })),
  ];
  return (
    <nav className="shell-contents" aria-label={t("shell.contentsLabel")}>
      {/* 위(워드마크·메뉴·추천)만 단 안에서 스크롤하고, 아래 묶음(사용량·나와 OTTO)은 늘 제자리(O-40) */}
      <div className="shell-contents__scroll">
        <a className="shell-contents__mark" href={TALK_HASH} aria-label={t("shell.homeLabel")} onClick={onPick}>
          <Wordmark />
        </a>
        <ul className="shell-big">
          {menu.map((m) => (
            <li key={m.id}>
              <a className={`shell-big__in${m.on ? " shell-big__in--on" : ""}`} href={m.href} aria-current={m.on ? "page" : undefined} title={keyTitle(m.label, m.to)} onClick={again(m.on, m.href)}>
                <span className="shell-big__name">{m.label}</span>
                {m.a?.kind === "count" && (
                  <span className="shell-big__ask">
                    <span aria-hidden="true">{m.a.n}</span>
                    <span className="d-sr">{m.a.label}</span>
                  </span>
                )}
                {(m.a?.kind === "dot" || m.a?.kind === "breathe") && <span className={`shell-big__dot${m.a.kind === "breathe" ? " shell-big__dot--breathe" : ""}`} aria-label={m.a.label} role="img" />}
                {m.run > 0 && (
                  <span className="shell-big__run">
                    <RunRing size={13} />
                    <span aria-hidden="true">{m.run}</span>
                    <span className="d-sr">{t("common.runningN", { n: m.run })}</span>
                  </span>
                )}
              </a>
            </li>
          ))}
        </ul>
        <section className="shell-picks" aria-labelledby="picks-now">
          <h2 className="t-label shell-picks__label" id="picks-now">
            {t("shell.picksNow")}
          </h2>
          {look.length === 0 ? (
            <p className="t-caption shell-picks__empty">{t("shell.picksEmpty")}</p>
          ) : (
            <ul className="shell-picks__list">
              {look.map((p) => (
                <PickRow key={p.key} p={p} on={p.key === currentSession} />
              ))}
            </ul>
          )}
        </section>
        {running.length > 0 && (
          <section className="shell-picks" aria-labelledby="picks-running">
            <h2 className="t-label shell-picks__label" id="picks-running">
              {t("shell.picksRunning", { n: running.length })}
            </h2>
            <ul className="shell-picks__list">
              {running.map((p) => (
                <PickRow key={p.key} p={p} on={p.key === currentSession} />
              ))}
            </ul>
          </section>
        )}
        {places.length > 0 && (
          <ul className="shell-goes" aria-label={t("shell.picksPlaces")}>
            {places.map((p) => (
              <li key={p.key}>
                <a className="shell-goes__in" href={p.href} onClick={onPick}>
                  <span>{p.label}</span>
                  {p.note && <span className="shell-goes__note t-caption">{p.note}</span>}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="shell-contents__dock">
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
