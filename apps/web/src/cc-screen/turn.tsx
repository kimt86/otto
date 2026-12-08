// 대화 한 차례(2026-12-03 회청방 구조): 내 말풍선(오른쪽, 시각 · 첨부 파일 칩) + Claude 의 답(얼굴 한 번 · 왼쪽 말풍선 · 말풍선 밖 첨부 카드(코드·표) · 도구 묶음 칩 · 질문 · 알림).
// 연달은 도구 줄은 「도구 N개를 썼습니다」 칩 하나로 묶고, 누르면 지금까지처럼 도구마다 한 줄이 보인다(펼치기는 사용자 동작).
// 도구 줄: 아이콘 상자(결과 전 code / 성공 check / 실패 x) · 이름(고정폭) · 요약(한 줄) — 펼치면 입력·결과(각 최대 320px). 대화 글은 길어도 접지 않는다(11-19 「접는거 없애」).
// 글·파일 도구 줄 속 세션 폴더 안 경로는 이 세션 파일 탭 링크(path-links.tsx, 2026-10-30).
import { useContext, useMemo, useState } from "react";
import type { Components } from "react-markdown";
import { MD_PLUGINS } from "../markdown-links.ts";
import { CodeBlock } from "../code-block.tsx";
import { LinkText } from "../link-text.tsx";
import { Badge, Icon } from "../ui/index.ts";
import { PathLink, remarkSessionPaths, SessionPathContext } from "./path-links.tsx";
import { promptSourceLabel, promptView } from "@otto/shared/cc-prompt";
import { MdBubbles, MeBubble, ReplyRow, ToolChip } from "../chat-parts.tsx";
import { artifactUrl, baseName, groupReply, inputText, NO_ASK_CARD, splitAttachments, toolGroupLabel, toolGroupNames, toolName, toolSummary, type ReplyPart, type ToolStep, type Turn } from "./turns.ts";

export { bubbleTime } from "../chat-parts.tsx";

export function RequestBubble({ request, at = "", onPhoto }: { request: NonNullable<Turn["request"]>; at?: string; onPhoto: (src: string) => void }) {
  // 다른 세션 메시지·서브 에이전트 보고는 겉포장을 벗기고 보낸 쪽 한마디를 위에(2026-11-01)
  const view = promptView(request.text);
  const src = promptSourceLabel(view);
  const { text, files } = splitAttachments(view.text);
  return (
    <MeBubble at={at}>
        {request.images.length > 0 && (
          <div className="ccs-req__photos">
            {request.images.map((im, i) =>
              im.data ? (
                <button key={i} className="ccs-req__photo" onClick={() => onPhoto(`data:${im.mime};base64,${im.data}`)} aria-label="사진 크게 보기">
                  <img src={`data:${im.mime};base64,${im.data}`} alt="" />
                </button>
              ) : (
                <span key={i} className="ccs-req__photo ccs-req__photo--missing">
                  사진
                </span>
              ),
            )}
          </div>
        )}
        {src && <p className="ccs-req__src">{src}</p>}
        {text && <div className="ccs-req__text">{text}</div>}
        {files.length > 0 && (
          <ul className="ccs-req__files" aria-label={`첨부 파일 ${files.length}개`}>
            {files.map((f) => (
              <li key={f} className="ccs-req__file" title={f}>
                <Icon name={/\.(png|jpe?g|gif|webp|heic|svg)$/i.test(f) ? "image" : "file"} size={13} />
                {baseName(f)}
              </li>
            ))}
          </ul>
        )}
    </MeBubble>
  );
}

const CLAUDE_FACE = (
  <span className="ccs-avatar" title="Claude" aria-label="Claude" role="img">
    <Icon name="sparkle" size={15} />
  </span>
);

/**
 * Claude 의 답 — 길어도 다 보인다.
 * askCard: 이 세션에 기다리는 질문 카드가 있는지 — 없으면(30분이 지나 만료·연결 끊김) 답 없는 질문에 터미널을 가리킨다.
 */
export function ReplyBlock({ turn, askCard = false }: { turn: Turn; askCard?: boolean }) {
  if (turn.reply.length === 0) return null;
  return (
    <ReplyRow avatar={CLAUDE_FACE}>
      {groupReply(turn.reply).map((g) => (g.kind === "tools" ? <ToolGroup key={g.id} steps={g.steps} /> : <Part key={g.id} p={g.part} askCard={askCard} />))}
    </ReplyRow>
  );
}

/** 답 글 링크: 앱 안 주소(#/ — 파일 탭)는 그 자리에서, 바깥 주소는 새 탭 */
const REPLY_MD: Components = {
  a: ({ node: _n, ...a }) => (a.href?.startsWith("#/") ? <a {...a} className="ccs-pathlink" /> : <a {...a} target="_blank" rel="noreferrer" />),
  pre: CodeBlock,
};

export function ReplyText({ text }: { text: string }) {
  const ctx = useContext(SessionPathContext);
  const plugins = useMemo(() => (ctx ? [...MD_PLUGINS, remarkSessionPaths(ctx)] : MD_PLUGINS), [ctx]);
  return <MdBubbles text={text} plugins={plugins} components={REPLY_MD} />;
}

/** 연달은 도구 줄 묶음 칩. 펼치면 도구마다 한 줄(ToolRow). 아티팩트 페이지 주소는 칩 옆에도 둔다(접혀 있어도 열 수 있게) */
export function ToolGroup({ steps }: { steps: ToolStep[] }) {
  const pages = steps.map(artifactUrl).filter((u): u is string => !!u);
  return (
    <ToolChip
      label={toolGroupLabel(steps)}
      names={toolGroupNames(steps)}
      running={steps.some((s) => s.status === "running")}
      failed={steps.some((s) => s.status === "failed")}
      aside={pages.map((u) => (
        <a key={u} className="ccs-tools__open" href={u} target="_blank" rel="noreferrer" title={u} onClick={(e) => e.stopPropagation()}>
          페이지 열기
        </a>
      ))}
    >
      {steps.map((s) => (
        <ToolRow key={s.id} step={s} />
      ))}
    </ToolChip>
  );
}

/**
 * 기록에 아직 안 쓰인 답 글(질문·권한 창 위 — 화면에서 읽음, live.ts pendingReplyOf). 답 모양 그대로에 출처 한 줄.
 * 화면 글이라 굵게·표 같은 꾸밈은 빠져 있을 수 있다.
 */
export function PendingReply({ text }: { text: string }) {
  return (
    <div className="ccs-turn">
      <ReplyRow
        avatar={CLAUDE_FACE}
        className="ccs-reply--pending"
        after={
          <p className="ccs-pending-note">
            <Icon name="terminal" size={12} />
            터미널 화면에서 읽은 글 — Claude Code 가 질문에 답을 받을 때까지 기록에 쓰지 않아 화면에서 가져왔습니다
          </p>
        }
      >
        <ReplyText text={text} />
      </ReplyRow>
    </div>
  );
}

function Part({ p, askCard }: { p: Exclude<ReplyPart, { kind: "tool" }>; askCard: boolean }) {
  if (p.kind === "text") return <ReplyText text={p.text} />;
  if (p.kind === "notice") return <p className="ccs-notice">{p.text}</p>;
  return <AskPart p={p} askCard={askCard} />;
}

const TOOL_ICON = { running: "code", ok: "check", failed: "x" } as const;
/** 요약이 파일 경로인 도구(relay transcript.ts toolSummary — ~/ 로 줄인 경로) */
const FILE_TOOLS = new Set(["Read", "Write", "Edit", "MultiEdit", "NotebookEdit"]);

/** 도구 한 줄(details). 펼치면 입력과 결과 */
export function ToolRow({ step }: { step: ToolStep }) {
  const sum = toolSummary(step);
  const page = artifactUrl(step);
  const input = inputText(step);
  return (
    <details className={`ccs-toolrow ccs-toolrow--${step.status}`}>
      <summary className="ccs-toolrow__head">
        <span className={`ccs-toolrow__icon ccs-toolrow__icon--${step.status}`} role="img" aria-label={step.status === "running" ? "결과 전" : step.status === "ok" ? "성공" : "실패"}>
          <Icon name={TOOL_ICON[step.status]} size={13} />
        </span>
        <span className="ccs-toolrow__name">{toolName(step.name)}</span>
        <span className="ccs-toolrow__sum">
          {sum.text && <span className="ccs-toolrow__text">{sum.text}</span>}
          {sum.mono && (FILE_TOOLS.has(step.name) ? <PathLink path={sum.mono} className="ccs-toolrow__mono" /> : <span className="ccs-toolrow__mono">{sum.mono}</span>)}
        </span>
        {page && (
          <a className="ccs-toolrow__open" href={page} target="_blank" rel="noreferrer" title={page} onClick={(e) => e.stopPropagation()}>
            페이지 열기
          </a>
        )}
        <Icon name="chevronRight" size={14} className="ccs-toolrow__chev" />
      </summary>
      <div className="ccs-toolrow__body">
        {input && (
          <>
            <p className="ccs-toolrow__label">입력</p>
            <pre className="ccs-toolrow__pre">{input}</pre>
          </>
        )}
        <p className="ccs-toolrow__label">
          결과 {step.status === "failed" && <Badge tone="red">오류</Badge>}
        </p>
        <pre className="ccs-toolrow__pre">
          {step.result === null ? "아직 결과가 없습니다." : step.result || "(빈 결과)"}
          {step.truncated ? `\n… (${step.truncated.toLocaleString()}자 중 일부)` : ""}
        </pre>
      </div>
    </details>
  );
}

function AskPart({ p, askCard }: { p: Extract<ReplyPart, { kind: "ask" }>; askCard: boolean }) {
  // 답을 기다리는 카드가 입력창 위에 떠 있으면 물음·선택지를 여기 또 그리지 않는다(같은 것이 두 번 보임) — 한 줄만
  if (!p.done && askCard)
    return (
      <p className="ccs-ask ccs-ask--waiting">
        <Icon name="question" size={14} />
        Claude의 질문 — 입력창 위 승인 카드에서 답할 수 있습니다
      </p>
    );
  return (
    <div className="ccs-ask">
      <p className="ccs-ask__title">
        <Icon name="question" size={14} />
        Claude의 질문
      </p>
      {p.questions.length === 0 && <p className="ccs-ask__q">{p.summary}</p>}
      {p.questions.map((q, i) => (
        <div key={i}>
          <p className="ccs-ask__q"><LinkText text={q.question} /></p>
          {p.answers?.[q.question] ? (
            <p className="ccs-ask__a">→ {p.answers[q.question]}</p>
          ) : (
            <ul className="ccs-ask__options">
              {q.options.map((o) => (
                <li key={o.label}>{o.label}</li>
              ))}
            </ul>
          )}
        </div>
      ))}
      {!p.done && <p className="ccs-ask__wait">{askCard ? "승인 카드에서 답할 수 있습니다" : NO_ASK_CARD}</p>}
    </div>
  );
}
