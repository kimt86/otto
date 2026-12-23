// 대화 한 차례 — docs/design.md §5.4 「세션 화면」(J1-2 새 얼굴). 말풍선·얼굴·알약 칩·아이콘 상자 없음.
//   내 말: 오른쪽 --paper-sunk 칩(sans 15, 모서리 14) + 아래 caption 시각. 사진은 칩 위 작은 네모, 첨부 파일은 mono caption 「a.pdf · b.png」.
//   Claude 의 말: 왼쪽 맨 글(body 16/26). 코드·표는 본문 폭 안에서 위아래 괘선만(넘치면 그 안에서 가로로).
//   도구: caption mono 한 줄 「Bash  pnpm test」. 누르면 그 자리에서 입력·결과가 펼쳐진다(화살표 없음 — 줄 자체가 누르는 칸).
//     연달은 도구는 한 줄 「도구 4  Read · Edit · Bash」로 묶고, 펼치면 도구마다 한 줄. 도는 중이면 줄 끝 「도는 중」 + 숨쉬는 점, 실패는 인주 「실패」.
//   질문: label 「질문」 + lead 명조 물음 + 선택지 caption. 답을 기다리는 지면이 줄 위에 있으면 기록에는 한 줄만.
// 글·파일 도구 줄 속 세션 폴더 안 경로는 이 세션 문서 보기 링크(path-links.tsx).
import { useContext, useMemo, useState, type ComponentPropsWithoutRef } from "react";
import Markdown, { type Components } from "react-markdown";
import { MD_PLUGINS } from "../markdown-links.ts";
import { CodeBlock } from "../code-block.tsx";
import { LinkText } from "../link-text.tsx";
import { PathLink, pathLinkClick, pathTarget, remarkSessionPaths, scratchTarget, SessionPathContext, type PathCtx } from "./path-links.tsx";
import { filesRawUrl } from "./files-api.ts";
import { extOf } from "@otto/shared/files";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { bubbleTime } from "../chat-parts.tsx";
import { t, useT } from "../i18n.ts";
import { artifactUrl, baseName, groupReply, inputText, noAskCard, splitAttachments, toolName, toolSummary, type ReplyPart, type ToolStep, type Turn } from "./turns.ts";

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

/**
 * Claude 의 답 — 길어도 다 보인다(접지 않음).
 * askCard: 이 세션에 기다리는 질문 지면이 있는지 — 없으면(30분이 지나 만료·연결 끊김) 답 없는 질문에 터미널을 가리킨다.
 */
export function ReplyBlock({ turn, askCard = false }: { turn: Turn; askCard?: boolean }) {
  if (turn.reply.length === 0) return null;
  return (
    <div className="ccs-cc">
      {groupReply(turn.reply).map((g) => (g.kind === "tools" ? <ToolGroup key={g.id} steps={g.steps} /> : <Part key={g.id} p={g.part} askCard={askCard} />))}
    </div>
  );
}

/** 표는 본문 폭 안에서 가로로 굴린다 */
function Table({ node: _n, ...t }: ComponentPropsWithoutRef<"table"> & { node?: unknown }) {
  return (
    <div className="ccs-prose__table">
      <table {...t} />
    </div>
  );
}

const IMG_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "svg"]);
const SCRATCH_IMG_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"]);

/**
 * 답 글 속 그림 주소 → 화면이 받을 주소(2026-12-14 사용자 「세션에서 그림 깨져 보여」).
 * Claude 는 맥의 로컬 경로(/Users/…/x.png, /tmp/…/x.jpg)로 그림을 적는다 — 브라우저가 그대로 받으면 깨진다.
 * 세션 폴더 안 그림과 Claude Code 스크래치 폴더(/tmp/claude-<uid>/, O-50) 그림은 파일 탭 원본 길(…/files/raw)로, http(s) 는 그대로,
 * 그 밖(세션 폴더 밖·data:·모르는 꼴)은 null(글로 알림).
 */
export function replyImageSrc(src: string, ctx: PathCtx | null): string | null {
  const s = src.trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (!ctx) return null;
  const rel = pathTarget(s, ctx.cwd);
  if (rel) return IMG_EXT.has(extOf(rel)) ? filesRawUrl(ctx.host, ctx.sessionId, rel) : null;
  // Claude Code 스크래치 폴더 그림(O-50): 원본 길이 절대 경로를 받는다. svg 는 원본 길이 그림 형식으로 주지 않아 뺀다
  const abs = scratchTarget(s);
  if (abs && SCRATCH_IMG_EXT.has(extOf(abs))) return filesRawUrl(ctx.host, ctx.sessionId, abs);
  return null;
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
const REPLY_MD: Components = {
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
};

/** 답 글(마크다운) 한 덩어리 */
export function ReplyText({ text }: { text: string }) {
  const ctx = useContext(SessionPathContext);
  const plugins = useMemo(() => (ctx ? [...MD_PLUGINS, remarkSessionPaths(ctx)] : MD_PLUGINS), [ctx]);
  return (
    <div className="ccs-prose" onClickCapture={pathLinkClick(ctx)}>
      <Markdown remarkPlugins={plugins} components={REPLY_MD}>
        {text}
      </Markdown>
    </div>
  );
}

/** 줄 끝 상태 낱말: 도는 중(숨쉬는 점) · 실패(인주). 끝난 줄은 아무것도 없다 */
function StepState({ running, failed }: { running: boolean; failed: number }) {
  const tr = useT();
  if (running)
    return (
      <span className="ccs-tl__state ccs-tl__state--run">
        <span className="ccs-tl__pulse" aria-hidden="true" />
        {tr("session.turnRunning")}
      </span>
    );
  if (failed) return <span className="ccs-tl__state ccs-tl__state--bad">{failed > 1 ? tr("session.turnFailedN", { count: failed }) : tr("session.turnFailed")}</span>;
  return null;
}

/** 묶음 줄의 도구 이름(나온 차례, 겹치면 한 번, 넷부터 「외 n」) */
export function groupNames(steps: ToolStep[]): string {
  const names = [...new Set(steps.map((s) => toolName(s.name)))];
  return names.length > 3 ? t("session.turnMoreNames", { names: names.slice(0, 3).join(" · "), count: names.length - 3 }) : names.join(" · ");
}

/** 연달은 도구: 하나면 그 줄 그대로, 여럿이면 묶음 한 줄(누르면 도구마다 한 줄). 아티팩트 페이지 주소는 접혀 있어도 줄 끝에 */
export function ToolGroup({ steps }: { steps: ToolStep[] }) {
  const tr = useT();
  if (steps.length === 1) return <ToolRow step={steps[0]!} />;
  const pages = steps.map(artifactUrl).filter((u): u is string => !!u);
  const running = steps.some((s) => s.status === "running");
  const failed = steps.filter((s) => s.status === "failed").length;
  return (
    <details className="ccs-tl ccs-tl--group" data-status={running ? "running" : failed ? "failed" : "ok"}>
      <summary className="ccs-tl__line" aria-label={`${tr("session.turnToolsAria", { count: steps.length, names: groupNames(steps) })}${running ? tr("session.turnToolsRunning") : ""}${failed ? tr("session.turnToolsFailed", { count: failed }) : ""}`}>
        <span className="ccs-tl__name">{tr("session.turnTools", { count: steps.length })}</span>
        <span className="ccs-tl__sum">{groupNames(steps)}</span>
        <StepState running={running} failed={failed} />
        {pages.map((u) => (
          <a key={u} className="ccs-tl__open" href={u} target="_blank" rel="noreferrer" title={u} onClick={(e) => e.stopPropagation()}>
            {tr("session.turnOpenPage")}
          </a>
        ))}
      </summary>
      <div className="ccs-tl__steps">
        {steps.map((s) => (
          <ToolRow key={s.id} step={s} />
        ))}
      </div>
    </details>
  );
}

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

function Part({ p, askCard }: { p: Exclude<ReplyPart, { kind: "tool" }>; askCard: boolean }) {
  if (p.kind === "text") return <ReplyText text={p.text} />;
  if (p.kind === "notice") return <p className="ccs-cc__notice t-caption">{p.text}</p>;
  if (p.kind === "thought") return <ThoughtPart text={p.text} />;
  return <AskPart p={p} askCard={askCard} />;
}

/** 요약이 파일 경로인 도구(relay transcript.ts toolSummary — ~/ 로 줄인 경로) */
const FILE_TOOLS = new Set(["Read", "Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** 도구 한 줄(details — 줄을 누르면 그 자리에서 입력과 결과) */
export function ToolRow({ step }: { step: ToolStep }) {
  const tr = useT();
  const sum = toolSummary(step);
  const page = artifactUrl(step);
  const input = inputText(step);
  return (
    <details className="ccs-tl" data-status={step.status}>
      <summary className="ccs-tl__line">
        <span className="ccs-tl__name">{toolName(step.name)}</span>
        <span className="ccs-tl__sum">
          {sum.text && <span className="ccs-tl__text">{sum.text}</span>}
          {sum.mono && (FILE_TOOLS.has(step.name) ? <PathLink path={sum.mono} className="ccs-tl__mono" /> : <span className="ccs-tl__mono">{sum.mono}</span>)}
        </span>
        <StepState running={step.status === "running"} failed={step.status === "failed" ? 1 : 0} />
        {page && (
          <a className="ccs-tl__open" href={page} target="_blank" rel="noreferrer" title={page} onClick={(e) => e.stopPropagation()}>
            {tr("session.turnOpenPage")}
          </a>
        )}
      </summary>
      <div className="ccs-tl__body">
        {input && (
          <>
            <p className="ccs-tl__label t-label">{tr("session.turnInput")}</p>
            <pre className="ccs-tl__pre">{input}</pre>
          </>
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
  );
}

function AskPart({ p, askCard }: { p: Extract<ReplyPart, { kind: "ask" }>; askCard: boolean }) {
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
function ThoughtPart({ text }: { text: string }) {
  const tr = useT();
  const first = text.replace(/\s+/g, " ").trim();
  return (
    <details className="ccs-thought">
      <summary className="ccs-thought__line" aria-label={tr("session.acpThoughtAria")}>
        <span className="t-label ccs-thought__label">{tr("session.acpThought")}</span>
        <span className="ccs-thought__first">{first}</span>
      </summary>
      <p className="ccs-thought__body t-caption">{text}</p>
    </details>
  );
}
