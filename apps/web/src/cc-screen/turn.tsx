// 대화 한 차례 — docs/design.md §5.4 「세션 화면」(J1-2 새 얼굴). 말풍선·얼굴·알약 칩·아이콘 상자 없음.
//   내 말: 오른쪽 --paper-sunk 칩(sans 15, 모서리 14) + 아래 caption 시각. 사진은 칩 위 작은 네모, 첨부 파일은 mono caption 「a.pdf · b.png」.
//   Claude 의 답은 「한 일 → 결론」(O-94, 규칙은 report.ts):
//     한 일: 패인 홈 하나. 단계마다 한 줄 = 구슬(도구 한 번에 한 알) + 그때 한 말의 첫 줄 + 상태 낱말. 누르면 그 자리에서 말 전체와 도구 줄이 펼쳐진다.
//     결론: 차례가 끝난 뒤 남은 글. 첫 문단이 이 화면에서 가장 크다. 그 아래 바꾼 파일 · 끝난 시각 · 걸린 시간 · 다시 · 복사.
//     결론이 없으면 까닭 한 줄(도는 중 · 승인 기다림 · 이어짐 · 멈춤 · 결론 없음).
//   도구: 구슬 · 이름 · 경로나 명령(mono) · 끝 한마디. 누르면 바꾼 줄이나 입력, 그리고 결과.
//   질문: label 「질문」 + lead 물음 + 선택지 caption. 답을 기다리는 지면이 아래에 있으면 기록에는 한 줄만.
// 글·파일 도구 줄 속 세션 폴더 안 경로는 이 세션 문서 보기 링크(path-links.tsx).
import { createContext, memo, useContext, useEffect, useMemo, useState, type ComponentPropsWithoutRef, type MouseEvent as ReactMouseEvent, type ReactNode, type SyntheticEvent } from "react";
import Markdown, { type Components } from "react-markdown";
import { MD_PLUGINS } from "../markdown-links.ts";
import { CodeBlock, copyText } from "../code-block.tsx";
import { LinkText } from "../link-text.tsx";
import { MediaGroup, MediaTag } from "./media.tsx";
import { MEDIA_TAG, mediaAt, mediaSkips, mediaUrl, remarkMedia, sentFiles } from "./media-model.ts";
import { localPathOf, PathLink, pathLinkClick, remarkSessionPaths, scratchTarget, SessionPathContext, type PathCtx } from "./path-links.tsx";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { bubbleTime } from "../chat-parts.tsx";
import { t, useT } from "../i18n.ts";
import { durationText } from "./activity.ts";
import { artifactUrl, baseName, inputText, noAskCard, splitAttachments, toolName, toolSummary, type ToolStep, type Turn } from "./turns.ts";
import { beadsOf, chipNames, digestOf, editOf, errorLines, foldActs, foldSteps, lineOfStep, picturesIn, reportOf, searchText, type Act, type AskPart as AskPartOf, type ChangedFile, type Fate, type Look, type Report, type SayPart, type ToolAct, type WorkStep } from "./report.ts";

export { bubbleTime };

/** 내 말: 오른쪽 칩 + 아래 시각(모르면 없음) */
export function RequestBubble({ request, at = "", onPhoto }: { request: NonNullable<Turn["request"]>; at?: string; onPhoto: (src: string) => void }) {
  // 다른 세션 메시지·서브 에이전트 보고는 겉포장을 벗기고 보낸 쪽 한마디를 위에(2026-11-01)
  const tr = useT();
  const view = promptView(request.text);
  const src = promptSourceLabel(view);
  const { text, files } = splitAttachments(view.text);
  const time = bubbleTime(at);
  return (
    <div className="ccs-me">
      {request.images.length > 0 && (
        <div className="ccs-me__photos">
          {request.images.map((im, i) =>
            im.data ? (
              <button key={i} type="button" className="ccs-me__photo" onClick={() => onPhoto(`data:${im.mime};base64,${im.data}`)} aria-label={tr("session.turnPhotoZoom")}>
                <img src={`data:${im.mime};base64,${im.data}`} alt="" />
              </button>
            ) : (
              <span key={i} className="ccs-me__photo ccs-me__photo--missing">
                {tr("session.turnPhoto")}
              </span>
            ),
          )}
        </div>
      )}
      {(src || text || files.length > 0) && (
        <div className="ccs-me__chip">
          {src && <p className="ccs-me__src t-label">{src}</p>}
          {text && <div className="ccs-me__text">{text}</div>}
          {files.length > 0 && (
            <p className="ccs-me__files" aria-label={tr("session.turnFiles", { count: files.length })}>
              {files.map((f, i) => (
                <span key={f} className="ccs-me__file" title={f}>
                  {i > 0 && <span aria-hidden="true"> · </span>}
                  {baseName(f)}
                </span>
              ))}
            </p>
          )}
        </div>
      )}
      {time && (
        <time className="ccs-me__time" dateTime={at}>
          {time}
        </time>
      )}
    </div>
  );
}

/** 걸린 시간: 5분부터는 분까지만 */
export function tookText(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m >= 5 && m < 60 ? t("session.reportMin", { m }) : durationText(ms);
}

/**
 * Claude 의 답 — 한 일(홈) → 결론. 결론은 길어도 다 보인다(접지 않음).
 * askCard: 이 세션에 기다리는 질문 지면이 있는지 — 없으면(30분이 지나 만료·연결 끊김) 답 없는 질문에 터미널을 가리킨다.
 * card: 허락·질문 지면이 하나라도 있는지. now: 도는 차례의 경과 시간을 셀 시각(도는 차례에만 준다 — 나머지는 다시 그리지 않게)
 */
export const ReplyBlock = memo(function ReplyBlock({
  turn,
  askCard = false,
  card = askCard,
  live = false,
  waitKind,
  waitTool,
  last = false,
  whole = false,
  now = 0,
  onRedo,
}: {
  turn: Turn;
  askCard?: boolean;
  card?: boolean;
  live?: boolean;
  waitKind?: "approval" | "question" | undefined;
  waitTool?: string | undefined;
  last?: boolean;
  /** 가운데 단계를 접지 않는다(이전 기록을 이어 읽는 차례) */
  whole?: boolean;
  now?: number;
  /** 이 지시를 입력칸에 다시 넣기. 보낼 수 없는 세션이면 없음 */
  onRedo?: ((text: string) => void) | undefined;
}) {
  const tr = useT();
  const r = reportOf(turn, { live, last, wait: waitKind ? { kind: waitKind, tool: waitTool } : null });
  const ctx = useContext(SessionPathContext);
  const sent = useMemo(() => (ctx ? sentFiles(turn.reply, ctx) : []), [turn, ctx]);
  const skips = useMemo(() => (ctx ? mediaSkips(turn, r.conclusion, sent, ctx) : null), [turn, r, sent, ctx]);
  if (r.state === "empty") return null;
  const began = turn.request ? Date.parse(turn.at) : NaN;
  const active = r.state === "running" || r.state === "approval" || r.state === "question";
  const time = active ? (now > began ? tr("session.reportSoFar", { time: tookText(now - began) }) : null) : r.ms !== null && r.conclusion.length === 0 ? tookText(r.ms) : null;
  return (
    <SkipContext.Provider value={skips}>
      <div className="ccs-cc" data-state={r.state}>
        {r.steps.length > 0 && <Groove report={r} last={last} whole={whole} askCard={askCard} time={time} now={now} />}
        {/* 보낸 파일은 결론 앞: 도는 동안 먼저 보이고, 결론이 와도 자리를 옮기지 않는다 */}
        {sent.map((g) => (
          <MediaGroup key={g.id} items={g.items} caption={g.caption} />
        ))}
        {r.conclusion.length > 0 && (
          <div className={`ccs-answer${active ? " ccs-answer--live" : ""}`}>
            {r.conclusion.map((p) => (
              <ReplyText key={p.id} text={p.text} id={p.id} />
            ))}
          </div>
        )}
        {r.after.map((p) => (
          <p key={p.id} className="ccs-cc__notice t-caption">
            {p.text}
          </p>
        ))}
        <TailNote state={r.state} written={r.conclusion.length > 0} card={card} />
        {!active && r.files.length > 0 && <FileChips files={r.files} />}
        {!active && (r.conclusion.length > 0 || r.tools > 0) && <Foot turn={turn} report={r} onRedo={onRedo} />}
      </div>
    </SkipContext.Provider>
  );
});

/** 결론 자리의 까닭 한 줄: 도는 중 · 기다림 · 이어짐 · 멈춤 · 결론 없음. 결론으로 끝난 차례에는 없다 */
function TailNote({ state, written, card }: { state: Report["state"]; written: boolean; card: boolean }) {
  const tr = useT();
  const say = (look: Look | null, lead: string, rest: string | null) => (
    <p className="ccs-tail" data-look={look ?? "plain"}>
      {look && <Bead look={look} />}
      <span>
        <b>{lead}</b>
        {rest && ` · ${rest}`}
      </span>
    </p>
  );
  switch (state) {
    case "running":
      return say("running", tr("session.reportRunLead"), written ? tr("session.reportWriteRest") : tr("session.reportRunRest"));
    case "approval":
      return say("wait", tr("session.reportApprovalLead"), card ? tr("session.reportApprovalRest") : tr("session.reportApprovalNoCard"));
    case "question":
      return say("wait", tr("session.reportQuestionLead"), card ? tr("session.reportQuestionRest") : tr("session.reportQuestionNoCard"));
    case "open":
      return say(null, tr("session.reportOpenLead"), tr("session.reportOpenRest"));
    case "carried":
      return say(null, tr("session.reportCarriedLead"), tr("session.reportCarriedRest"));
    case "stopped":
      return written ? null : say(null, tr("session.reportStoppedLead"), tr("session.reportStoppedRest"));
    default:
      return null;
  }
}

/** 바꾼 파일 조각. 세션 폴더 안이면 솟은 링크(파일 창 — O-90), 밖이면 납작한 글. 여덟을 넘으면 접는다 */
function FileChips({ files }: { files: ChangedFile[] }) {
  const tr = useT();
  const [all, setAll] = useState(false);
  const names = useMemo(() => chipNames(files), [files]);
  const shown = all || files.length <= 8 ? files : files.slice(0, 6);
  return (
    <div className="ccs-files">
      <span className="ccs-files__label">{tr("session.reportFiles")}</span>
      {shown.map((f, i) => (
        <PathLink key={f.path} path={f.path} className="ccs-file">
          {names[i]}
          <Counts add={f.add} del={f.del} />
        </PathLink>
      ))}
      {shown.length < files.length && (
        <button type="button" className="ccs-word" onClick={() => setAll(true)}>
          {tr("session.reportFilesMore", { count: files.length - shown.length })}
        </button>
      )}
    </div>
  );
}

/** +더한 줄 −뺀 줄. 하나라도 모르면 그리지 않는다 */
function Counts({ add, del }: { add: number | null; del: number | null }) {
  const tr = useT();
  if (add === null || del === null || add + del === 0) return null;
  return (
    <span className="ccs-counts" role="img" aria-label={tr("session.reportDiffAria", { add, del })}>
      {add > 0 && <span className="ccs-counts__add">+{add.toLocaleString()}</span>}
      {del > 0 && <span className="ccs-counts__del">−{del.toLocaleString()}</span>}
    </span>
  );
}

/** 끝 줄: 끝남 · 시각 · 걸린 시간 · (안 고쳐진 실패) — 다시 · 복사 */
function Foot({ turn, report: r, onRedo }: { turn: Turn; report: Report; onRedo?: ((text: string) => void) | undefined }) {
  const tr = useT();
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const done = r.conclusion.length > 0;
  const words = done ? [r.state === "stopped" ? tr("session.reportStopped") : tr("session.reportDone"), bubbleTime(r.endAt), r.ms !== null ? tr("session.reportTook", { time: tookText(r.ms) }) : ""] : [bubbleTime(r.endAt)];
  // 다시: 내가 직접 쓴 지시만(다른 세션이 보낸 글·서브 에이전트 보고는 내 말이 아니다)
  const view = turn.request ? promptView(turn.request.text) : null;
  const mine = view && !promptSourceLabel(view) ? splitAttachments(view.text).text.trim() : "";
  return (
    <div className="ccs-foot">
      <span className="ccs-foot__words">
        {words.filter(Boolean).join(" · ")}
        {r.fails.open > 0 && <b className="ccs-foot__bad">{tr("session.reportLeft", { count: r.fails.open })}</b>}
      </span>
      {onRedo && mine && (
        <button type="button" className="ccs-act" title={tr("session.reportRedoTitle")} onClick={() => onRedo(mine)}>
          {tr("session.reportRedo")}
        </button>
      )}
      {done && (
        <button type="button" className="ccs-act" title={tr("session.reportCopyTitle")} onClick={() => void copyText(r.conclusion.map((p) => p.text).join("\n\n")).then(setCopied)}>
          <span aria-live="polite">{copied === null ? tr("session.reportCopy") : copied ? tr("session.reportCopied") : tr("session.reportCopyFailed")}</span>
        </button>
      )}
    </div>
  );
}

/** 구슬 한 알. 꼴로도 가른다: 둥근 것(됨) · 짙은 것(고침) · 마름모(실패) · 빈 고리(기다림·거절·결과 없음) · 숨쉬는 인주(도는 중) */
function Bead({ look, fate = null }: { look: Look; fate?: Fate | null }) {
  return <i className="ccs-bead" data-look={look} data-fate={fate ?? undefined} aria-hidden="true" />;
}

function Beads({ acts }: { acts: Act[] }) {
  const tr = useT();
  if (!acts.length) return <span className="ccs-beads" />;
  const { shown, more } = beadsOf(acts);
  const n = (look: Look) => acts.filter((a) => a.look === look).length;
  const label = [
    tr("session.reportBeadsAria", { count: acts.length }),
    n("failed") ? tr("session.reportBeadsFailed", { count: n("failed") }) : "",
    n("running") ? tr("session.reportBeadsRunning", { count: n("running") }) : "",
    n("wait") ? tr("session.reportBeadsWaiting", { count: n("wait") }) : "",
  ].join("");
  return (
    <span className="ccs-beads" role="img" aria-label={label}>
      {shown.map((a) => (
        <Bead key={a.id} look={a.look} fate={a.fate} />
      ))}
      {more > 0 && <span className="ccs-beads__more">{tr("session.reportBeadsMore", { count: more })}</span>}
    </span>
  );
}

/** 실패 낱말: 하나라도 안 고쳐졌으면 인주, 넘어갔거나 고쳐졌으면 먹 */
function FailWord({ fails }: { fails: Report["fails"] }) {
  const tr = useT();
  const count = fails.fixed + fails.moved + fails.open;
  if (!count) return null;
  if (fails.open)
    return (
      <span className="ccs-flag ccs-flag--seal" title={tr("session.reportUnfixedWhy")}>
        {fails.open === count ? tr("session.reportUnfixed", { count }) : tr("session.reportUnfixedOf", { count, open: fails.open })}
      </span>
    );
  return fails.moved ? (
    <span className="ccs-flag" title={tr("session.reportMovedWhy")}>
      {tr("session.reportMoved", { count })}
    </span>
  ) : (
    <span className="ccs-flag" title={tr("session.reportFixedWhy")}>
      {tr("session.reportFixed", { count })}
    </span>
  );
}

const failsIn = (acts: Act[]): Report["fails"] => {
  const f = { fixed: 0, moved: 0, open: 0 };
  for (const a of acts) if (a.fate && a.fate !== "denied") f[a.fate]++;
  return f;
};

/** 한 일: 패인 홈 하나. 단계가 아홉을 넘으면 가운데를 접는다(기다림·도는 중·안 고쳐진 실패는 접지 않음) */
function Groove({ report: r, last, whole: held, askCard, time, now }: { report: Report; last: boolean; whole: boolean; askCard: boolean; time: string | null; now: number }) {
  const tr = useT();
  // 손으로 여닫은 것만 적는다. 없으면 저절로(autoOpen)
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [opened, setWhole] = useState(false);
  const whole = held || opened;
  const lastId = r.steps.at(-1)?.id;
  const autoOpen = (s: WorkStep) => last && s.id === lastId && r.state !== "done" && r.state !== "stopped" ? true : last && s.id === lastId && s.acts.some((a) => a.fate === "open");
  const isOpen = (s: WorkStep) => picked[s.id] ?? autoOpen(s);
  const openable = r.steps.filter((s) => !plainNotice(s));
  const allOpen = openable.every(isOpen);
  const rows = whole ? r.steps.map((item) => ({ gap: false as const, item })) : foldSteps(r.steps);
  const toggleAll = () => {
    setPicked(Object.fromEntries(openable.map((s) => [s.id, !allOpen])));
    if (!allOpen) setWhole(true);
  };
  return (
    <section className="ccs-work" aria-label={tr("session.reportWorkAria")}>
      <div className="ccs-work__head">
        <b>{tr("session.reportWork")}</b>
        <span className="ccs-work__sum">{[r.tools ? tr("session.reportTools", { count: r.tools }) : "", time ?? ""].filter(Boolean).join(" · ")}</span>
        <FailWord fails={r.fails} />
        {openable.length > 0 && (
          <button type="button" className="ccs-word" aria-expanded={allOpen} onClick={toggleAll}>
            {allOpen ? tr("session.reportCloseAll") : tr("session.reportOpenAll")}
          </button>
        )}
      </div>
      {rows.map((row) =>
        row.gap ? (
          <GapRow key={`gap-${row.items[0]!.id}`} onShow={() => setWhole(true)}>
            {gapText(row.items)}
          </GapRow>
        ) : plainNotice(row.item) ? (
          <p key={row.item.id} className="ccs-step ccs-step--notice">
            {row.item.say.map((p) => p.text).join(" ")}
          </p>
        ) : (
          <StepLine key={row.item.id} step={row.item} open={isOpen(row.item)} onOpen={(open) => setPicked((was) => ({ ...was, [row.item.id]: open }))} askCard={askCard} now={now} />
        ),
      )}
    </section>
  );
}

const plainNotice = (s: WorkStep) => s.acts.length === 0 && s.say.every((p) => p.kind === "notice");

const gapText = (steps: WorkStep[]) => {
  const acts = steps.flatMap((s) => s.acts);
  const failed = acts.filter((a) => a.look === "failed").length;
  return `${t("session.reportGapSteps", { steps: steps.length, count: acts.length })}${failed ? t("session.reportGapFailed", { count: failed }) : ""}`;
};

function GapRow({ onShow, children }: { onShow: () => void; children: ReactNode }) {
  const tr = useT();
  return (
    <button type="button" className="ccs-gap" onClick={onShow}>
      <span className="ccs-gap__dots" aria-hidden="true" />
      <span>{children}</span>
      <span className="ccs-word">{tr("session.reportGapShow")}</span>
    </button>
  );
}

/** <details> 를 화면 상태로 여닫는다: 누름은 우리가 받고, 브라우저가 스스로 연 것(찾기)도 따라간다 */
const detailsProps = (open: boolean, onOpen: (open: boolean) => void) => ({
  open,
  onToggle: (e: SyntheticEvent<HTMLDetailsElement>) => {
    if (e.target === e.currentTarget && e.currentTarget.open !== open) onOpen(e.currentTarget.open);
  },
});
const summaryClick = (open: boolean, onOpen: (open: boolean) => void) => (e: ReactMouseEvent) => {
  if (e.defaultPrevented) return;
  e.preventDefault();
  onOpen(!open);
};

/** 단계 한 줄 */
function StepLine({ step, open, onOpen, askCard, now }: { step: WorkStep; open: boolean; onOpen: (open: boolean) => void; askCard: boolean; now: number }) {
  const tr = useT();
  const line = useMemo(() => lineOfStep(step), [step]);
  const only = step.acts.length === 1 && step.acts[0]!.kind === "tool" ? (step.acts[0] as ToolAct) : null;
  const fails = failsIn(step.acts);
  const pages = step.acts.flatMap((a) => (a.kind === "tool" ? [artifactUrl(a.step)] : [])).filter((u): u is string => !!u);
  const pictures = picturesIn(step);
  const waiting = step.acts.find((a) => a.look === "wait");
  const running = step.acts.some((a) => a.look === "running");
  const answers = step.acts.flatMap((a) => (a.kind === "ask" && a.part.answers ? Object.values(a.part.answers) : []));
  const asked = step.acts.some((a) => a.kind === "ask");
  // 접혀 있어도 안 고쳐진 실패의 오류 첫 줄은 보인다
  const bad = open ? [] : step.acts.filter((a): a is ToolAct => a.kind === "tool" && a.fate === "open");
  return (
    <>
      <details className="ccs-step" {...detailsProps(open, onOpen)}>
        {/* 펼치면 줄은 물러나고 「접기」만 남는다: 말 전체와 도구 줄은 아래 본문이 한 덩어리로 보인다(O-108) */}
        {open ? (
          <summary className="ccs-step__line ccs-step__line--open" aria-label={tr("session.reportCloseStepAria", { text: line.text })} onClick={summaryClick(open, onOpen)}>
            <span className="ccs-word">{tr("session.reportCloseStep")}</span>
          </summary>
        ) : (
          <summary className="ccs-step__line" onClick={summaryClick(open, onOpen)}>
            <Beads acts={step.acts} />
            <span className="ccs-step__say" data-kind={line.kind}>
              {line.kind === "thought" && <span className="ccs-step__label t-label">{tr("session.acpThought")}</span>}
              {line.kind === "tools" && only ? <ToolWords step={only.step} plain /> : line.kind === "tools" && asked ? tr("session.turnAskDone") : line.text}
            </span>
            <span className="ccs-step__flags">
              {pictures > 0 && <span className="ccs-flag ccs-flag--soft">{tr("session.reportPictures", { count: pictures })}</span>}
              {answers.length > 0 && <span className="ccs-flag ccs-flag--soft ccs-flag--answer">{tr("session.reportAnswer", { text: answers.join(", ") })}</span>}
              {fails.fixed + fails.moved + fails.open > 0 && (
                <span className={`ccs-flag${fails.open ? " ccs-flag--seal" : ""}`}>{tr("session.turnFailedN", { count: fails.fixed + fails.moved + fails.open })}</span>
              )}
              {waiting && <span className="ccs-flag ccs-flag--seal">{waiting.kind === "ask" ? tr("session.reportAnswerWait") : tr("session.reportWaiting")}</span>}
              {running && !waiting && <span className="ccs-flag ccs-flag--seal">{tr("session.turnRunning")}</span>}
              {pages.map((u) => (
                <a key={u} className="ccs-tl__open" href={u} target="_blank" rel="noreferrer" title={u} onClick={(e) => e.stopPropagation()}>
                  {tr("session.turnOpenPage")}
                </a>
              ))}
            </span>
          </summary>
        )}
        {open ? <StepBody step={step} askCard={askCard} now={now} solo={!!only} /> : <pre className="ccs-step__find">{searchText(step)}</pre>}
      </details>
      {bad.slice(0, 3).map((a) => (
        <ErrorLine key={`err-${a.id}`} act={a} />
      ))}
    </>
  );
}

/** 접힌 단계 아래의 오류 한 줄: 무엇이 · 오류 첫 줄 */
function ErrorLine({ act }: { act: ToolAct }) {
  const [first] = errorLines(act.step.result);
  if (!first) return null;
  return (
    <p className="ccs-err ccs-err--one" data-fate={act.fate}>
      <b>{toolName(act.step.name)}</b> <span>{first}</span>
    </p>
  );
}

/** 펼친 단계: 그때 한 말 전체 + 도구마다 한 줄(열넷을 넘으면 가운데를 접는다) */
function StepBody({ step, askCard, now, solo }: { step: WorkStep; askCard: boolean; now: number; solo: boolean }) {
  const tr = useT();
  const [whole, setWhole] = useState(false);
  const rows = whole ? step.acts.map((item) => ({ gap: false as const, item })) : foldActs(step.acts);
  const thoughtOnly = lineOfStep(step).kind === "thought";
  return (
    <div className="ccs-step__body">
      {step.say.map((p) => (
        <Say key={p.id} p={p} open={thoughtOnly} />
      ))}
      {rows.map((row) =>
        row.gap ? (
          <GapRow key={`gap-${row.items[0]!.id}`} onShow={() => setWhole(true)}>
            {tr("session.reportGapTools", { count: row.items.length })}
          </GapRow>
        ) : row.item.kind === "ask" ? (
          <AskPart key={row.item.id} p={row.item.part} askCard={askCard} />
        ) : (
          <ToolRow key={row.item.id} step={row.item.step} look={row.item.look} fate={row.item.fate} now={row.item.look === "running" ? now : 0} startOpen={solo && step.say.length === 0} />
        ),
      )}
    </div>
  );
}

function Say({ p, open }: { p: SayPart; open: boolean }) {
  if (p.kind === "text") return <ReplyText text={p.text} id={p.id} />;
  if (p.kind === "notice") return <p className="ccs-cc__notice t-caption">{p.text}</p>;
  return <ThoughtPart text={p.text} open={open} />;
}

/** 표는 본문 폭 안에서 가로로 굴린다 */
function Table({ node: _n, ...t }: ComponentPropsWithoutRef<"table"> & { node?: unknown }) {
  return (
    <div className="ccs-prose__table">
      <table {...t} />
    </div>
  );
}

/**
 * 답 글 속 그림 주소 → 화면이 받을 주소(2026-12-14 사용자 「세션에서 그림 깨져 보여」). 표 안의 그림과 웹 그림만 여기로 온다 — 나머지는 media.tsx 가 그린다.
 * http(s) 는 그대로, 세션이 읽을 수 있는 자리(media-model.ts)는 파일 탭 원본 길로, 그 밖은 null(글로 알림).
 */
export function replyImageSrc(src: string, ctx: PathCtx | null): string | null {
  const s = src.trim();
  if (/^https?:\/\//i.test(s)) return s;
  const m = ctx && mediaAt(localPathOf(s) ?? "", ctx);
  return ctx && m?.kind === "image" ? mediaUrl(ctx, m) : null;
}

/** 답 글 그림: 받을 수 있으면 그림(누르면 새 탭 원본), 못 받으면 「그림 · 이름 — 세션 폴더 밖 파일이라 여기서 못 열어요」 한 줄 */
function ReplyImage({ node: _n, src, alt }: ComponentPropsWithoutRef<"img"> & { node?: unknown }) {
  const tr = useT();
  const ctx = useContext(SessionPathContext);
  const [broken, setBroken] = useState(false);
  const raw = typeof src === "string" ? src : "";
  const url = replyImageSrc(raw, ctx);
  const name = alt || raw.slice(raw.lastIndexOf("/") + 1) || tr("session.turnImage");
  if (!url || broken)
    return (
      <span className="ccs-prose__noimg t-caption" title={raw}>
        {tr("session.turnImagePrefix", { name })}
        {!url ? tr("session.turnImageOutside") : scratchTarget(raw) ? tr("session.turnImageGone") : tr("session.turnImageFailed")}
      </span>
    );
  return (
    <a className="ccs-prose__img" href={url} target="_blank" rel="noreferrer">
      <img src={url} alt={alt ?? ""} loading="lazy" decoding="async" onError={() => setBroken(true)} />
    </a>
  );
}

/** 답 글 링크: 앱 안 주소(#/ — 파일은 파일 창)는 그대로, 바깥 주소는 새 탭. 열 수 없는 로컬 경로는 글만(누르면 OTTO 가 새로 뜨던 것 — O-90) */
const REPLY_MD = {
  [MEDIA_TAG]: MediaTag,
  img: ReplyImage,
  a: ({ node: _n, ...a }) =>
    a.href?.startsWith("#/") ? (
      <a {...a} className="ccs-pathlink" />
    ) : a.href && /^(https?:|mailto:)/i.test(a.href) ? (
      <a {...a} target="_blank" rel="noreferrer" />
    ) : (
      <span className="ccs-prose__dead" title={[a.href, t("session.turnImageOutside")].filter(Boolean).join(" — ")}>
        {a.children}
      </span>
    ),
  pre: CodeBlock,
  table: Table,
} as Components;

/** 글(id)마다 그리지 않을 파일 — 같은 답의 다른 자리가 이미 그린다(O-121) */
const SkipContext = createContext<ReadonlyMap<string, ReadonlySet<string>> | null>(null);

/** 답 글(마크다운) 한 덩어리 */
export const ReplyText = memo(function ReplyText({ text, id }: { text: string; id?: string }) {
  const ctx = useContext(SessionPathContext);
  const skip = useContext(SkipContext)?.get(id ?? "");
  const plugins = useMemo(() => (ctx ? [...MD_PLUGINS, remarkMedia(ctx, skip), remarkSessionPaths(ctx)] : MD_PLUGINS), [ctx, skip]);
  return (
    <div className="ccs-prose" onClickCapture={pathLinkClick(ctx)}>
      <Markdown remarkPlugins={plugins} components={REPLY_MD}>
        {text}
      </Markdown>
    </div>
  );
});

/**
 * 기록에 아직 안 쓰인 답 글(질문·권한 창 위 — 화면에서 읽음, live.ts pendingReplyOf). 답 모양 그대로에 출처 caption 한 줄.
 * 화면 글이라 굵게·표 같은 꾸밈은 빠져 있을 수 있다.
 */
export function PendingReply({ text }: { text: string }) {
  useT();
  return (
    <div className="ccs-turn">
      <div className="ccs-cc ccs-cc--screen">
        <ReplyText text={text} />
        <p className="ccs-cc__from t-caption">{t("session.turnFromScreen")}</p>
      </div>
    </div>
  );
}

/** 요약이 파일 경로인 도구(relay transcript.ts toolSummary — ~/ 로 줄인 경로) */
const FILE_TOOLS = new Set(["Read", "Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** 도구가 한 일: 설명(본문 글꼴) · 경로나 명령(고정폭). plain 이면 접힌 단계 줄이라 링크 없이 이름을 앞에 */
function ToolWords({ step, plain = false }: { step: ToolStep; plain?: boolean }) {
  const sum = toolSummary(step);
  return (
    <>
      {plain && <b className="ccs-step__tool">{toolName(step.name)}</b>}
      {sum.text && <span className="ccs-tl__text">{sum.text}</span>}
      {sum.mono && (!plain && FILE_TOOLS.has(step.name) ? <PathLink path={sum.mono} className="ccs-tl__mono" /> : <span className="ccs-tl__mono">{sum.mono}</span>)}
    </>
  );
}

const lookOfStatus = (s: ToolStep["status"]): Look => (s === "failed" ? "failed" : s === "running" ? "running" : "ok");

/** 도구 한 줄(details — 줄을 누르면 그 자리에서 바꾼 줄이나 입력, 결과). 실패는 펼치지 않아도 오류가 세 줄까지 보인다 */
export function ToolRow({ step, look = lookOfStatus(step.status), fate = null, now = 0, startOpen = false }: { step: ToolStep; look?: Look; fate?: Fate | null; now?: number; startOpen?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(startOpen);
  const page = artifactUrl(step);
  const input = inputText(step);
  const edit = useMemo(() => editOf(step), [step]);
  const digest = useMemo(() => digestOf(step), [step]);
  const errors = look === "failed" && !open ? errorLines(step.result, 3) : [];
  const began = Date.parse(step.at ?? "");
  const seal = look === "running" || look === "wait" || (look === "failed" && fate !== "fixed" && fate !== "moved");
  const word =
    look === "failed"
      ? tr("session.turnFailed")
      : look === "denied"
        ? tr("session.reportDenied")
        : look === "wait"
          ? tr("session.reportWaiting")
          : look === "none"
            ? tr("session.reportNoResult")
            : look === "running"
              ? now > began
                ? tr("session.reportRunningFor", { time: durationText(now - began) })
                : tr("session.turnRunning")
              : null;
  return (
    <>
      <details className="ccs-tl" data-status={step.status} {...detailsProps(open, setOpen)}>
        <summary className="ccs-tl__line" onClick={summaryClick(open, setOpen)}>
          <Bead look={look} fate={fate} />
          <span className="ccs-tl__name" title={toolName(step.name)}>
            {toolName(step.name)}
          </span>
          <span className="ccs-tl__sum">
            <ToolWords step={step} />
          </span>
          {word && <span className={`ccs-tl__state${seal ? " ccs-tl__state--bad" : ""}`}>{word}</span>}
          {digest && (
            <span className="ccs-tl__digest">
              {digest.kind === "edit" ? <Counts add={digest.add} del={digest.del} /> : digest.kind === "lines" ? tr("session.reportLines", { count: digest.n }) : tr("session.reportPassed", { count: digest.n.toLocaleString() })}
            </span>
          )}
          {page && (
            <a className="ccs-tl__open" href={page} target="_blank" rel="noreferrer" title={page} onClick={(e) => e.stopPropagation()}>
              {tr("session.turnOpenPage")}
            </a>
          )}
        </summary>
        <div className="ccs-tl__body">
          {edit ? (
            <>
              <p className="ccs-tl__label t-label">
                {tr("session.reportDiff")}
                {edit.all && tr("session.reportDiffAll")}
              </p>
              <div className="ccs-diff">
                {edit.lines.map((l, i) => (
                  <div key={i} data-sign={l.sign === "-" ? "−" : l.sign}>
                    {l.text || " "}
                  </div>
                ))}
              </div>
            </>
          ) : (
            input && (
              <>
                <p className="ccs-tl__label t-label">{tr("session.turnInput")}</p>
                <pre className="ccs-tl__pre">{input}</pre>
              </>
            )
          )}
          <p className="ccs-tl__label t-label">
            {tr("session.turnResult")}
            {step.status === "failed" && <span className="ccs-tl__bad">{tr("session.turnResultError")}</span>}
          </p>
          <pre className="ccs-tl__pre">
            {step.result === null ? tr("session.turnNoResult") : step.result || tr("session.turnEmptyResult")}
            {step.truncated ? tr("session.turnTruncated", { count: step.truncated.toLocaleString() }) : ""}
          </pre>
        </div>
      </details>
      {errors.length > 0 && (
        <pre className="ccs-err" data-fate={fate ?? "open"}>
          {errors.join("\n")}
        </pre>
      )}
    </>
  );
}

function AskPart({ p, askCard }: { p: AskPartOf; askCard: boolean }) {
  const tr = useT();
  // 답을 기다리는 지면이 줄 위에 떠 있으면 물음·선택지를 여기 또 그리지 않는다(같은 것이 두 번 보임) — 한 줄만
  if (!p.done && askCard) return <p className="ccs-q ccs-q--waiting t-caption">{tr("session.turnAskedBelow")}</p>;
  return (
    <div className="ccs-q">
      <p className="ccs-q__eyebrow t-label">{p.done ? tr("session.turnAskDone") : tr("session.turnAskWaiting")}</p>
      {p.questions.length === 0 && <p className="ccs-q__q">{p.summary}</p>}
      {p.questions.map((q, i) => (
        <div key={i} className="ccs-q__one">
          <p className="ccs-q__q">
            <LinkText text={q.question} />
          </p>
          {p.answers?.[q.question] ? (
            <p className="ccs-q__a">{p.answers[q.question]}</p>
          ) : (
            <p className="ccs-q__options t-caption">{q.options.map((o) => o.label).join(" · ")}</p>
          )}
        </div>
      ))}
      {!p.done && !askCard && <p className="ccs-q__wait t-caption">{noAskCard()}</p>}
    </div>
  );
}

/** 에이전트의 생각(ACP — O-58): 접힌 한 줄 「생각 · 첫 줄…」, 누르면 그 자리에서 펼친다(도구 줄과 같은 details) */
function ThoughtPart({ text, open = false }: { text: string; open?: boolean }) {
  const tr = useT();
  const first = text.replace(/\s+/g, " ").trim();
  return (
    <details className="ccs-thought" open={open}>
      <summary className="ccs-thought__line" aria-label={tr("session.acpThoughtAria")}>
        <span className="t-label ccs-thought__label">{tr("session.acpThought")}</span>
        <span className="ccs-thought__first">{first}</span>
      </summary>
      <p className="ccs-thought__body t-caption">{text}</p>
    </details>
  );
}
