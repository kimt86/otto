// 대화 한 마디 — docs/design.md §5.6 「말풍선 없음」.
//   내 말: 오른쪽 정렬 --paper-sunk 칩(sans 15, 모서리 14). 칩 왼쪽에 시각(caption).
//   OTTO 말: 왼쪽 lead 명조, 첫 줄 앞 여백에 OTTO 점(인주). 그 아래 쓴 도구(caption)·만든 것·영수증 줄.
//   생각 중: OTTO 점 thinking(점 옆 1px 줄이 그려졌다 지워짐) + 한 줄 글. 점 세 개 금지.
//   흘러오는 답: 문장 단위로 페이드 인.
import { PageChips } from "../pages/page-sheet.tsx";
import { pageNoteOf } from "../pages/pages-api.ts";
import { useContext, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import type { Message } from "../api.ts";
import { MD_PLUGINS } from "../markdown-links.ts";
import { artifactsOf, ARTIFACT, ccSentOf, needsGoogle, safeUrl, toolInfo, toolsOf, type Draft } from "../otto-chat.ts";
import { sentAttachments } from "../otto-attach.ts";
import { SessionsContext } from "../sessions.tsx";
import { sessionDisplayName } from "@otto/shared/workspace";
import { OttoDot } from "../design/otto-dot.tsx";
import { failureOf, hhmm, isRawFailureText, sentencesOf, type Failure, type ReceiptView } from "./conversation-model.ts";
import { Receipts, ReceiptWhat, type ReceiptActs } from "./receipt-line.tsx";
import { t, useT } from "../i18n.ts";
import { DocCard } from "./doc-frame.tsx";
import { docsOf } from "./docs-api.ts";
import { BoardCard } from "../boards/board-card.tsx";

/** 비서가 답에 넣는 카카오톡 사진 주소(core modules/kakaotalk.ts 가 중계) */
const KAKAO_PHOTO = /^\/api\/kakaotalk\/media\/[0-9a-f]{40}$/;

/** OTTO 말 마크다운 → 지면 조판(상자 없음). 링크는 https 만 새 창 */
const MD: Components = {
  a: ({ href, children }) => {
    const url = safeUrl(href) ?? (href?.startsWith("#/") ? href : null);
    return url ? (
      <a className="otto-says__link" href={url} {...(url.startsWith("https") ? { target: "_blank", rel: "noreferrer" } : {})}>
        {children}
      </a>
    ) : (
      <>{children}</>
    );
  },
  h1: ({ children }) => <p className="otto-says__head">{children}</p>,
  h2: ({ children }) => <p className="otto-says__head">{children}</p>,
  h3: ({ children }) => <p className="otto-says__head">{children}</p>,
  pre: ({ children }) => <pre className="otto-says__code">{children}</pre>,
  // 그림은 숨긴다. 카카오톡 사진(O-76)만 보인다 — core 가 열쇠 모양을 보고 중계하는 같은 주소
  img: ({ src, alt }) =>
    typeof src === "string" && KAKAO_PHOTO.test(src) ? (
      <a className="otto-says__photo" href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={alt ?? ""} loading="lazy" decoding="async" />
      </a>
    ) : null,
};

/** 도구 이름들 → 「일정 살펴봄 · 기억 찾아봄」(같은 것은 한 번) */
export function toolsLine(m: Pick<Message, "tools">): string {
  const seen = new Set<string>();
  for (const x of toolsOf(m)) {
    const i = toolInfo(x.name);
    if (!i.raw) seen.add(x.ok ? i.label : t("otto.toolFailedLabel", { label: i.label }));
  }
  return [...seen].join(" · ");
}

/** peek(답 하나)에서 내 말: 오른쪽 칩 한 줄(넘치면 말줄임) — 무엇에 대한 답인지 늘 보인다 */
export function MeBrief({ text, pending = false }: { text: string; pending?: boolean }) {
  return (
    <p className="otto-me-brief" data-pending={pending ? "" : undefined} title={text}>
      <span className="otto-me-brief__chip">{text}</span>
    </p>
  );
}

/**
 * 답하지 못한 때: OTTO 목소리(명조) 대신 인주 label 「확인 필요」 + caption 한 줄 + 행동 하나.
 * 구독 연결·한도·끊김은 「다시」(같은 말을 다시 보냄), Google 은 「다시 연결」.
 */
export function FailLine({ f, onRetry }: { f: Pick<Failure, "kind" | "text">; onRetry?: (() => void) | undefined }) {
  const t = useT();
  return (
    <p className="otto-fail" role="status" data-fail={f.kind}>
      <span className="t-label otto-fail__label">{t("otto.needsCheck")}</span>
      <span className="otto-fail__sep" aria-hidden="true">
        ·
      </span>
      <span className="t-caption otto-fail__text">{f.text}</span>
      {f.kind === "google" ? (
        <>
          <span className="otto-fail__sep" aria-hidden="true">
            ·
          </span>
          <a className="otto-fail__act" href="#/settings/connect">
            {t("otto.reconnect")}
          </a>
        </>
      ) : (
        onRetry && (
          <>
            <span className="otto-fail__sep" aria-hidden="true">
              ·
            </span>
            <button type="button" className="otto-fail__act" onClick={onRetry}>
              {t("otto.retry")}
            </button>
          </>
        )
      )}
    </p>
  );
}

/** meta.via(O-75)의 앱 이름 — 없거나 꼴이 다르면 null */
export function viaOf(meta: unknown): string | null {
  const v = (meta as { via?: { kind?: unknown; client?: unknown } } | null | undefined)?.via;
  return v && v.kind === "mcp" && typeof v.client === "string" && v.client.trim() ? v.client.trim().slice(0, 40) : null;
}

/** 내 말: 오른쪽 칩. 보내는 중(pending)도 저장된 칩과 같은 폭 규칙 — 흐림(opacity)으로만 다르다 */
export function MeLine({ m, pending = false, found = false }: { m: Pick<Message, "id" | "threadId" | "content" | "createdAt" | "meta">; pending?: boolean; found?: boolean }) {
  const t = useT();
  const sessions = useContext(SessionsContext);
  const sent = ccSentOf(m.meta);
  const files = m.id ? sentAttachments(m) : [];
  // 「오토야」로 말해 보낸 말(O-67 — core otto-bridge 가 meta.voice)
  const spoken = m.meta?.voice === true;
  // 바깥 에이전트 앱이 보낸 말·세션 보내기(O-75 — core mcp 가 meta.via = { kind: "mcp", client })
  const via = viaOf(m.meta);
  const target = sent ? sessions.find((s) => s.host === sent.host && s.sessionId === sent.sessionId) : null;
  return (
    <div className="otto-turn otto-turn--me" data-pending={pending ? "" : undefined} data-msg={m.id || undefined} data-found={found ? "" : undefined}>
      <div className="otto-me">
        <time className="otto-me__at" aria-hidden={pending || undefined}>
          {pending ? "" : hhmm(m.createdAt)}
        </time>
        <p className="otto-me__chip">{m.content}</p>
      </div>
      {(sent || spoken || via || files.length > 0) && (
        <p className="otto-me__note">
          {spoken && <span className="otto-me__spoken">{t("otto.spoken")}</span>}
          {via && <span className="otto-me__spoken">{t("otto.via", { name: via })}</span>}
          {sent && t("otto.sentTo", { name: target ? sessionDisplayName(target) : sent.name })}
          {files.map((f) => (
            <a key={f.href} className="otto-me__file" href={f.href} target="_blank" rel="noreferrer">
              {f.name}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}

export type SaysSize = "short" | "spread";
/** PC 대화 한 장의 글 크기(O-81, 순수): 한두 문장은 제목처럼, 중간 길이의 글은 두 단. 표·코드·그림이 있거나 더 길면 읽는 폭 한 단 */
export function saysSize(text: string): SaysSize | undefined {
  const s = text.trim();
  if (/^\s*(```|\|)|!\[/m.test(s)) return undefined;
  if (s.length <= 70 && !/\n\s*([-*#>]|\d+\.)/.test(`\n${s}`)) return "short";
  return s.length >= 420 && s.length <= 1600 ? "spread" : undefined;
}

/** OTTO 말 한 덩어리의 틀: 왼쪽 여백에 OTTO 점, 오른쪽에 글 */
function OttoFrame({
  children,
  state = "idle",
  eyebrow,
  fresh = false,
  msg,
  found = false,
  size,
}: {
  children: ReactNode;
  state?: "idle" | "thinking" | "done";
  eyebrow?: ReactNode;
  fresh?: boolean;
  /** 말 번호(찾기에서 고른 말로 데려갈 때 이 줄을 찾는다) */
  msg?: string;
  /** 찾기에서 고른 말: 인주 물이 머물다 사라진다 */
  found?: boolean;
  size?: SaysSize | undefined;
}) {
  return (
    <div className="otto-turn otto-turn--otto" data-size={size} data-fresh={fresh ? "" : undefined} data-msg={msg || undefined} data-found={found ? "" : undefined}>
      {eyebrow !== undefined && <p className="t-label otto-turn__eyebrow">{eyebrow}</p>}
      <div className="otto-says-wrap">
        <span className="otto-says__dot">
          <OttoDot state={state} size={8} label="" />
        </span>
        <div className="otto-says">{children}</div>
      </div>
    </div>
  );
}

/** OTTO 말(저장된 답) + 그 아래 쓴 도구·만든 것·영수증 */
export function OttoLine({
  m,
  receipts = [],
  acts,
  googleBroken = false,
  fresh = false,
  found = false,
  onRetry,
  docs = "brief",
}: {
  m: Message;
  /** 붙은 문서: 이 말에 띄울 문서 번호들(나머지는 한 줄), 「brief」 면 모두 한 줄(좁은 자리) */
  docs?: ReadonlySet<string> | "brief";
  /** 찾기에서 고른 말 */
  found?: boolean;
  receipts?: ReceiptView[];
  acts?: ReceiptActs;
  googleBroken?: boolean;
  /** 방금 온 답(문장마다 페이드) */
  fresh?: boolean;
  /** 답하지 못한 말의 「다시」 */
  onRetry?: (() => void) | undefined;
}) {
  const t = useT();
  const fail = failureOf(m, { googleBroken, needsGoogle });
  const text = fail?.hideBody ? "" : m.content;
  const tools = toolsLine(m);
  const made = artifactsOf(m);
  const note = pageNoteOf(m.meta);
  const eyebrow = m.meta?.briefing ? t("otto.briefingAt", { time: hhmm(m.createdAt) }) : m.meta?.report ? t("otto.reportAt", { time: hhmm(m.createdAt) }) : undefined;
  return (
    <>
      {text ? (
        <OttoFrame eyebrow={eyebrow} fresh={fresh} msg={m.id} found={found} size={fail ? undefined : saysSize(text)}>
          <div className="otto-says__body">
            <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
              {text}
            </Markdown>
          </div>
          {fail && <FailLine f={fail} onRetry={onRetry} />}
          {m.status === "interrupted" && <p className="otto-says__aside">{t("otto.stoppedHere")}</p>}
          {tools && <p className="otto-says__aside">{tools}</p>}
        </OttoFrame>
      ) : fail ? (
        <div className="otto-turn otto-turn--fail" data-fresh={fresh ? "" : undefined} data-msg={m.id || undefined} data-found={found ? "" : undefined}>
          <FailLine f={fail} onRetry={onRetry} />
        </div>
      ) : (
        <OttoFrame eyebrow={eyebrow} fresh={fresh} msg={m.id} found={found}>
          {m.status === "interrupted" && <p className="otto-says__aside">{t("otto.stoppedHere")}</p>}
          {tools && <p className="otto-says__aside">{tools}</p>}
        </OttoFrame>
      )}
      {made.length > 0 && (
        <div className="otto-receipts" aria-label={t("otto.madeThings")}>
          {made.map((a, i) => {
            const url = safeUrl(a.url);
            return (
              <div key={i} className="otto-receipt" data-state="made">
                <ReceiptWhat word={t("otto.made", { label: ARTIFACT[a.kind].label })} where={a.title} />
                {url && (
                  <span className="otto-receipt__acts">
                    <span className="otto-receipt__dash" aria-hidden="true">
                      —
                    </span>
                    <a className="otto-receipt__act" href={url} target="_blank" rel="noreferrer">
                      {t("otto.open")}
                    </a>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
      {docsOf(m).map((d) => {
        const Card = d.kind === "board" ? BoardCard : DocCard;
        return <Card key={d.id} d={d} live={docs !== "brief" && docs.has(d.id)} brief={docs === "brief"} />;
      })}
      <Receipts items={receipts} {...(acts ? { acts } : {})} />
      {note && <PageChips pages={note.pages} proposals={note.proposals} />}
    </>
  );
}

/** 굵게(**…**)만 살린 한 문장 */
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <strong key={i}>{p.slice(2, -2)}</strong> : p.replace(/^\s*[-*]\s+/, "— ")));
}

/** 흘러오는 답: 문장마다 페이드 인(이미 보인 문장은 그대로 — 열쇠가 자리 번호) */
export function StreamingSays({ text }: { text: string }) {
  const parts = sentencesOf(text);
  return (
    <p className="otto-says__stream">
      {parts.map((s, i) =>
        s.startsWith("\n") ? (
          <br key={i} />
        ) : (
          <span key={i} className="otto-sentence">
            {inline(s)}
          </span>
        ),
      )}
    </p>
  );
}

/** 생각 중 한 줄 글: 도는 도구가 있으면 그 일(「일정 살펴보는 중」), 아니면 「생각하는 중」 */
export const thinkingText = (d: Pick<Draft, "tool" | "phase"> | null, remote = false): string =>
  d?.phase === "lost" ? t("otto.lostLink") : d?.tool ? toolInfo(d.tool).running : remote ? t("otto.answering") : t("otto.thinking");

/** 답을 기다리는 동안: 글이 오기 전엔 생각 중 줄, 오기 시작하면 문장 페이드 */
export function DraftLine({ draft, remote = false, onStop }: { draft: Draft | null; remote?: boolean; onStop?: () => void }) {
  const t = useT();
  // 흘러온 글이 영어 날 실패 글이면 OTTO 목소리로 흘리지 않는다(저장되면 「확인 필요」 한 줄로 바뀐다)
  const streaming = !!draft && draft.text.length > 0 && !isRawFailureText(draft.text);
  return (
    <div className="otto-turn otto-turn--otto otto-turn--draft" aria-live="polite">
      {streaming ? (
        <div className="otto-says-wrap">
          <span className="otto-says__dot">
            <OttoDot state="idle" size={8} label="" />
          </span>
          <div className="otto-says">
            <StreamingSays text={draft.text} />
          </div>
        </div>
      ) : null}
      <p className="otto-thinking" role="status" data-streaming={streaming ? "" : undefined}>
        <OttoDot state="thinking" size={8} label="" />
        <span className="otto-thinking__text">{streaming ? (draft?.tool ? toolInfo(draft.tool).running : "") : thinkingText(draft, remote)}</span>
        {onStop && (
          <button type="button" className="otto-thinking__stop" onClick={onStop}>
            {t("otto.deny")}
          </button>
        )}
      </p>
    </div>
  );
}
