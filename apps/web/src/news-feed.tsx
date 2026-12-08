// 소식(설정 안 「소식」 묶음 #/settings/news — U41b. 모모에서는 #/news 화면이었고 OTTO 는 설정 안으로 들어왔다):
//   위: 거르기(전체 · 보고 · 브리핑) · 「예전 대화도 보기」 · 「브리핑 받기」
//   맨 위: 기다리는 것이 있으면 가로 카드 2개까지 + 「더 보기」(누르면 줄마다 허용·거절하는 예전 「바로 해야 할 것」 목록, news-waiting.tsx)
//   카드: 출처(세션이 있으면 워크스페이스·세션 이름) · 종류 · 시각 · 제목 한 줄 · 요점(본문 앞 목록 3줄 또는 첫 문단) · 「이걸로 대화」·「세션 열기」·펼치기
//   날짜 구분(오늘 · 어제 · 날짜), 최근 것부터. 소식 줄에서 OTTO가 올린 승인 카드는 「전체」에 그 시각 자리로.
// 계산은 news-feed.ts. 「예전 대화도 보기」를 켜면 2026-10-27 전 기본 대화에서 나눈 말까지 예전 대화 줄기(Conversation)로 본다.
import { useContext, useState } from "react";
import { sessionDisplayName } from "@otto/shared/workspace";
import type { Approval, CcSession, Message } from "./api.ts";
import { ApprovalCard } from "./approvals.tsx";
import { actParts, approvalCardHash, trustRow } from "./cc-screen/approval-parts.ts";
import { Conversation, dayLabel, OttoMessage } from "./otto-chat.tsx";
import { actionItems, feedGroups, isBriefing, NEWS_FILTERS, newsCard, newsTime, sourceOf, type ActItem, type NewsFilter } from "./news-feed.ts";
import { NewsWaiting } from "./news-waiting.tsx";
import { SessionLabel, sessionHash, sessionKey, SessionsContext } from "./sessions.tsx";
import { Badge, Banner, Button, Empty, Icon, LinkButton, type IconName } from "./ui/index.ts";
import "./otto-screens.css";

export function NewsFeed({
  messages,
  approvals,
  pending,
  now,
  hasMore,
  loadingOlder,
  onOlder,
  loaded,
  reporting,
  googleBroken,
  agentMissing,
  canBrief,
  onBriefing,
  onContinue,
  onApprovalChange,
  onPendingChange,
}: {
  /** 소식 줄(예전 기본 대화)의 메시지 전부 — 보고·브리핑만 카드로, 「예전 대화도 보기」면 전부 */
  messages: Message[];
  /** 소식 줄의 승인 카드 */
  approvals: Approval[];
  /** 기다리는 승인 전부(맨 위 가로 카드) */
  pending: Approval[];
  now: number;
  hasMore: boolean;
  loadingOlder: boolean;
  onOlder: () => void;
  loaded: boolean;
  /** OTTO가 보고를 쓰는 중 */
  reporting: boolean;
  googleBroken: boolean;
  agentMissing: boolean;
  /** 브리핑 받기를 쓸 수 있나(옛 core 면 못 누름) */
  canBrief: boolean;
  onBriefing: () => void;
  /** 「이걸로 대화」 */
  onContinue: (m: Message) => void;
  /** 소식 줄 승인 카드가 바뀜 */
  onApprovalChange: (a: Approval) => void;
  /** 맨 위 「바로 해야 할 것」에서 허용·거절함(기다리는 승인 다시 읽기) */
  onPendingChange: () => void;
}) {
  const [filter, setFilter] = useState<NewsFilter>("all");
  const [old, setOld] = useState(false);
  const sessions = useContext(SessionsContext);
  const groups = feedGroups(messages, approvals, filter);
  const threadId = messages[0]?.threadId ?? null;

  const bar = (
    <div className="news__bar">
      <div className="news__filters" role="group" aria-label="거르기">
        {NEWS_FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`news__filter${!old && filter === f.id ? " news__filter--on" : ""}`}
            aria-pressed={!old && filter === f.id}
            onClick={() => {
              setOld(false);
              setFilter(f.id);
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      <span className="news__bar-end">
        <Button size="sm" variant="ghost" icon={old ? "eyeOff" : "eye"} aria-pressed={old} onClick={() => setOld((v) => !v)} title="2026-10-27 전 기본 대화에서 나눈 말까지 대화 줄기로 보기">
          {old ? "소식만 보기" : "예전 대화도 보기"}
        </Button>
        <Button size="sm" variant="secondary" icon="sun" onClick={onBriefing} disabled={!canBrief}>
          브리핑 받기
        </Button>
      </span>
    </div>
  );

  if (old)
    return (
      <div className="news">
        {bar}
        <Conversation
          messages={messages}
          approvals={approvals}
          hasMore={hasMore}
          loadingOlder={loadingOlder}
          onOlder={onOlder}
          olderLabel="이전 소식 더 보기"
          emptyText="아직 아무것도 없습니다."
          onContinue={onContinue}
          onApprovalChange={onApprovalChange}
          draft={null}
          reporting={reporting}
          loaded={loaded}
          googleBroken={googleBroken}
          agentMissing={agentMissing}
        />
      </div>
    );

  return (
    <div className="news">
      {bar}
      <div className="news__scroll">
        <div className="news__col">
          {agentMissing && (
            <Banner tone="red" className="mo-chat__banner">
              구독 토큰이 설정되지 않아 OTTO가 답할 수 없습니다. 맥북에서 토큰을 넣고 core 를 다시 시작하세요.
            </Banner>
          )}
          <WaitingCards pending={pending} sessions={sessions} now={now} threadId={threadId} onChange={onPendingChange} />
          {reporting && (
            <p className="thinking news__reporting" aria-live="polite">
              <span className="thinking__dot" aria-hidden="true" />
              OTTO가 보고를 쓰는 중
            </p>
          )}
          {!loaded && groups.length === 0 ? (
            <div className="news__loading" role="status" aria-label="소식 불러오는 중">
              <span className="ui-skeleton news__skel" />
              <span className="ui-skeleton news__skel" />
            </div>
          ) : groups.length === 0 ? (
            <Empty icon="megaphone" title={filter === "briefing" ? "아직 브리핑이 없습니다" : "아직 소식이 없습니다"}>
              OTTO가 맡긴 세션이 끝나거나 막히면, 그리고 아침 브리핑이 여기에 올라옵니다.
            </Empty>
          ) : (
            groups.map((g) => (
              <section key={g.day} className="news__day" aria-label={dayLabel(`${g.day}T12:00:00+09:00`, now)}>
                <h2 className="news__dayname">{dayLabel(`${g.day}T12:00:00+09:00`, now)}</h2>
                {g.items.map((it) =>
                  it.kind === "approval" ? (
                    <ApprovalCard key={it.a.id} approval={it.a} onChange={onApprovalChange} />
                  ) : (
                    <NewsCard key={it.m.id} m={it.m} now={now} sessions={sessions} googleBroken={googleBroken} onContinue={onContinue} />
                  ),
                )}
              </section>
            ))
          )}
          {hasMore && (
            <Button variant="ghost" size="sm" icon="chevronDown" className="older" onClick={onOlder} busy={loadingOlder}>
              이전 소식 더 보기
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** 보고·브리핑 카드 하나 */
export function NewsCard({ m, now, sessions, googleBroken = false, onContinue }: { m: Message; now: number; sessions: CcSession[]; googleBroken?: boolean; onContinue: (m: Message) => void }) {
  const [open, setOpen] = useState(false);
  const brief = isBriefing(m);
  const src = sourceOf(m);
  const session = src ? sessions.find((s) => s.host === src.host && s.sessionId === src.sessionId) : undefined;
  const card = newsCard(m);
  const bodyId = `news-body-${m.id}`;
  return (
    <article className={`news-card${brief ? " news-card--brief" : ""}${m.status === "error" ? " news-card--error" : ""}`} aria-label={card.title} data-message-id={m.id}>
      <div className="news-card__meta">
        {brief ? (
          <Badge tone="amber" icon="sun" className="news-card__kind">
            브리핑
          </Badge>
        ) : (
          <>
            <span className="news-card__src" title={src ? `${src.host}, ${src.sessionId}` : "OTTO"}>
              {session ? <SessionLabel s={session} /> : src ? <span className="news-card__src-id">Claude Code 세션 {src.sessionId.slice(0, 8)}</span> : "OTTO"}
            </span>
            <span className="news-card__kindtext">보고</span>
          </>
        )}
        <time className="news-card__time num" dateTime={m.createdAt} title={new Date(m.createdAt).toLocaleString("ko-KR")}>
          {newsTime(m.createdAt, now)}
        </time>
      </div>
      <h3 className="news-card__title">{card.title}</h3>
      {!open &&
        card.points.length > 0 &&
        (card.list ? (
          <ul className="news-card__points">
            {card.points.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        ) : (
          <p className="news-card__para">{card.points[0]}</p>
        ))}
      {open && (
        <div className="news-card__body" id={bodyId}>
          <OttoMessage m={m} googleBroken={googleBroken} badge={false} />
        </div>
      )}
      <div className="news-card__acts">
        {m.status === "complete" && (
          <Button size="sm" variant="ghost" icon="chat" onClick={() => onContinue(m)} title="이 소식을 붙인 새 대화를 열어 이어 말하기">
            이걸로 대화
          </Button>
        )}
        {src && (
          <LinkButton size="sm" variant="ghost" icon="terminal" href={sessionHash(src)} title={session ? `${sessionDisplayName(session)} 세션 화면` : "그 세션 화면"}>
            세션 열기
          </LinkButton>
        )}
        <Button size="sm" variant="ghost" icon={open ? "chevronUp" : "chevronDown"} aria-expanded={open} aria-controls={open ? bodyId : undefined} className="news-card__more" onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : "펼치기"}
        </Button>
      </div>
    </article>
  );
}

/** 가로 카드에 보일 칸 수(넘으면 「더 보기」) */
const WAIT_CARDS = 2;

const WAIT_KIND: Record<string, { icon: IconName; tone: "amber" | "red" | "accent" }> = {
  권한: { icon: "shield", tone: "amber" },
  "주의 권한": { icon: "alert", tone: "red" },
  질문: { icon: "question", tone: "amber" },
  승인: { icon: "check", tone: "accent" },
  "응답 필요": { icon: "sessions", tone: "amber" },
};

/** 가로 카드 한 칸의 글·갈 곳. 갈 곳이 없으면(소식 줄의 OTTO 승인 등) null — 누르면 아래 목록을 편다 */
export function waitCard(it: ActItem, bySession: Map<string, CcSession>, threadId: string | null): { kind: string; title: string; sub: string; href: string | null } {
  if (it.kind === "session") return { kind: "응답 필요", title: it.s.lastMessage?.replace(/\s+/g, " ").slice(0, 80) || "응답을 기다림", sub: `${sessionDisplayName(it.s)}, 응답 필요`, href: sessionHash(it.s) };
  const a = it.a;
  const trust = trustRow(a);
  if (trust) return { kind: "승인", title: `신뢰 질문, ${trust.folder}`, sub: trust.warn ? `경고 ${trust.warn}` : "새 세션 폴더", href: approvalCardHash(a.id) };
  const parts = actParts(a);
  const p = a.payload as { host?: string; sessionId?: string; questions?: { question: string }[] } | undefined;
  const session = p?.host && p.sessionId ? bySession.get(`${p.host}/${p.sessionId}`) : undefined;
  const who = session ? sessionDisplayName(session) : parts.who;
  const kind = parts.danger ? "주의 권한" : parts.kind;
  const title = parts.kind === "질문" ? (p?.questions?.[0]?.question ?? parts.text) : parts.text;
  const href = p?.host && p.sessionId ? sessionHash({ host: p.host, sessionId: p.sessionId }) : null;
  return { kind, title, sub: a.source === "cc" ? `${who ? `${who}, ` : ""}${parts.kind}` : "OTTO 승인", href };
}

function WaitingCards({ pending, sessions, now, threadId, onChange }: { pending: Approval[]; sessions: CcSession[]; now: number; threadId: string | null; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const acts = actionItems(pending, sessions);
  if (acts.length === 0) return null;
  const bySession = new Map(sessions.map((s) => [sessionKey(s), s]));
  const more = acts.length - WAIT_CARDS;
  return (
    <section className="news-wait2" aria-label={`바로 해야 할 것 ${acts.length}`}>
      <div className="news-wait2__row">
        {acts.slice(0, WAIT_CARDS).map((it) => {
          const c = waitCard(it, bySession, threadId);
          const k = WAIT_KIND[c.kind] ?? WAIT_KIND["승인"]!;
          const inner = (
            <>
              <span className={`news-wait2__icon tone-${k.tone}`} aria-hidden="true">
                <Icon name={k.icon} size={15} />
              </span>
              <span className="news-wait2__text">
                <span className="news-wait2__title">{c.title}</span>
                <span className="news-wait2__sub">{c.sub}</span>
              </span>
            </>
          );
          const key = it.kind === "approval" ? `a${it.a.id}` : `s${sessionKey(it.s)}`;
          return c.href ? (
            <a key={key} className={`news-wait2__card news-wait2__card--${k.tone}`} href={c.href}>
              {inner}
            </a>
          ) : (
            <button key={key} type="button" className={`news-wait2__card news-wait2__card--${k.tone}`} aria-expanded={open} onClick={() => setOpen(true)}>
              {inner}
            </button>
          );
        })}
        <button type="button" className="news-wait2__more" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "접기" : more > 0 ? `더 보기 +${more}` : "자세히"}
        </button>
      </div>
      {open && <NewsWaiting pending={pending} sessions={sessions} now={now} onApprovalChange={onChange} />}
    </section>
  );
}
