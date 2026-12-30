// 세션 화면 머리 — docs/design.md §5.4 「세션 화면」.
//   O-32(2026-12-11 사용자 「세션 헤드 부분 너무 공간이 크다」) 뒤 꼴: 넓은 화면은 한 줄 「프로젝트 / 이름 ⌄ · 상태 낱말 · 메타 … ‹ › · 중단 · ⋯」(61px),
//   폰은 「← 이름 ⌄ … 정보 · ⋯」(44px) + caption 한 줄 「프로젝트 · 상태 낱말 · git · 모델 · effort · 모드 · 재시작/업데이트 · 컨텍스트 %」(81px). 옛 꼴은 181px · 123px.
//   상태는 낱말(「승인 기다림」 인주 · 「도는 중」 숨쉬는 점 · 「기다림」 · 「끝남」 ink-3). 배지·알약·아이콘 상자 없음.
//   메타(mono): git 묶음(호스트·브랜치 — 보이기만) · 모델 묶음(모델 · effort · 권한 모드 — 낱말마다 그 시트를 연다). auto 가 아니면 모드 낱말이 인주.
// 「중단」은 일하는 중·승인 대기일 때만(급할 때 한 번에). 종료·이름 바꾸기 등은 ⋯ 안.
import type { CcSession } from "../api.ts";
import { ConnWord } from "../shell/status-dot.tsx";
import { sessionDisplayName } from "@otto/shared/workspace";
import { ctxText } from "../sessions.tsx";
import { sessionOwnName } from "@otto/shared/workspace";
import { Icon, PlaceIcon } from "../design/icon.tsx";
import type { SessionPaneView } from "../term/model.ts";
import { ViewSwitch } from "../term/switch.tsx";
import { openPlaces } from "../shell/line-events.ts";
import { level } from "../usage.ts";
import type { CcLayout } from "./layout.ts";
import { displayState, runningSubagents } from "./list-model.ts";
import type { DisplayState } from "../ui/marks.tsx";
import { modeChipText } from "./mode-sheet.tsx";
import { UpdateChip } from "./update.tsx";
import { EFFORT_LABEL } from "@otto/shared/cc-effort";
import type { PermissionMode } from "@otto/shared/cc-mode";
import { workspaceName } from "@otto/shared/workspace";
import { serviceMark } from "@otto/shared/agents";
import { t, useT } from "../i18n.ts";
import { RunMark } from "../running.tsx";
import { AskMark, useAsking } from "../asking.tsx";

/** 요약 한 줄의 조각: strong = 굵게(모델·effort·모드 값), warn = 노랑(auto 꺼짐·연결 끊김).
 *  group = 어느 묶음인가(12-03 리디자인 8 — 「git, 모델 관련 정보는 분리해」): git = 호스트·워크스페이스·브랜치(보이기만), model = 모델·effort·권한 모드(누르면 그 시트). key = model 묶음 조각이 여는 시트 */
export interface SumPart {
  text: string;
  strong?: boolean;
  warn?: boolean;
  group: "git" | "model";
  key?: "model" | "effort" | "mode";
}

/**
 * 세션 머리 요약 조각(2026-11-12 리디자인 A ② R10, 12-03 리디자인 8 에서 두 묶음): git 묶음(호스트 · 워크스페이스 · 브랜치) + model 묶음(모델 · effort · 권한 모드).
 * 호스트는 여럿이거나(넓은 화면만) 끊겼을 때 맨 앞에. 모르는 값(모델·effort·모드를 아직 못 읽음)과 끝난 세션의 모델·effort·모드는 뺀다.
 * narrow 는 effort 를 값만(「medium」). 브랜치는 폰에서도 보인다(묶음이 따로라 좁으면 git 쪽이 먼저 「…」로 줄어든다).
 */
export function headSummary(
  s: Pick<CcSession, "host" | "hostConnected" | "workspace" | "cwd" | "branch" | "model" | "effort" | "state"> & Partial<Pick<CcSession, "agent" | "acp">>,
  mode: PermissionMode | null,
  o: { showHost: boolean; narrow: boolean; noWorkspace?: boolean },
): SumPart[] {
  const out: SumPart[] = [];
  if ((o.showHost && !o.narrow) || !s.hostConnected) out.push({ group: "git", text: s.hostConnected ? s.host : t("session.sessionHeaderHostLost", { host: s.host }), ...(s.hostConnected ? {} : { warn: true }) });
  const ws = workspaceName(s);
  // 머리는 이름 앞 알약에 워크스페이스가 이미 있다
  if (ws && !o.noWorkspace) out.push({ group: "git", text: ws });
  if (s.branch) out.push({ group: "git", text: s.branch });
  if (s.state === "ended") return out;
  if (s.model) out.push({ group: "model", key: "model", text: s.model, strong: true });
  if (s.effort) out.push({ group: "model", key: "effort", text: o.narrow ? EFFORT_LABEL[s.effort] : `effort ${EFFORT_LABEL[s.effort]}`, strong: true });
  // ACP 세션(O-58): 모드는 그 에이전트의 모드 이름(Claude 의 auto 경고 규칙은 쓰지 않는다)
  if (s.agent) {
    const m = s.acp?.modeId ? (s.acp.modes.find((x) => x.id === s.acp?.modeId)?.name ?? s.acp.modeId) : null;
    if (m) out.push({ group: "model", key: "mode", text: m, strong: true });
  } else if (mode) out.push({ group: "model", key: "mode", text: modeChipText(mode), strong: true, ...(mode === "auto" ? {} : { warn: true }) });
  return out;
}

export const summaryText = (parts: SumPart[]) => parts.map((p) => p.text).join(", ");

const KEY_LABEL = {
  get model() { return t("session.sessionHeaderKeyModel"); },
  effort: "effort",
  get mode() { return t("session.sessionHeaderKeyMode"); },
};
const partClass = (p: SumPart) => `ccs-head__part${p.strong ? " ccs-head__part--b" : ""}${p.warn ? " ccs-head__part--warn" : ""}`;

/** 머리의 세션 이름(프로젝트 이름은 따로 — 같으면 세션 ID 앞 8자) */
export function sessionOwnTitle(s: CcSession): string {
  const own = sessionOwnName(s);
  const ws = workspaceName(s);
  return own && own.toLowerCase() !== ws.toLowerCase() ? own : own || s.sessionId.slice(0, 8);
}

/** 상태 낱말(docs/design.md §5.4) */
export const STATE_WORD: Record<DisplayState, string> = {
  get needs_attention() { return t("session.sessionHeaderStateNeedsAttention"); },
  get working() { return t("session.sessionHeaderStateWorking"); },
  get waiting_input() { return t("session.sessionHeaderStateWaitingInput"); },
  get idle() { return t("session.sessionHeaderStateIdle"); },
  get done() { return t("session.sessionHeaderStateDone"); },
  get error() { return t("session.sessionHeaderStateError"); },
  get ended() { return t("session.sessionHeaderStateEnded"); },
  get unknown() { return t("session.sessionHeaderStateUnknown"); },
};

export function StateWordCc({ state }: { state: DisplayState }) {
  useT();
  if (state === "working") return <RunMark className="ccs-state--working" />;
  return (
    <span className={`ccs-state ccs-state--${state}`} data-state={state}>
      {STATE_WORD[state]}
    </span>
  );
}

/** 옆 세션 ‹ › (좌우 밀기의 보이는 길) */
export interface SessionSteps {
  prev: { href: string; name: string } | null;
  next: { href: string; name: string } | null;
}

export function SessionHeader({
  session,
  now,
  layout,
  back,
  showHost,
  sendable,
  infoOpen,
  onBack,
  listToggle,
  onInfo,
  onInterrupt,
  onMore,
  onSettings,
  update,
  mode = null,
  steps,
  onSwitch,
  switchOpen = false,
  view,
}: {
  /** undefined: 불러오는 중, null: 없는 세션 */
  session: CcSession | null | undefined;
  now: number;
  layout: CcLayout;
  /** ← 뒤로를 보일까(좁은 화면) */
  back: boolean;
  showHost: boolean;
  /** 지시를 보낼 수 있는 세션(중단·종료 버튼) */
  sendable: boolean;
  /** 「정보」 낱말 토글 — 넘기지 않으면 낱말도 없다 */
  infoOpen?: boolean;
  onBack: () => void;
  /** 넓은 화면 문서 탭: 왼쪽 세션 목록 접기·펴기 */
  listToggle?: { open: boolean; onToggle: () => void } | undefined;
  onInfo?: (() => void) | undefined;
  onInterrupt: () => void;
  onMore: () => void;
  /** 모델 묶음 낱말을 누름 — 그 시트(모델·effort·권한 모드)를 바로 연다. 없으면 낱말은 글자만 */
  onSettings?: ((k: "model" | "effort" | "mode") => void) | undefined;
  /** 세션 업데이트: 세션 판이 설치된 판(installed)보다 낮을 때 「업데이트」. 없으면 낱말도 없음 */
  update?: { installed: string | null; outdated: boolean; onOpen: () => void } | undefined;
  /** 화면 상태 줄의 권한 모드(못 읽었으면 null) */
  mode?: PermissionMode | null;
  /** 옆 세션 ‹ › */
  steps?: SessionSteps | undefined;
  /** 세션 바꾸기 열기(이름을 누름). 없으면 이름은 글자만 */
  onSwitch?: (() => void) | undefined;
  /** 세션 바꾸기가 열려 있나 */
  switchOpen?: boolean;
  /** 「대화 | 터미널」(지킴이 칸 세션만 — O-120). 폰은 다른 쪽 이름 낱말 하나 */
  view?: { now: SessionPaneView; onPick: (v: SessionPaneView) => void } | undefined;
}) {
  const t = useT();
  const narrow = layout === "narrow";
  const d = session ? displayState(session, now) : null;
  const ctx = session?.ctx && session.state !== "ended" ? session.ctx : null;
  const bots = session ? runningSubagents(session) : 0;
  // 「‖ 중단」은 도는 중일 때만(승인 기다림에 인주 ‖ 가 뜨면 경고처럼 보인다 — 승인 대기 중 멈추기는 ⋯ 안 「중단」)
  const stoppable = d === "working";
  const proj = session ? workspaceName(session) : "";
  const ended = session?.state === "ended";
  // 워크스페이스는 이름 앞(「otto-ui / 기록 화면 시안」)에 있으니 빼고, 두 칸(900~1099px)·폰은 effort 값만
  const sum = session ? headSummary(session, mode, { showHost, narrow: layout !== "wide", noWorkspace: true }) : [];
  const git = sum.filter((p) => p.group === "git");
  const cfg = sum.filter((p) => p.group === "model");
  // 머리 줄이기(O-32): 넓은 화면은 「프로젝트 / 이름 ⌄ · 상태 · 메타 … ‹ › ⋯」 한 줄, 폰은 「← 이름 ⌄ … ⋯」 + 아래 caption 한 줄(프로젝트 · 상태 · 메타)
  // 질문·승인 카드를 기다리면 상태 낱말 자리에 낱말 표(asking.tsx — O-68)
  const asks = useAsking();
  const asking = session ? asks.of(session) : null;
  const vendor = session?.agent ? serviceMark(session.agent) : null;
  const vendorTag = vendor && (
    <span className="ccs-head__vendor svc-tag" aria-label={t("session.acpVendorAria", { mark: vendor })}>
      {vendor}
    </span>
  );
  const hasMeta = !!session && !!d && (narrow || !!vendor || git.length > 0 || cfg.length > 0 || (!!update && !ended) || !!ctx);
  return (
    <header className={`ccs-head${narrow ? " ccs-head--two" : " ccs-head--one"}`}>
      <div className="ccs-head__line">
        {back && (
          <button type="button" className="ccs-head__back" onClick={onBack} aria-label={t("session.sessionHeaderList")} title={t("session.sessionHeaderList")}>
            <Icon name="back" size={20} />
          </button>
        )}
        {/* 폰 세션 화면에는 자리 줄이 없다 — 여기서 자리 메뉴 시트를 연다(O-73) */}
        {narrow && (
          <button type="button" className="ccs-head__back ccs-head__menu" onClick={() => openPlaces()} aria-label={t("shell.placesMenuOpen")} title={t("shell.placesMenu")} aria-haspopup="dialog">
            <PlaceIcon name="menu" size={20} />
          </button>
        )}
        {listToggle && (
          <button type="button" className="ccs-head__word ccs-head__list" aria-expanded={listToggle.open} onClick={listToggle.onToggle} aria-label={listToggle.open ? t("session.sessionHeaderSidebarCollapse") : t("session.sessionHeaderSidebarExpand")}>
            {listToggle.open ? t("session.sessionHeaderListCollapse") : t("session.sessionHeaderListShow")}
          </button>
        )}
        <div className="ccs-head__title">
          {/* 「프로젝트 / 세션 이름」: 넓은 화면은 한 줄에 나란히, 폰은 프로젝트를 아래 caption 줄 맨 앞으로 내려 이름이 첫 줄을 다 쓴다 */}
          {/* 세션 바꾸기(2026-12-10): 프로젝트·세션 이름을 누르면 모든 프로젝트의 세션 목록(폰 시트 · 넓은 화면 팝오버, ⌘K) */}
          <div className="ccs-head__names" data-switch-anchor="">
            {proj &&
              !narrow &&
              (onSwitch ? (
                <p className="ccs-head__proj">
                  <button type="button" className="ccs-head__switch" tabIndex={-1} aria-hidden="true" onClick={onSwitch}>
                    {proj}
                  </button>
                </p>
              ) : (
                <p className="ccs-head__proj">{proj}</p>
              ))}
            <h1 className="ccs-head__name" title={session ? sessionDisplayName(session) : undefined}>
              {onSwitch && session ? (
                <button type="button" className="ccs-head__switch" onClick={onSwitch} aria-haspopup="dialog" aria-expanded={!!switchOpen} aria-label={t("session.sessionHeaderSwitchAria", { name: sessionOwnTitle(session) })} title={narrow ? t("session.sessionHeaderSwitch") : t("session.sessionHeaderSwitchKey")}>
                  {sessionOwnTitle(session)}
                  <span className="ccs-head__caret" aria-hidden="true">
                    ⌄
                  </span>
                </button>
              ) : session ? (
                sessionOwnTitle(session)
              ) : session === null ? (
                t("session.sessionHeaderNotFound")
              ) : (
                t("session.sessionHeaderSession")
              )}
            </h1>
          </div>
          {d && !narrow && (asking ? <AskMark kind={asking} className="ccs-head__ask" /> : <StateWordCc state={d} />)}
          {/* 좁은 화면은 목차 단(연결 점)이 없다 — 여기서 실시간 연결을 보인다 */}
          {back && <ConnWord />}
        </div>
        {session && (
          <div className="ccs-head__tools">
            {view && !narrow && <ViewSwitch value={view.now} onChange={view.onPick} />}
            {view && narrow && (
              <button type="button" className="ccs-head__word" onClick={() => view.onPick(view.now === "term" ? "chat" : "term")}>
                {view.now === "term" ? t("terminal.chat") : t("terminal.terminal")}
              </button>
            )}
            {/* 옆 세션 ‹ › 는 넓은 화면만 — 폰은 대화 칸 좌우 밀기 */}
            {!narrow && steps && (steps.prev || steps.next) && (
              <span className="ccs-head__steps" role="group" aria-label={t("session.sessionHeaderSteps")}>
                {steps.prev ? (
                  <a className="ccs-head__step" href={steps.prev.href} aria-label={t("session.sessionHeaderPrev", { name: steps.prev.name })} title={steps.prev.name}>
                    ‹
                  </a>
                ) : (
                  <span className="ccs-head__step ccs-head__step--off" aria-hidden="true">
                    ‹
                  </span>
                )}
                {steps.next ? (
                  <a className="ccs-head__step" href={steps.next.href} aria-label={t("session.sessionHeaderNext", { name: steps.next.name })} title={steps.next.name}>
                    ›
                  </a>
                ) : (
                  <span className="ccs-head__step ccs-head__step--off" aria-hidden="true">
                    ›
                  </span>
                )}
              </span>
            )}
            {layout !== "wide" && onInfo && (
              <button type="button" className="ccs-head__word ccs-head__info" title={bots ? t("session.sessionHeaderInfoBots", { count: bots }) : t("session.sessionHeaderInfoTitle")} aria-pressed={!!infoOpen} onClick={onInfo}>
                {t("session.sessionHeaderInfo")}
                {bots > 0 && <span className="ccs-head__dot" aria-hidden="true" />}
              </button>
            )}
            {/* 일하는 중일 때만 「중단」이 머리에(급할 때 한 번에). 종료·이름 바꾸기는 ⋯ 안 */}
            {sendable && stoppable && (
              <button type="button" className="ccs-head__word ccs-head__stop" title={t("session.sessionHeaderStopTitle")} aria-label={t("session.sessionHeaderStop")} onClick={onInterrupt}>
                {narrow ? <Icon name="pause" size={18} /> : t("session.sessionHeaderStop")}
              </button>
            )}
            <button type="button" className="ccs-head__more" title={t("session.sessionHeaderMore")} aria-label={t("session.sessionHeaderMore")} aria-haspopup="dialog" onClick={onMore}>
              <Icon name="more" size={20} />
            </button>
          </div>
        )}
      </div>
      {hasMeta && session && (
        <p className="ccs-head__meta">
          {narrow && proj && <span className="ccs-head__projm">{proj}</span>}
          {narrow && d && (asking ? <AskMark kind={asking} className="ccs-head__ask" /> : <StateWordCc state={d} />)}
          {/* 서비스 표지(O-58): Claude 가 아닌 세션만 머리에 「Google · Antigravity」. 폰은 누를 모델·모드가 먼저 보이게 뒤에 */}
          {vendor && !narrow && vendorTag}
          {git.length > 0 && (
            <span className="ccs-head__git" title={[session.host, session.cwd, session.branch].filter(Boolean).join(", ")}>
              {git.map((p, i) => (
                <span key={i} className={partClass(p)}>
                  {p.text}
                </span>
              ))}
            </span>
          )}
          {cfg.length > 0 && (
            <span className="ccs-head__cfg" role="group" aria-label={t("session.sessionHeaderModelSettings")}>
              {cfg.map((p) =>
                onSettings && p.key ? (
                  <button
                    key={p.key}
                    type="button"
                    className={`ccs-head__set ${partClass(p)}`}
                    onClick={() => onSettings(p.key!)}
                    aria-haspopup="dialog"
                    aria-label={t("session.sessionHeaderChangeAria", { what: KEY_LABEL[p.key], now: p.text })}
                    title={t("session.sessionHeaderChange", { what: KEY_LABEL[p.key] })}
                  >
                    {p.text}
                  </button>
                ) : (
                  <span key={p.key} className={`ccs-head__set ${partClass(p)}`}>
                    {p.text}
                  </span>
                ),
              )}
            </span>
          )}
          {vendor && narrow && vendorTag}
          {update && !ended && <UpdateChip s={session} installed={update.installed} outdated={update.outdated} onOpen={update.onOpen} />}
          {ctx && <span className={`ctx ctx--${level(ctx.percent)}`}>{ctxText(ctx)}</span>}
        </p>
      )}
    </header>
  );
}
