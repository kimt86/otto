// OTTO 대화 부품(모모 momo-chat.tsx 에서 옮김, U18): 대화(Conversation)·답(OttoMessage)·답 초안(DraftReply)·입력창(Composer).
// 낡은 얼굴(D2-8): OTTO 대화는 otto/ 로 새로 짰다. 이 파일은 아직 다른 화면(맡긴 일 입력창·소식·세션 시험)이 쓰는 동안만 남는다 — 그 단위가 걷어 내면 지운다(docs/open-items/D2-8.md).
// 메시지: 내 말(오른쪽 말풍선) / OTTO 답 = [보고 배지] → 사용한 도구 줄 → 본문(마크다운) → 결과물 카드 → [오류 상자] → 참고한 기억.
// 도구 줄·결과물은 서버 계약 7(`tools`·`artifacts`) — 없으면 숨김(2026-10-21 이전 답).
// 입력창(Composer): 위에 예시 칩(suggest), `@` 로 세션을 고르면 그 세션에 바로 보냄, `#` 로 프로젝트에 시키기(home), 첨부(attach), 받아쓰기 단추.
// 브리핑(meta.briefing)은 줄기 안 카드(라벨 굵게 + 한 줄), 세션에 보낸 말(meta.ccSent)은 「→ 세션 에 보냄」 줄.
import { sessionDisplayName } from "@otto/shared/workspace";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Markdown from "react-markdown";
import { MD_PLUGINS } from "./markdown-links.ts";
import type { Approval, CcSession, Message, MessageArtifact, MessageTool, OttoAttachment } from "./api.ts";
import { ApprovalCard } from "./approvals.tsx";
import { MdBubbles, MeBubble, ReplyRow, ToolChip, toolChipLabel, toolChipNames } from "./chat-parts.tsx";
import { OttoDot } from "./design/otto-dot.tsx";
import { CodeBlock } from "./code-block.tsx";
import { useDraft } from "./drafts.ts";
import { loadAttach, planOttoAttach, sentAttachments, type AttachItem } from "./otto-attach.ts";
import { extOf, formatSize, middleEllipsis } from "./prompt-file.ts";
import { briefingRows } from "./home.ts";
import { ARTIFACT, artifactsOf, atQuery, BRIEFING_CHIP, ccSentOf, dropAt, errorOf, hashQuery, matchProjects, matchSessions, needsGoogle, safeUrl, sendableSessions, SUGGESTIONS, toolInfo, toolsOf, type Draft } from "./otto-chat.ts";
import { sessionHash, SessionsContext, STATE } from "./sessions.tsx";
import { Badge, Kbd, Spinner } from "./design/legacy/legacy-ui.tsx";
import { Button, LinkButton } from "./ui/button.tsx";
import { Icon } from "./ui/icon.tsx";
import { Banner } from "./ui/notice.tsx";
import { DictateButton } from "./dictate-button.tsx";

/** 대화 마크다운: 코드 블록마다 복사 버튼 */
const MD = { pre: CodeBlock };

/** Google 연결 설정 자리 */
export const GOOGLE_SETTINGS = "#/settings/connect";

type Item = { kind: "message"; at: string; m: Message } | { kind: "approval"; at: string; a: Approval };

const DAY_NAMES = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
/** 날짜 구분선 글(한국 시각) */
export function dayLabel(iso: string, now = Date.now()): string {
  const d = new Date(Date.parse(iso) + 9 * 3600_000);
  const today = new Date(now + 9 * 3600_000);
  const key = (x: Date) => x.toISOString().slice(0, 10);
  if (key(d) === key(today)) return "오늘";
  if (key(d) === key(new Date(today.getTime() - 86_400_000))) return "어제";
  const year = d.getUTCFullYear() === today.getUTCFullYear() ? "" : `${d.getUTCFullYear()}년 `;
  return `${year}${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${DAY_NAMES[d.getUTCDay()]}`;
}
const dayKey = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10);
/** 메시지 시각(툴팁) */
const fullTime = (iso: string) => new Date(iso).toLocaleString("ko-KR");

/**
 * 사용한 도구 줄. running 이면 마지막 줄이 도는 중(답을 기다리는 동안).
 * 묶음 칩 한 줄로 접어 두고 누르면 펼친다(2026-10-30 K4 — 답이 도구 줄에 밀려 내려가던 것). 하나여도 칩(12-04 6단위): 그 도구 말 그대로 「일정 살펴봄」.
 * 접혀 있어도 도는 중인 도구 이름과, Google 다시 연결이 필요한 실패의 「설정 열기」는 보인다.
 */
export function ToolLines({ tools, running = null, googleBroken = false }: { tools: MessageTool[]; running?: string | null; googleBroken?: boolean }) {
  const total = tools.length + (running ? 1 : 0);
  if (total === 0) return null;
  const fixOf = (t: MessageTool) => !t.ok && toolInfo(t.name).google && (googleBroken || needsGoogle(t.summary));
  const list = (
    <ul className="mo-tools" aria-label="사용한 도구">
      {tools.map((t, i) => {
        const info = toolInfo(t.name);
        return (
          <li key={i} className={`mo-tool${t.ok ? "" : " mo-tool--fail"}`}>
            <span className="mo-tool__icon">
              <Icon name={t.ok ? info.icon : "alert"} size={15} />
            </span>
            <span className={`mo-tool__name${info.raw ? " mo-tool__name--raw" : ""}`}>{info.label}</span>
            {t.summary && (
              <span className="mo-tool__sum" title={t.summary}>
                {t.summary}
              </span>
            )}
            {!t.ok && <Badge tone="red">실패</Badge>}
            {fixOf(t) && <GoogleFix />}
          </li>
        );
      })}
      {running && (
        <li className="mo-tool mo-tool--run">
          <span className="mo-tool__icon">
            <Spinner small label="진행 중" />
          </span>
          <span className="mo-tool__name">{toolInfo(running).running}</span>
        </li>
      )}
    </ul>
  );
  const fails = tools.filter((t) => !t.ok).length;
  // 하나여도 대화방 공통 묶음 칩(chat-parts ToolChip, 12-04 6단위) — 누르면 도구 줄. 도는 중인 도구 이름과 「설정 열기」는 접혀 있어도 보인다
  const only = total === 1;
  return (
    <ToolChip
      label={
        only && running ? (
          <b className="mo-toolsum__run">{toolInfo(running).running}</b>
        ) : (
          <>
            {running && <b className="mo-toolsum__run">{toolInfo(running).running}, </b>}
            {/* OTTO 도구 이름은 이미 한 일을 말한다(「일정 살펴봄」) — 하나면 그 말 그대로 */}
            {only ? `${toolInfo(tools[0]!.name).label}${fails ? ", 실패" : ""}` : toolChipLabel(total, !!running, fails)}
          </>
        )
      }
      names={only ? "" : toolChipNames(tools.map((t) => toolInfo(t.name).label))}
      running={!!running}
      failed={fails > 0}
      aside={tools.some(fixOf) ? <GoogleFix /> : undefined}
    >
      {list}
    </ToolChip>
  );
}

function GoogleFix() {
  return (
    <LinkButton size="sm" icon="gear" href={GOOGLE_SETTINGS} className="mo-tool__fix">
      설정 열기
    </LinkButton>
  );
}

/** 결과물 카드(실제로 만들어진 것) — 주소가 https 면 여는 버튼(새 창) */
export function ArtifactCards({ items }: { items: MessageArtifact[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mo-results">
      {items.map((a, i) => {
        const k = ARTIFACT[a.kind];
        const url = safeUrl(a.url);
        return (
          <div key={i} className="mo-result">
            <span className="mo-result__icon" aria-hidden="true">
              <Icon name={k.icon} size={20} />
            </span>
            <span className="mo-result__text">
              <span className="mo-result__kind">{k.label}</span>
              <span className="mo-result__title" title={a.title}>
                {a.title || k.label}
              </span>
              {k.note && <span className="mo-result__note">{k.note}</span>}
            </span>
            {url && (
              <LinkButton size="sm" icon="external" href={url} target="_blank" rel="noopener noreferrer" className="mo-result__open">
                {k.open}
              </LinkButton>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 끊긴 답의 빨간 상자. 오류 글이 Google 연결 문제로 보이면 「설정 열기」 */
export function ChatError({ error, content }: { error: string | null; content?: string }) {
  const google = needsGoogle(error) || needsGoogle(content);
  return (
    <div className="mo-chat-error" role="alert">
      <Icon name="alert" size={17} />
      <div className="mo-chat-error__text">
        <span>응답이 중간에 끊겼습니다. 같은 내용을 다시 보내 보세요.</span>
        {error && <span className="mo-chat-error__detail">{error}</span>}
      </div>
      {google && (
        <LinkButton size="sm" icon="gear" href={GOOGLE_SETTINGS}>
          설정 열기
        </LinkButton>
      )}
    </div>
  );
}

/** 예시 칩: 누르면 그 글을 입력칸에(보내지 않음). onBriefing 이 있으면 맨 앞 「브리핑」 칩(바로 브리핑을 부름) */
export function Suggestions({ onPick, onBriefing, className }: { onPick: (text: string) => void; onBriefing?: (() => void) | undefined; className?: string }) {
  return (
    <div className={`mo-suggest${className ? ` ${className}` : ""}`} role="group" aria-label="예시">
      {onBriefing && (
        <button type="button" className="mo-suggest__chip" onClick={onBriefing} title="지금 브리핑 받기(일정·할 일·프로젝트·사용자 필요)">
          <Icon name={BRIEFING_CHIP.icon} size={15} />
          {BRIEFING_CHIP.title}
        </button>
      )}
      {SUGGESTIONS.map((s) => (
        <button key={s.title} type="button" className="mo-suggest__chip" onClick={() => onPick(s.text)} title={`입력칸에 「${s.text}」`}>
          <Icon name={s.icon} size={15} />
          {s.title}
        </button>
      ))}
    </div>
  );
}

/** 브리핑 카드(meta.briefing): 라벨 굵게 + 한 줄. 본문이 계약 모양(`**라벨** 한 줄`)이 아니면 마크다운 그대로 */
export function BriefingBody({ content }: { content: string }) {
  const rows = briefingRows(content);
  if (!rows) {
    return (
      <div className="msg__body">
        <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
          {content}
        </Markdown>
      </div>
    );
  }
  return (
    <div className="mo-brief" role="group" aria-label="브리핑">
      <p className="mo-brief__head">
        <Icon name="sun" size={15} />
        브리핑
      </p>
      <ul className="mo-brief__rows">
        {rows.map((r, i) => (
          <li key={i} className="mo-brief__row">
            {r.label && <b className="mo-brief__label">{r.label}</b>}
            <span className="mo-brief__text">{r.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 사용자가 @ 로 세션에 보낸 말(meta.ccSent): 「→ 워크스페이스 · 이름 에 보냄」 + 보낸 글. 누르면 그 세션 화면 */
export function SentLine({ m, session }: { m: Message; session: CcSession | null }) {
  const c = ccSentOf(m.meta)!;
  const name = session ? sessionDisplayName(session) : c.name;
  return (
    <a className="msg msg--user msg--sent" href={sessionHash(c)} title={`${fullTime(m.createdAt)} — 누르면 ${name} 세션 화면`}>
      <span className="msg__sent">
        <Icon name="terminal" size={14} />
        <span className="msg__sent-to">→ {name} 에 보냄</span>
      </span>
      <span className="msg__sent-text">{m.content}</span>
    </a>
  );
}

/** OTTO 얼굴(대화에서 답 한 차례에 한 번) */
const OTTO_FACE = (
  <span className="ccs-avatar ccs-avatar--momo" title="OTTO" aria-label="OTTO" role="img">
    <OttoDot size={10} label="" />
  </span>
);

/**
 * OTTO 답 하나. 답 아래 「참고한 기억」 칩은 없앴다(2026-10-27 OTTO 화면 다시 짜기 — 어수선함, 기억은 OTTO 의 머리 화면에).
 * onContinue: 소식의 보고·브리핑에 「이걸로 대화」(그 보고를 붙인 새 대화). 「이걸로 대화」로 옮겨 온 첫 글은 「소식에서」 표시.
 */
export function OttoMessage({
  m,
  googleBroken = false,
  onContinue,
  badge = true,
}: {
  m: Message;
  googleBroken?: boolean;
  onContinue?: ((m: Message) => void) | undefined;
  /** 보고·소식에서 배지(소식 카드 안에서 펼칠 땐 카드가 종류를 보여 끈다) */
  badge?: boolean;
}) {
  const report = !!m.meta?.report;
  const fromReport = !!m.meta && "fromReport" in m.meta;
  const cls = `msg msg--momo ${m.status === "error" ? "msg--error" : ""} ${report || fromReport ? "msg--report" : ""} ${m.meta?.briefing ? "msg--briefing" : ""}`;
  const text = m.content && m.content !== "(응답 실패)" ? m.content : "";
  const head = badge && (report || fromReport) && (
    <Badge tone="accent" icon="megaphone" className="msg__report">
      {fromReport ? "소식에서" : "보고"}
    </Badge>
  );
  const tail = (
    <>
      <ArtifactCards items={artifactsOf(m)} />
      {m.status === "error" && <ChatError error={errorOf(m)} content={m.content} />}
      {onContinue && report && m.status === "complete" && (
        <div className="msg__actions">
          <Button size="sm" variant="ghost" icon="chat" onClick={() => onContinue(m)} title="이 보고를 붙인 새 대화를 열어 이어 말하기">
            이걸로 대화
          </Button>
        </div>
      )}
    </>
  );
  // 대화 화면도 소식 카드도 같은 말풍선 문법(12-04 6단위): 얼굴 한 번 + 말풍선·첨부 카드
  return (
    <ReplyRow avatar={OTTO_FACE} className={`${cls} msg--chat`}>
      {head}
      <ToolLines tools={toolsOf(m)} googleBroken={googleBroken} />
      {text && m.meta?.briefing ? (
        <div className="ccs-bubble">
          <BriefingBody content={text} />
        </div>
      ) : (
        text && <MdBubbles text={text} plugins={MD_PLUGINS} components={MD} />
      )}
      {tail}
    </ReplyRow>
  );
}

export function Conversation({
  messages,
  approvals,
  hasMore,
  loadingOlder,
  loaded,
  onOlder,
  onApprovalChange,
  draft,
  reporting,
  googleBroken = false,
  agentMissing = false,
  onPick,
  side = false,
  reportingLabel = "OTTO 가 보고를 쓰는 중",
  onContinue,
  emptyText,
  olderLabel = "이전 대화 더 보기",
  dockPending = false,
}: {
  /** 기다리는 승인 카드는 입력창 위(CardDock)에 따로 있다 — 기록에는 결정된 카드만 둔다 */
  dockPending?: boolean;
  messages: Message[];
  approvals: Approval[];
  hasMore: boolean;
  loadingOlder: boolean;
  /** 대화를 한 번이라도 불러왔나(아니면 자리 상자) */
  loaded: boolean;
  onOlder: () => void;
  onApprovalChange: (a: Approval) => void;
  draft: Draft | null;
  /** OTTO 가 먼저 보고를 쓰는 중 */
  reporting: boolean;
  googleBroken?: boolean;
  /** 구독 토큰이 없어 OTTO 가 답할 수 없음 */
  agentMissing?: boolean;
  /** 빈 대화의 예시 칩을 누르면(입력칸에 채움). 없으면 칩을 안 그린다(입력칸 위에 이미 있을 때) */
  onPick?: ((text: string) => void) | undefined;
  /** 따로 연 대화(빈 대화 안내 글이 다르다) */
  side?: boolean;
  /** reporting 일 때 보일 글(따로 연 대화: 다른 화면에서 보낸 답을 쓰는 중) */
  reportingLabel?: string;
  /** 소식: 보고·브리핑마다 「이걸로 대화」 */
  onContinue?: ((m: Message) => void) | undefined;
  /** 빈 화면 안내 글(없으면 대화 안내) */
  emptyText?: string | undefined;
  /** 「이전 … 더 보기」 단추 글 */
  olderLabel?: string;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastUserId = useRef<string | null>(null);
  /** 예전 쪽을 불러오는 중이면 지금 보던 자리를 지킨다(위에 붙는 만큼 내려 준다) */
  const keep = useRef<{ height: number; top: number; first: string | undefined } | null>(null);

  useEffect(() => {
    const k = keep.current;
    const el = scroller.current;
    if (k && el && messages[0]?.id !== k.first) {
      el.scrollTop = k.top + (el.scrollHeight - k.height);
      keep.current = null;
      return;
    }
    // 사용자가 새 메시지를 보냈으면, 승인 카드를 누르느라 위로 올라가 있었더라도 맨 아래로 따라간다
    const lastUser = messages.findLast((m) => m.role === "user");
    if (lastUser && lastUserId.current !== null && lastUser.id !== lastUserId.current) stick.current = true;
    lastUserId.current = lastUser?.id ?? "";
    if (stick.current) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, approvals, draft?.text, draft?.phase, draft?.tools.length, reporting]);

  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  const older = () => {
    const el = scroller.current;
    if (el) keep.current = { height: el.scrollHeight, top: el.scrollTop, first: messages[0]?.id };
    stick.current = false;
    onOlder();
  };

  // 승인 카드는 그 요청을 만든 턴의 OTTO 답 바로 뒤에 둔다(카드는 턴 도중에, 답은 턴 끝에 저장되므로
  // 카드 시각 이후 첫 OTTO 답의 시각을 기준으로 정렬한다). 답이 아직 없으면 맨 끝.
  const assistantTimes = messages.filter((m) => m.role === "assistant").map((m) => m.createdAt);
  const items: Item[] = [
    ...messages.map((m): Item => ({ kind: "message", at: m.createdAt, m })),
    ...approvals.filter((a) => !dockPending || a.status !== "pending").map((a): Item => {
      const answer = assistantTimes.find((t) => t >= a.createdAt);
      return { kind: "approval", at: answer ? `${answer}~` : `${a.createdAt}~`, a };
    }),
  ].sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));

  const sessions = useContext(SessionsContext);
  const missing = agentMissing && (
    <Banner tone="red" className="mo-chat__banner">
      구독 토큰이 설정되지 않아 OTTO 가 답할 수 없습니다. 맥북에서 토큰을 넣고 core 를 다시 시작하세요.
    </Banner>
  );

  if (!loaded && items.length === 0 && !draft) {
    return (
      <div className="conversation" aria-busy="true">
        <div className="column mo-chat__loading" role="status" aria-label="대화 불러오는 중">
          <span className="ui-skeleton mo-skel mo-skel--user" />
          <span className="ui-skeleton mo-skel mo-skel--momo" />
          <span className="ui-skeleton mo-skel mo-skel--user" />
          <span className="ui-skeleton mo-skel mo-skel--momo2" />
        </div>
      </div>
    );
  }

  if (items.length === 0 && !draft) {
    return (
      <div className="conversation conversation--empty">
        <div className="mo-welcome">
          {missing}
          <span className="mo-welcome__mark" aria-hidden="true">
            <Icon name="chat" size={26} />
          </span>
          <p className="empty">
            {emptyText ??
              (side
                ? "일정, 메일, 할 일, 개발 일, 기억해 둘 것을 말해 보세요. 지금 보던 탭·화면이 대화의 맥락이 됩니다."
                : "일정, 메일, 할 일, 개발 일, 기억해 둘 것을 말해 보세요.")}
          </p>
          {onPick && <Suggestions onPick={onPick} className="mo-suggest--welcome" />}
        </div>
      </div>
    );
  }

  return (
    <div className="conversation" ref={scroller} onScroll={onScroll}>
      <div className="column">
        {missing}
        {hasMore && (
          <Button variant="ghost" size="sm" icon="chevronUp" className="older" onClick={older} busy={loadingOlder}>
            {olderLabel}
          </Button>
        )}
        {items.map((it, i) => {
          const prev = items[i - 1];
          const sep =
            it.kind === "message" && (!prev || dayKey(prev.kind === "message" ? prev.m.createdAt : prev.a.createdAt) !== dayKey(it.m.createdAt)) ? (
              <div key={`day-${it.m.id}`} className="daysep" role="separator">
                <span>{dayLabel(it.m.createdAt)}</span>
              </div>
            ) : null;
          if (it.kind === "approval") return <ApprovalCard key={it.a.id} approval={it.a} onChange={onApprovalChange} />;
          const m = it.m;
          const sent = m.role === "user" ? ccSentOf(m.meta) : null;
          const body = sent ? (
            <SentLine key={m.id} m={m} session={sessions.find((s) => s.host === sent.host && s.sessionId === sent.sessionId) ?? null} />
          ) : m.role === "user" ? (
              <UserMessage key={m.id} m={m} />
            ) : (
              <OttoMessage key={m.id} m={m} googleBroken={googleBroken} onContinue={onContinue} />
            );
          return sep ? [sep, body] : body;
        })}
        {draft && <DraftReply draft={draft} />}
        {reporting && (
          <ReplyRow avatar={OTTO_FACE} className="msg msg--momo msg--chat msg--report" live>
            <p className="thinking ccs-bubble">
              <span className="thinking__dot" aria-hidden="true" />
              {reportingLabel}
            </p>
          </ReplyRow>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}

/** 답을 기다리는 동안: 지금까지 부른 도구 줄(마지막이 도는 중이면 스피너) + 흘러오는 글 */
export function DraftReply({ draft }: { draft: Draft }) {
  // 지금 도는 도구는 스피너 줄로, 그 앞 것은 끝난 줄로(결과는 저장된 답을 다시 읽을 때)
  const done = draft.tool ? draft.tools.slice(0, -1) : draft.tools;
  return (
    <ReplyRow avatar={OTTO_FACE} className="msg msg--momo msg--chat" live>
      <ToolLines tools={done.map((name) => ({ name, summary: "", ok: true }))} running={draft.tool} />
      {draft.text ? <MdBubbles text={draft.text} plugins={MD_PLUGINS} components={MD} /> : null}
      {draft.phase === "waiting" && !draft.tool ? (
        <p className="thinking ccs-bubble">
          <span className="thinking__dot" aria-hidden="true" />
          생각하는 중
        </p>
      ) : null}
      {draft.phase === "lost" && <p className="thinking ccs-bubble">연결이 끊겼습니다. 답이 끝나면 여기에 불러옵니다.</p>}
    </ReplyRow>
  );
}

/** 홈 입력칸 아래 빠른 부탁 칩 셋(오늘 일정 · 메일 확인 · 할 일 정리 — 예전 새 대화 첫 화면 큰 입력칸의 칩) */
export const HERO_CHIPS = ["오늘 일정", "메일 확인", "할 일 정리"].map((t) => SUGGESTIONS.find((s) => s.title === t)!);

export interface ComposerHandle {
  /**
   * 글을 채우고 초점(누른 손짓 안에서 불러야 아이폰 키보드가 뜬다). target 을 주면 `@` 로 고른 것처럼 그 세션을 보낼 곳으로
   * (홈 보고판 「이대로 시키기」 — 보내지는 않는다, 사용자가 보내기를 눌러야). onSendTo 가 없는 입력칸이면 target 은 무시.
   */
  fill: (text: string, target?: SendTarget | ProjectTarget) => void;
  /** 보낼 곳을 프로젝트로(홈 띠 머리를 누름 — 12-05). 글은 그대로 두고 초점만. onSendProject 가 없는 입력칸이면 무시 */
  setProject: (p: ProjectTarget) => void;
}

/** @ 로 고른 보낼 세션 */
export type SendTarget = { host: string; sessionId: string; name: string };
/** # 로 고른(또는 띠 머리를 눌러 고른) 프로젝트 — OTTO 가 세션을 고른다(12-05 「프로젝트에 시키기」) */
export type ProjectTarget = { key: string; name: string };
const isProject = (t: SendTarget | ProjectTarget): t is ProjectTarget => !("sessionId" in t);

/** 사용자가 보낸 글: 글(있으면) + 붙인 파일(사진은 작은 그림 — 누르면 원본, 나머지는 이름 칩 — 누르면 내려받기) */
export function UserMessage({ m }: { m: Message }) {
  const files = sentAttachments(m);
  if (files.length === 0)
    return (
      <MeBubble at={m.createdAt} title={fullTime(m.createdAt)} className="msg-me">
        <div className="ccs-req__text">{m.content}</div>
      </MeBubble>
    );
  return (
    <MeBubble at={m.createdAt} title={fullTime(m.createdAt)} className="msg-me msg--files">
      {m.content && <p className="msg__text">{m.content}</p>}
      <ul className="msg__atts" aria-label="붙인 파일">
        {files.map((f) => (
          <li key={f.href}>
            {f.kind === "image" ? (
              <a className="msg__att msg__att--img" href={f.href} target="_blank" rel="noreferrer" title={`${f.name}, ${formatSize(f.bytes)}`}>
                <img src={f.href} alt={f.name} loading="lazy" />
              </a>
            ) : (
              <a className="msg__att" href={f.href} download={f.name} title={`${f.name}, ${formatSize(f.bytes)}`}>
                <span className="composer__att-ext">{f.kind === "pdf" ? "PDF" : extOf(f.name)}</span>
                <span className="composer__att-name">{middleEllipsis(f.name, 26)}</span>
                <span className="composer__att-size">{formatSize(f.bytes)}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </MeBubble>
  );
}

export function Composer({
  handle,
  disabled,
  suggest,
  onSend,
  onStop,
  onFocus,
  onSendTo,
  onBriefing,
  draftKey,
  home = false,
  keyLabel,
  onSearch,
  attach = false,
  placeholder,
  onSteer,
  projects,
  onSendProject,
  banner,
}: {
  handle: { current: ComposerHandle | null };
  /** 쓰다 만 글을 남겨 둘 자리(대화마다 — 탭을 옮겨도 남음, drafts.ts) */
  draftKey: string;
  disabled: boolean;
  /** 입력칸 위 예시 칩(OTTO 홈) — 글을 쓰기 시작하면 숨김 */
  suggest: boolean;
  /** attachments: 함께 보낼 첨부(attach 를 켠 입력칸만 — 아니면 늘 빈 배열). 첨부만 보내면 t 는 "" */
  onSend: (t: string, attachments: OttoAttachment[]) => void;
  onStop: () => void;
  onFocus: () => void;
  /**
   * 첨부(2026-11-12): 클립 단추 · 붙여넣기 · 끌어다 놓기로 사진·PDF·글 파일을 붙인다(otto-attach.ts). OTTO 에게 보낼 때만 — `@세션` 보내기에는 못 붙인다.
   */
  attach?: boolean;
  /**
   * @ 로 고른 세션에 글을 그대로 보냄(POST /api/otto/send-to-session). 실패면 오류 글(입력칸에 글을 돌려준다), 성공이면 null.
   * 없으면 @ 고르기를 안 띄운다(옛 core 섞임 — 새 API 가 없을 때).
   */
  onSendTo?: ((target: SendTarget, text: string) => Promise<string | null>) | undefined;
  /** 「브리핑」 칩(없으면 숨김) */
  onBriefing?: (() => void) | undefined;
  /**
   * 홈 아래에 붙는 입력칸(2026-11-12 리디자인 A R5 — 시안 `.ask`): 둥근 상자 한 줄 + 상자 안 ⌘K 표시(onSearch 가 있을 때 — 누르면 찾기 창)
   * + 상자 아래 빠른 부탁 칩 셋(HERO_CHIPS). 칩은 위 suggest 칩처럼 누르면 입력칸에 채운다(보내지 않음). Enter 안내 줄은 없다.
   */
  home?: boolean;
  /** 홈 입력칸 안 찾기 표시 글(⌘K·Ctrl+K) */
  keyLabel?: string | undefined;
  onSearch?: (() => void) | undefined;
  /** 입력칸 안내 글(없으면 「OTTO 에게 말하기」 — 맡긴 일 대화 등 다른 곳에 보낼 때) */
  placeholder?: string | undefined;
  /**
   * 하는 중(disabled)에도 글을 보내 방향을 바꾸기(맡긴 일 — Aside session steer, 12-03). 있으면 disabled 동안 멈추기 단추 옆에 보내기 단추가 남고,
   * 보내면 onSend 대신 이것을 부른다.
   */
  onSteer?: ((t: string) => void) | undefined;
  /** # 로 고를 프로젝트(홈 보고판 띠 — 12-05). onSendProject 와 함께 줄 때만 # 고르기를 띄운다 */
  projects?: ProjectTarget[] | undefined;
  /** 프로젝트를 고르고 보냄 — 받는 쪽이 세션을 고르고 보낸다(취소·실패면 fill 로 글을 돌려준다). 입력칸은 바로 비운다 */
  onSendProject?: ((project: ProjectTarget, text: string) => void) | undefined;
  /** 입력칸 바로 위 띠(홈 「프로젝트에 시키기」 — 고른 세션·남은 초·후보) */
  banner?: ReactNode;
}) {
  const [text, setText] = useDraft(draftKey);
  const ref = useRef<HTMLTextAreaElement>(null);
  const sessions = useContext(SessionsContext);
  /** @ 고르기: 열려 있으면 `@` 자리와 뒤 글 */
  const [pick, setPickState] = useState<{ start: number; query: string; kind: "@" | "#" } | null>(null);
  /** 같은 키 이벤트 안의 onSelect 가 옛 값을 보지 않게(Escape 로 닫은 직후 다시 열리던 것) 지금 값을 ref 로도 */
  const pickRef = useRef(pick);
  const setPick = (v: { start: number; query: string; kind: "@" | "#" } | null) => {
    pickRef.current = v;
    setPickState(v);
  };
  const [active, setActive] = useState(0);
  const [target, setTargetState] = useState<SendTarget | null>(null);
  const [project, setProjectState] = useState<ProjectTarget | null>(null);
  /** 세션과 프로젝트는 하나만 — 하나를 고르면 다른 하나는 지운다 */
  const setTarget = (t: SendTarget | null) => {
    setTargetState(t);
    if (t) setProjectState(null);
  };
  const setProject = (p: ProjectTarget | null) => {
    setProjectState(p);
    if (p) setTargetState(null);
  };
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [atts, setAtts] = useState<AttachItem[]>([]);
  /** 붙인 파일을 읽는 중(사진 줄이기 등) — 그동안 보내기를 막는다 */
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const attsRef = useRef(atts);
  attsRef.current = atts;
  const addFiles = async (files: File[]) => {
    if (!attach || files.length === 0) return;
    if (target || project) {
      setError(target ? "세션에 바로 보낼 때는 첨부를 붙일 수 없습니다" : "프로젝트에 시킬 때는 첨부를 붙일 수 없습니다");
      return;
    }
    const plan = planOttoAttach(files, attsRef.current);
    setError(plan.error);
    if (plan.take.length === 0) return;
    setReading(true);
    for (const f of plan.take) {
      try {
        const item = await loadAttach(f);
        setAtts((a) => [...a, item]);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
    setReading(false);
  };
  const fill = (t: string, to?: SendTarget | ProjectTarget) => {
    setText(t);
    setPick(null);
    if (to && (isProject(to) ? onSendProject : onSendTo)) {
      if (isProject(to)) setProject(to);
      else setTarget(to);
      setAtts([]);
      setError(null);
    }
    const el = ref.current;
    if (!el) return;
    el.focus();
    // 이미 초점이 있었으면 focus 이벤트가 안 온다 — 직접
    onFocus();
    // 커서는 글 끝에
    requestAnimationFrame(() => el.setSelectionRange(t.length, t.length));
  };
  handle.current = {
    fill,
    setProject: (p) => {
      if (!onSendProject) return;
      setProject(p);
      setAtts([]);
      setError(null);
      setPick(null);
      const el = ref.current;
      if (!el) return;
      el.focus();
      onFocus();
    },
  };
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const canHash = !!onSendProject && !!projects;
  const choices = pick?.kind === "@" && onSendTo ? matchSessions(sendableSessions(sessions), pick.query).slice(0, 8) : [];
  const projChoices = pick?.kind === "#" && canHash ? matchProjects(projects!, pick.query).slice(0, 8) : [];
  const listOpen = !!pick && (pick.kind === "@" ? !!onSendTo : canHash);
  const count = pick?.kind === "#" ? projChoices.length : choices.length;
  const at = Math.min(active, Math.max(0, count - 1));

  /** 글·커서가 바뀔 때: 커서 앞이 `@…`(세션)·`#…`(프로젝트)면 고르기를 연다(한글 조합 중에도 글은 그대로 두고 목록만 거른다) */
  const watch = (value: string, caret: number) => {
    const a = onSendTo ? atQuery(value, caret) : null;
    const h = !a && canHash ? hashQuery(value, caret) : null;
    const q = a ? { ...a, kind: "@" as const } : h ? { ...h, kind: "#" as const } : null;
    if (!q || q.query !== pickRef.current?.query || q.kind !== pickRef.current?.kind) setActive(0);
    setPick(q);
  };

  /** 고른 `@…`·`#…` 조각을 글에서 빼고 커서를 그 자리로 */
  const dropPicked = () => {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const next = pick ? dropAt(text, pick.start, Math.max(caret, pick.start + 1 + pick.query.length)) : { text, caret };
    setText(next.text);
    setPick(null);
    setError(null);
    if (el) {
      el.focus();
      requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
    }
  };

  const chooseProject = (p: ProjectTarget) => {
    setProject(p);
    setAtts([]);
    dropPicked();
  };

  const choose = (s: CcSession) => {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const next = pick ? dropAt(text, pick.start, Math.max(caret, pick.start + 1 + pick.query.length)) : { text, caret };
    setTarget({ host: s.host, sessionId: s.sessionId, name: sessionDisplayName(s) });
    setText(next.text);
    setPick(null);
    setError(null);
    if (el) {
      el.focus();
      requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
    }
  };

  const submit = async () => {
    const t = text.trim();
    if (disabled && onSteer && t && !sending && !reading) {
      onSteer(t);
      setText("");
      setError(null);
      return;
    }
    if ((!t && atts.length === 0) || disabled || sending || reading) return;
    setPick(null);
    if (project && onSendProject) {
      if (!t) return;
      if (atts.length) {
        setError("프로젝트에 시킬 때는 첨부를 붙일 수 없습니다 — 첨부를 빼거나 프로젝트를 지우세요");
        return;
      }
      // 세션 고르기·보내기는 받는 쪽(홈)이 — 취소·실패면 fill 로 글과 프로젝트를 돌려준다
      setText("");
      setError(null);
      setProject(null);
      onSendProject(project, t);
      return;
    }
    if (target && onSendTo) {
      if (!t) return;
      if (atts.length) {
        setError("세션에 바로 보낼 때는 첨부를 붙일 수 없습니다 — 첨부를 빼거나 보낼 세션을 지우세요");
        return;
      }
      setSending(true);
      setText("");
      setError(null);
      const err = await onSendTo(target, t).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
      setSending(false);
      if (err) {
        // 보내지 못했으면 글을 돌려준다(다시 고쳐 보내게)
        setText((now) => (now ? now : t));
        setError(err);
      } else setTarget(null);
      return;
    }
    onSend(t, atts.map((a) => a.send));
    setText("");
    setAtts([]);
    setError(null);
  };

  const sendButton = disabled && onSteer ? (
    <>
      <Button variant="secondary" icon="stop" title="멈추기" className="composer__btn" onClick={onStop} />
      <Button type="submit" variant="primary" icon="up" title="끼어들어 말하기" className="composer__btn" disabled={!text.trim()} />
    </>
  ) : disabled ? (
    <Button variant="secondary" icon="stop" title="멈추기" className="composer__btn" onClick={onStop} />
  ) : (
    <Button type="submit" variant="primary" icon="up" title={target ? `${target.name} 에 보내기` : project ? `${project.name} 프로젝트에 시키기` : "보내기"} className="composer__btn" disabled={(!text.trim() && atts.length === 0) || sending || reading} busy={sending || reading} />
  );

  return (
    <form
      className={`composer${home ? " composer--home" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onDragOver={attach ? (e) => e.dataTransfer.types.includes("Files") && e.preventDefault() : undefined}
      onDrop={
        attach
          ? (e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              void addFiles([...e.dataTransfer.files]);
            }
          : undefined
      }
    >
      {banner}
      {suggest && !text && !disabled && !target && !project && <Suggestions onPick={fill} onBriefing={onBriefing} className="mo-suggest--composer" />}
      {listOpen && pick?.kind === "#" && (
        <div className="composer__pick" role="listbox" id="composer-pick" aria-label="시킬 프로젝트">
          {projChoices.length === 0 ? (
            <p className="composer__pick-none">{pick.query ? `「${pick.query}」에 맞는 프로젝트가 없습니다` : "홈에 보이는 프로젝트가 없습니다"}</p>
          ) : (
            projChoices.map((p, i) => (
              <button
                key={p.key}
                type="button"
                role="option"
                id={`composer-pick-${i}`}
                aria-selected={i === at}
                className={`composer__opt${i === at ? " composer__opt--on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chooseProject(p)}
              >
                <Icon name="folder" size={15} />
                <span className="composer__opt-name">{p.name}</span>
                <span className="composer__opt-state">프로젝트</span>
              </button>
            ))
          )}
        </div>
      )}
      {listOpen && pick?.kind === "@" && (
        <div className="composer__pick" role="listbox" id="composer-pick" aria-label="보낼 Claude Code 세션">
          {choices.length === 0 ? (
            <p className="composer__pick-none">{pick!.query ? `「${pick!.query}」에 맞는 세션이 없습니다` : "보낼 수 있는 세션이 없습니다(살아 있고 herdr 안에서 도는 세션만)"}</p>
          ) : (
            choices.map((s, i) => (
              <button
                key={`${s.host}/${s.sessionId}`}
                type="button"
                role="option"
                id={`composer-pick-${i}`}
                aria-selected={i === at}
                className={`composer__opt${i === at ? " composer__opt--on" : ""}`}
                // 목록을 눌러도 입력칸 초점(키보드)을 지킨다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
              >
                <span className={`composer__opt-dot composer__opt-dot--${STATE[s.state].tone}`} aria-hidden="true" />
                <span className="composer__opt-name">{sessionDisplayName(s)}</span>
                <span className="composer__opt-state">{STATE[s.state].label}</span>
              </button>
            ))
          )}
        </div>
      )}
      {project && (
        <div className="composer__target composer__target--project">
          <Icon name="folder" size={15} />
          <span className="composer__target-name">{project.name} 프로젝트 — OTTO 가 세션을 고릅니다</span>
          <Button
            variant="ghost"
            size="sm"
            icon="x"
            title="프로젝트 지우기(OTTO 에게 말하기로)"
            className="composer__target-x"
            onClick={() => {
              setProject(null);
              setError(null);
              ref.current?.focus();
            }}
          />
        </div>
      )}
      {target && (
        <div className="composer__target">
          <Icon name="terminal" size={15} />
          <span className="composer__target-name">→ {target.name} 에 바로 보냄</span>
          <Button
            variant="ghost"
            size="sm"
            icon="x"
            title="보낼 세션 지우기(OTTO 에게 말하기로)"
            className="composer__target-x"
            onClick={() => {
              setTarget(null);
              setError(null);
              ref.current?.focus();
            }}
          />
        </div>
      )}
      {error && (
        <p className="composer__err" role="alert">
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      {atts.length > 0 && (
        <ul className="composer__atts" aria-label="붙인 파일">
          {atts.map((a) => (
            <li key={a.id} className={`composer__att${a.preview ? " composer__att--img" : ""}`}>
              {a.preview ? <img src={a.preview} alt="" /> : <span className="composer__att-ext">{a.send.kind === "pdf" ? "PDF" : extOf(a.send.name)}</span>}
              <span className="composer__att-name" title={a.send.name}>
                {middleEllipsis(a.send.name, 22)}
              </span>
              <span className="composer__att-size">{formatSize(a.bytes)}</span>
              <button type="button" className="composer__att-x" onClick={() => setAtts((xs) => xs.filter((x) => x.id !== a.id))} aria-label={`${a.send.name} 빼기`} title="빼기">
                <Icon name="x" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="composer__box">
        {attach && (
          <>
            <button type="button" className="composer__clip" onClick={() => fileRef.current?.click()} disabled={disabled} aria-label="파일 붙이기(사진, PDF, 글 파일)" title="파일 붙이기(사진, PDF, 글 파일) — 붙여넣기·끌어다 놓기도 됩니다">
              <Icon name="paperclip" size={18} />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                void addFiles(files);
              }}
            />
          </>
        )}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder ?? (target ? `${target.name} 에 보낼 글` : project ? `${project.name} 프로젝트에 시킬 글` : onSendTo ? (home ? (canHash ? "OTTO 에게 말하기 — 「@세션」·「#프로젝트」에 시키기" : "OTTO 에게 말하기 — 「@세션」으로 세션에 바로 보내기") : "OTTO 에게 말하기, @ 로 세션에 보내기") : "OTTO 에게 말하기")}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
            watch(e.target.value, e.target.selectionStart);
          }}
          // 고르기가 열려 있는 동안 커서를 옮기면 거름을 다시(닫힌 뒤엔 글을 고칠 때만 다시 연다 — Escape 로 닫은 것이 바로 안 열리게)
          onSelect={(e) => {
            const el = e.currentTarget;
            if (pickRef.current) watch(el.value, el.selectionStart);
          }}
          // 목록을 누르는 사이 초점이 잠깐 빠져도(터치) 고르기가 먼저 되게 조금 늦게 닫는다
          onBlur={() => setTimeout(() => document.activeElement !== ref.current && setPick(null), 200)}
          onFocus={onFocus}
          onPaste={
            attach
              ? (e) => {
                  const files = [...e.clipboardData.files];
                  if (!files.length) return;
                  e.preventDefault();
                  void addFiles(files);
                }
              : undefined
          }
          onKeyDown={(e) => {
            // 한글 조합 중(IME) 키는 글자 조합에 맡긴다 — 고르기·보내기 둘 다 안 함
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (listOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (count) setActive((at + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
                return;
              }
              if ((e.key === "Enter" || e.key === "Tab") && pick?.kind === "#" && projChoices[at]) {
                e.preventDefault();
                chooseProject(projChoices[at]!);
                return;
              }
              if ((e.key === "Enter" || e.key === "Tab") && pick?.kind === "@" && choices[at]) {
                e.preventDefault();
                choose(choices[at]!);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setPick(null);
                return;
              }
            }
            // 보낼 세션 알약은 빈 입력칸에서 Backspace 로도 지운다
            if (e.key === "Backspace" && (target || project) && !text) {
              e.preventDefault();
              setTarget(null);
              setProject(null);
              return;
            }
            // PC: Enter 전송, Shift+Enter 줄바꿈. 폰: Enter 는 줄바꿈(전송 버튼 사용).
            if (!coarse && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          aria-label="메시지"
          aria-autocomplete={onSendTo || canHash ? "list" : undefined}
          aria-expanded={onSendTo || canHash ? listOpen : undefined}
          aria-controls={listOpen ? "composer-pick" : undefined}
          aria-activedescendant={listOpen && count > at ? `composer-pick-${at}` : undefined}
        />
        {home && onSearch && keyLabel && !text && (
          <button type="button" className="composer__kbd" onClick={onSearch} title={`찾아 가기 (${keyLabel})`} aria-label={`찾아 가기 (${keyLabel})`} aria-haspopup="dialog">
            {keyLabel}
          </button>
        )}
        <DictateButton target={() => ref.current} />
        {sendButton}
      </div>
      {home ? (
        <div className="composer__chips" role="group" aria-label="빠른 부탁">
          {HERO_CHIPS.map((c) => (
            <button key={c.title} type="button" className="composer__chip" onClick={() => fill(c.text)} title={`입력칸에 「${c.text}」`}>
              {c.title}
            </button>
          ))}
        </div>
      ) : (
        <p className="composer__hint" aria-hidden="true">
          <Kbd>Enter</Kbd> 보내기, <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> 줄바꿈{onSendTo ? <>, <Kbd>@</Kbd> 세션에 보내기</> : null}
        </p>
      )}
    </form>
  );
}
