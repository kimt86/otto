// 세션 화면 머리(2026-11-12 리디자인 A ② R10 — 시안 「세션 화면」, 12-03 리디자인 8): (폰이면 ‹ 뒤로) 대표 이미지(project-icon.tsx — 없으면 안 그림) + 워크스페이스 알약 + 이름 · 상태 배지
//   / git 묶음(⎇ 호스트, 브랜치 — 보이기만, title 에 폴더) · 모델 묶음(모델 | effort | 권한 모드 — 조각마다 그 시트를 바로 연다) · 재시작·업데이트 · 컨텍스트 %.
//   12-03 「git, 모델 관련 정보는 분리해」: 예전엔 한 덩어리 단추(→ 세션 설정 시트 → 각 시트)였다. 세션 설정 시트는 없앴다(업데이트는 머리 「재시작·업데이트」 칩).
//     auto 가 아니면 모드 조각이 노랑(「수동(auto 꺼짐)」).
// 오른쪽: 세션 정보 토글(ⓘ, 1100px 아래) · 「중단」(일하는 중·승인 대기일 때만 — 급할 때 한 번에) · ⋯ 더보기(이름 바꾸기·중단·opencode·터미널·종료·지우기).
// 폰: 상태는 메타 줄 앞 점으로(배지 대신), 모델 묶음은 테두리 없는 44px 단추들, 중단은 아이콘만(44px).
// opencode 모드에선 「중단」을 숨긴다(멈추기는 opencode 띠에).
import type { CcSession } from "../api.ts";
import { ConnWord } from "../shell/status-dot.tsx";
import { sessionDisplayName } from "@otto/shared/workspace";
import { ctxText, SessionLabel } from "../sessions.tsx";
import { Button, Icon, SDot, StateBadge, stateLabel } from "../ui/index.ts";
import { level } from "../usage.ts";
import type { CcLayout } from "./layout.ts";
import { displayState, runningSubagents } from "./list-model.ts";
import { modeChipText } from "./mode-sheet.tsx";
import { UpdateChip } from "./update.tsx";
import { ProjectIcon } from "./project-icon.tsx";
import { EFFORT_LABEL } from "@otto/shared/cc-effort";
import type { PermissionMode } from "@otto/shared/cc-mode";
import { workspaceName } from "@otto/shared/workspace";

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
  s: Pick<CcSession, "host" | "hostConnected" | "workspace" | "cwd" | "branch" | "model" | "effort" | "state">,
  mode: PermissionMode | null,
  o: { showHost: boolean; narrow: boolean; noWorkspace?: boolean },
): SumPart[] {
  const out: SumPart[] = [];
  if ((o.showHost && !o.narrow) || !s.hostConnected) out.push({ group: "git", text: s.hostConnected ? s.host : `${s.host} (연결 끊김)`, ...(s.hostConnected ? {} : { warn: true }) });
  const ws = workspaceName(s);
  // 머리는 이름 앞 알약에 워크스페이스가 이미 있다
  if (ws && !o.noWorkspace) out.push({ group: "git", text: ws });
  if (s.branch) out.push({ group: "git", text: s.branch });
  if (s.state === "ended") return out;
  if (s.model) out.push({ group: "model", key: "model", text: s.model, strong: true });
  if (s.effort) out.push({ group: "model", key: "effort", text: o.narrow ? EFFORT_LABEL[s.effort] : `effort ${EFFORT_LABEL[s.effort]}`, strong: true });
  if (mode) out.push({ group: "model", key: "mode", text: modeChipText(mode), strong: true, ...(mode === "auto" ? {} : { warn: true }) });
  return out;
}

export const summaryText = (parts: SumPart[]) => parts.map((p) => p.text).join(", ");

const KEY_LABEL = { model: "모델", effort: "effort", mode: "권한 모드" } as const;
const partClass = (p: SumPart) => `ccs-head__part${p.strong ? " ccs-head__part--b" : ""}${p.warn ? " ccs-head__part--warn" : ""}`;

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
  hideStop = false,
  onSettings,
  update,
  mode = null,
}: {
  /** undefined: 불러오는 중, null: 없는 세션 */
  session: CcSession | null | undefined;
  now: number;
  layout: CcLayout;
  /** ‹ 뒤로를 보일까(좁은 화면) */
  back: boolean;
  showHost: boolean;
  /** 지시를 보낼 수 있는 세션(중단·종료 버튼) */
  sendable: boolean;
  /** 옛 ⓘ 「세션 정보」 토글 — 11-26 부터 정보는 탭이라 넘기지 않으면 단추도 없다 */
  infoOpen?: boolean;
  onBack: () => void;
  /** 넓은 화면 문서 탭: 왼쪽 세션 목록 접기·펴기 */
  listToggle?: { open: boolean; onToggle: () => void } | undefined;
  onInfo?: (() => void) | undefined;
  onInterrupt: () => void;
  onMore: () => void;
  /** 「중단」 숨기기(opencode 모드 — Claude Code 에 Esc 를 보내지 않게) */
  hideStop?: boolean;
  /** 모델 묶음 조각을 누름 — 그 시트(모델·effort·권한 모드)를 바로 연다. 없으면 조각은 글자만 */
  onSettings?: ((k: "model" | "effort" | "mode") => void) | undefined;
  /** 세션 업데이트(11-12): 세션 판이 설치된 판(installed)보다 낮을 때 「업데이트」 칩. 없으면 칩도 없음 */
  update?: { installed: string | null; outdated: boolean; onOpen: () => void } | undefined;
  /** 화면 상태 줄의 권한 모드(못 읽었으면 null) */
  mode?: PermissionMode | null;
}) {
  const narrow = layout === "narrow";
  const d = session ? displayState(session, now) : null;
  const ctx = session?.ctx && session.state !== "ended" ? session.ctx : null;
  const bots = session ? runningSubagents(session) : 0;
  const stoppable = session?.state === "working" || session?.state === "needs_attention";
  const ended = session?.state === "ended";
  // 한 줄 머리(2026-12-01): 워크스페이스는 이름 알약에 있으니 빼고, 두 칸(900~1099px)·폰은 effort 값만
  const sum = session ? headSummary(session, mode, { showHost, narrow: layout !== "wide", noWorkspace: true }) : [];
  const git = sum.filter((p) => p.group === "git");
  const cfg = sum.filter((p) => p.group === "model");
  return (
    <header className={`ccs-head${narrow ? "" : " ccs-head--one"}`}>
      {back && <Button variant="ghost" icon="back" title="세션 목록" onClick={onBack} className="ccs-head__back" />}
      {listToggle && (
        <Button
          variant="ghost"
          icon="sessions"
          title={listToggle.open ? "사이드바 접기(문서 읽는 칸 넓히기)" : "사이드바 펴기"}
          aria-expanded={listToggle.open}
          onClick={listToggle.onToggle}
          className="ccs-head__list"
        />
      )}
      <div className="ccs-head__text">
        <div className="ccs-head__title">
          {session && <ProjectIcon s={session} className="pico--head" />}
          <h1 className="ccs-head__name" title={session ? sessionDisplayName(session) : undefined}>
            {session ? <SessionLabel s={session} /> : session === null ? "세션을 찾을 수 없습니다" : "세션"}
          </h1>
          {d && !narrow && <StateBadge state={d} />}
          {/* 좁은 화면은 앱 머리줄(연결 점)이 없다 — 여기서 실시간 연결을 보인다(S3 고침 5) */}
          {back && <ConnWord />}
        </div>
        {session && d && (
          <p className="ccs-head__meta">
            {narrow && <SDot state={d} pulse={d === "working"} label={stateLabel(d)} />}
            {git.length > 0 && (
              <span className="ccs-head__git" title={[session.host, session.cwd, session.branch].filter(Boolean).join(", ")}>
                <Icon name="branch" size={12} />
                {git.map((p, i) => (
                  <span key={i} className={partClass(p)}>
                    {p.text}
                  </span>
                ))}
              </span>
            )}
            {cfg.length > 0 && (
              <span className="ccs-head__cfg" role="group" aria-label="모델 설정">
                {cfg.map((p) =>
                  onSettings && p.key ? (
                    <button
                      key={p.key}
                      type="button"
                      className={`ccs-head__set ${partClass(p)}`}
                      onClick={() => onSettings(p.key!)}
                      aria-haspopup="dialog"
                      aria-label={`${KEY_LABEL[p.key]} 바꾸기 — 지금 ${p.text}`}
                      title={`${KEY_LABEL[p.key]} 바꾸기`}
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
            {update && !ended && <UpdateChip s={session} installed={update.installed} outdated={update.outdated} onOpen={update.onOpen} />}
            {ctx && <span className={`ctx ctx--${level(ctx.percent)}`}>{ctxText(ctx)}</span>}
          </p>
        )}
      </div>
      {session && (
        <div className="ccs-head__tools">
          {layout !== "wide" && onInfo && (
            <span className="ccs-head__info">
              <Button variant="ghost" icon="info" title={bots ? `세션 정보, 서브 에이전트 ${bots}개 실행 중` : "세션 정보"} aria-pressed={infoOpen} onClick={onInfo} />
              {bots > 0 && <span className="ccs-head__dot" aria-hidden="true" />}
            </span>
          )}
          {/* 일하는 중일 때만 「중단」이 머리에(급할 때 한 번에). 종료·opencode·이름 바꾸기는 ⋯ 안 */}
          {sendable && !hideStop && stoppable && (
            <Button variant="secondary" icon="stop" title="중단 — Esc를 보냅니다" aria-label="중단" onClick={onInterrupt}>
              {narrow ? undefined : "중단"}
            </Button>
          )}
          <Button variant="ghost" icon="more" title="더보기" aria-label="더보기" aria-haspopup="dialog" onClick={onMore} />
        </div>
      )}
    </header>
  );
}
