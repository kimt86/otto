// 들은 대화 카드 화면(research/2026-10-24-대화기록/계획.md 「1단계 계약」·시안 L — 시안/시안.html 모양대로).
//   상세(TalkCardPage): 종류별 기록 · 할 일·일정·나날로그 무리(고르기 + 무리 아래 보내기 단추) · 상대가 하기로 한 것(단추 없음) ·
//     회의록 저장 · 근거 문장 펴기 · 발(「치우기」). 줄을 누르면 고치기 시트(제목·날짜·시각·보낼 곳 / 나날로그는 글·종류 힌트).
//     카드가 없는 묶음(옛 정리 v1·짧은 대화)·옛 core(404)는 지금 대화 정리 상세(TalkInsightDetail) 그대로.
//   기록 화면(TalkRecord, #/heard/talks — 예전 #/now/talks): 종류 칩 · 처리 상태 칩(정리할 것·정리함) · 날짜별. 옛 core(404)면 지금 대화 정리 목록 그대로.
// 누르는 것이 승인(core 가 propose → 곧바로 approved, decided_by me → 실행). 화면은 보낸 뒤 core 가 준 카드로 바꾸고, talk.card_updated 때 새로 읽는다.
import { RefBubbles } from "./talk-refs.tsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, AuthError, NotFoundError, type CardItem, type GlanceTalk, type ItemEdit, type NanalogHint, type SendTarget, type TalkCard, type TalkKind } from "./api.ts";
import { talkHash } from "./nav.ts";
import { TALKS_HASH } from "./nav.ts";
import { TalkCard as OldTalkCard, TalkInsightDetail, TalksList } from "./insights-view.tsx";
import { TalkDayDetail } from "./talks-day.tsx";
import { BackButton } from "./tabbar.tsx";
import {
  byDay,
  byKind,
  cardCounts,
  cardWhen,
  dayGate,
  dayHead,
  editOf,
  footState,
  formOf,
  formReady,
  GROUP_TARGET,
  initialPicks,
  isLink,
  isNew,
  itemMeta,
  KIND,
  kindChips,
  kindOf,
  kstDay,
  mergePicks,
  NANALOG_HINTS,
  picked,
  refOf,
  refTime,
  sendLabel,
  sentText,
  sentToast,
  talkGate,
  TARGET,
  togglePick,
  type EditForm,
  type Group,
} from "./talks.ts";
import { Spinner } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";
import { Sheet } from "./ui/sheet.tsx";
import { toast } from "./ui/toast.tsx";
import { Dictate } from "./dictate-button.tsx";
import "./talks.css";

/** 기록 화면이 한 번에 받는 카드 수(처리 상태마다) */
const RECORD_LIMIT = 100;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ───────── 카드 ─────────

function KindBadge({ kind }: { kind: TalkKind }) {
  const k = KIND[kindOf(kind)];
  return (
    <span className="ui-badge tone-gray tk__kind">
      <Icon name={k.icon} size={14} />
      {k.name}
    </span>
  );
}

/** 접힌 카드: 종류 · 시각 / 제목 / 요약 두 줄 / 수 알약. href 가 있으면 링크(폰·기록), onOpen 이면 그 자리에서 펴기(PC 홈) */
export function TalkFolded({ card, now, onOpen, selected = false }: { card: TalkCard; now: number; onOpen?: () => void; selected?: boolean }) {
  const k = KIND[kindOf(card.kind)];
  const inner = (
    <>
      <span className="tk__top">
        <KindBadge kind={card.kind} />
        <span className="tk__when num">{cardWhen(card, now)}</span>
        <Icon name="chevronRight" size={18} className="tk__fold" />
      </span>
      <span className="tk__title">{card.title}</span>
      {card.summary && <span className="tk__sum">{card.summary}</span>}
      <span className="tk__counts">
        {cardCounts(card).map((c) => (
          <span key={c.key} className={`tk__cnt${c.tone === "done" ? " tk__cnt--done" : c.tone === "bad" ? " tk__cnt--bad" : ""}`}>
            {c.text}
          </span>
        ))}
      </span>
    </>
  );
  const cls = `tk tk__open${selected ? " tk--on" : ""}${card.dismissedAt ? " tk--dismissed" : ""}`;
  const label = `${k.long}, ${card.title}`;
  return onOpen ? (
    <button type="button" className={cls} aria-expanded={false} aria-label={label} onClick={onOpen}>
      {inner}
    </button>
  ) : (
    <a className={cls} href={talkHash(card.groupId)} aria-label={label} aria-current={selected ? "page" : undefined}>
      {inner}
    </a>
  );
}

interface SheetState {
  item: CardItem;
  group: Group;
  form: EditForm;
}

/** 편 카드. onCollapse 가 있으면 머리를 눌러 접는다(PC 홈) */
export function TalkOpenCard({ card, now, onCard, onError, onCollapse }: { card: TalkCard; now: number; onCard: (c: TalkCard) => void; onError: (e: unknown) => void; onCollapse?: () => void }) {
  const [picks, setPicks] = useState<Set<string>>(() => initialPicks(card));
  const prev = useRef<TalkCard>(card);
  useEffect(() => {
    if (prev.current === card) return;
    setPicks((p) => mergePicks(p, prev.current, card));
    prev.current = card;
  }, [card]);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [footBusy, setFootBusy] = useState(false);

  const send = async (items: { key: string; target: SendTarget; edit?: ItemEdit }[]) => {
    if (items.length === 0) return;
    setBusy(new Set(items.map((i) => i.key)));
    try {
      const r = await api.talkSend(card.groupId, items);
      onCard(r.card);
      const bad = r.results.filter((x) => !x.ok);
      const ok = items.filter((i) => r.results.some((x) => x.key === i.key && x.ok));
      if (bad.length) toast(`${bad.length}개를 못 보냈습니다`, { body: bad[0]?.message ?? "줄에 까닭이 있습니다", tone: "error", key: `talk-${card.groupId}` });
      else if (ok.length) toast(sentToast(ok.map((i) => i.target)), { tone: "success", key: `talk-${card.groupId}` });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast("못 보냈습니다", { body: errText(e), tone: "error", key: `talk-${card.groupId}` });
    } finally {
      setBusy(new Set());
    }
  };
  const sendGroup = (items: CardItem[], target: SendTarget) => void send(picked(items, picks).map((x) => ({ key: x.key, target })));
  const retry = (x: CardItem, group: Group | "minutes") => void send([{ key: x.key, target: x.target ?? (group === "minutes" ? "minutes" : GROUP_TARGET[group]) }]);
  const foot = async (what: "dismiss" | "undismiss") => {
    setFootBusy(true);
    try {
      const r = what === "dismiss" ? await api.talkDismiss(card.groupId) : await api.talkUndismiss(card.groupId);
      onCard(r.card);
      if (what === "dismiss") toast("「정리한 대화」로 옮겼습니다", { tone: "info", key: `talk-${card.groupId}` });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(what === "dismiss" ? "못 치웠습니다" : "못 되돌렸습니다", { body: errText(e), tone: "error" });
    } finally {
      setFootBusy(false);
    }
  };
  const fs = footState(card);
  const k = KIND[kindOf(card.kind)];
  const rowProps = { picks, busy, card, onPick: (key: string) => setPicks((p) => togglePick(p, key)), onRetry: retry };
  const edit = (item: CardItem, group: Group) => setSheet({ item, group, form: formOf(item, group) });

  const top = (
    <>
      <span className="tk__top">
        <KindBadge kind={card.kind} />
        <span className="tk__when num">{cardWhen(card, now)}</span>
        {onCollapse && <Icon name="chevronDown" size={18} className="tk__fold tk__fold--up" />}
      </span>
      <span className="tk__title">{card.title}</span>
      {card.summary && <span className="tk__sum">{card.summary}</span>}
    </>
  );
  const todosLeft = picked(card.todos, picks).length;
  const eventsLeft = picked(card.events, picks).length;
  const nlLeft = picked(card.nanalog, picks).length;
  return (
    <article className="tk tk--open" aria-label={`${k.long}, ${card.title}`}>
      {onCollapse ? (
        <button type="button" className="tk__open" aria-expanded={true} onClick={onCollapse} title="접기">
          {top}
        </button>
      ) : (
        <div className="tk__open">{top}</div>
      )}
      <div className="tk__body">
        {card.record.length > 0 && (
          <dl className="tk-facts">
            {card.record.map((r, i) => (
              <div key={i} className="tk-facts__row">
                <dt>{r.label}</dt>
                <dd>
                  {Array.isArray(r.value) ? (
                    <ul>
                      {r.value.map((v, j) => (
                        <li key={j}>{v}</li>
                      ))}
                    </ul>
                  ) : (
                    r.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}

        {card.todos.length > 0 && (
          <Grp icon="check" title="할 일" note="내 것만">
            <ul className="tk-items">
              {card.todos.map((x) => (
                <ItemRow key={x.key} x={x} group="todos" {...rowProps} onEdit={() => edit(x, "todos")} />
              ))}
            </ul>
            {card.todos.some(isNew) && (
              <div className="tk-acts">
                <Button size="sm" variant="primary" icon="check" disabled={todosLeft === 0 || busy.size > 0} busy={busy.size > 0 && card.todos.some((x) => busy.has(x.key))} onClick={() => sendGroup(card.todos, "tasks")}>
                  {sendLabel("tasks", todosLeft)}
                </Button>
                <Button size="sm" variant="secondary" icon="calendar" disabled={todosLeft === 0 || busy.size > 0} onClick={() => sendGroup(card.todos, "calendar")}>
                  {TARGET.calendar.put}
                </Button>
              </div>
            )}
          </Grp>
        )}

        {card.events.length > 0 && (
          <Grp icon="calendar" title="일정" note="날짜가 나온 것">
            <ul className="tk-items">
              {card.events.map((x) => (
                <ItemRow key={x.key} x={x} group="events" {...rowProps} onEdit={() => edit(x, "events")} />
              ))}
            </ul>
            {card.events.some(isNew) && (
              <div className="tk-acts">
                <Button size="sm" variant="primary" icon="calendar" disabled={eventsLeft === 0 || busy.size > 0} busy={busy.size > 0 && card.events.some((x) => busy.has(x.key))} onClick={() => sendGroup(card.events, "calendar")}>
                  {sendLabel("calendar", eventsLeft)}
                </Button>
              </div>
            )}
          </Grp>
        )}

        {card.theirs.length > 0 && (
          <Grp icon="handshake" title="상대가 하기로 한 것" note="기록만 — 할 일로 만들지 않음">
            <ul className="tk-theirs">
              {card.theirs.map((x, i) => (
                <li key={i}>
                  <span className="tk-theirs__who">{x.who}</span>
                  <span className="tk-theirs__t">{x.text}</span>
                </li>
              ))}
            </ul>
          </Grp>
        )}

        {card.nanalog.length > 0 && (
          <Grp icon="book" title="나날로그 재료" note={kindOf(card.kind) === "family" ? "일기 재료" : "일기·가계부·메모"}>
            <ul className="tk-items">
              {card.nanalog.map((x) => (
                <ItemRow key={x.key} x={x} group="nanalog" {...rowProps} onEdit={() => edit(x, "nanalog")} />
              ))}
            </ul>
            {card.nanalog.some(isNew) && (
              <div className="tk-acts">
                <Button size="sm" variant="primary" icon="book" disabled={nlLeft === 0 || busy.size > 0} busy={busy.size > 0 && card.nanalog.some((x) => busy.has(x.key))} onClick={() => sendGroup(card.nanalog, "nanalog")}>
                  {sendLabel("nanalog", nlLeft)}
                </Button>
                <span className="tk-acts__note">나날로그가 열릴 때 「모모에서 온 후보」로 뜹니다</span>
              </div>
            )}
          </Grp>
        )}

        {card.minutesDoc && <Minutes x={card.minutesDoc} busy={busy.has(card.minutesDoc.key)} disabled={busy.size > 0} onSave={() => void send([{ key: card.minutesDoc!.key, target: "minutes" }])} />}

        {card.refs.length > 0 && (
          <details className="tk-why">
            <summary>
              <Icon name="chat" size={16} />
              근거 문장 {card.refs.length}개
              <Icon name="chevronDown" size={16} className="tk-why__chev" />
            </summary>
            <RefBubbles refs={card.refs} />
            <p className="tk-why__src">받아쓴 글 그대로, 정리 글은 AI 가 쓴 것, 원문 전체는 G2 → 대화 아래 「받아쓴 원문」</p>
          </details>
        )}
      </div>
      <div className="tk__foot">
        {fs === "open" ? (
          <>
            <span className="tk__foot-note">안 누르면 7일 뒤 저절로 「정리한 대화」로</span>
            <Button size="sm" variant="ghost" icon="x" busy={footBusy} onClick={() => void foot("dismiss")}>
              치우기
            </Button>
          </>
        ) : fs === "dismissed" ? (
          <>
            <span className="tk__foot-note">치운 대화 — 「정리한 대화」에 있습니다</span>
            <Button size="sm" variant="ghost" icon="undo" busy={footBusy} onClick={() => void foot("undismiss")}>
              되돌리기
            </Button>
          </>
        ) : (
          <span className="tk__foot-note">다 처리한 대화 — 「정리한 대화」에 있습니다</span>
        )}
      </div>
      {sheet && (
        <ItemSheet
          s={sheet}
          card={card}
          onChange={(form) => setSheet({ ...sheet, form })}
          onClose={() => setSheet(null)}
          onSend={() => {
            const { item, group, form } = sheet;
            const e = editOf(item, group, form);
            setSheet(null);
            void send([{ key: item.key, target: group === "nanalog" ? "nanalog" : form.target, ...(e ? { edit: e } : {}) }]);
          }}
        />
      )}
    </article>
  );
}

function Grp({ icon, title, note, children }: { icon: "check" | "calendar" | "handshake" | "book" | "file"; title: string; note: string; children: ReactNode }) {
  return (
    <section className="tk-grp" aria-label={title}>
      <h4 className="tk-grp__h">
        <Icon name={icon} size={15} />
        {title} <span className="tk-grp__note">{note}</span>
      </h4>
      {children}
    </section>
  );
}

/** 할 일·일정·나날로그 한 줄: 아직(고르기 + 눌러 고치기) / 보내는 중 / 보냄 ✓ / 실패(까닭 + 다시 보내기) */
function ItemRow({
  x,
  group,
  picks,
  busy,
  card,
  onPick,
  onEdit,
  onRetry,
}: {
  x: CardItem;
  group: Group;
  picks: ReadonlySet<string>;
  busy: ReadonlySet<string>;
  card: TalkCard;
  onPick: (key: string) => void;
  onEdit: () => void;
  onRetry: (x: CardItem, group: Group) => void;
}) {
  const nl = group === "nanalog";
  const body = nl ? (
    <span className="tk-nl">
      <span className="ui-badge tone-gray tk-nl__hint">{x.kindHint ?? "메모"}</span>
      <span className="tk-nl__text">{x.text ?? x.title}</span>
    </span>
  ) : (
    <span className="tk-item__title">{x.title}</span>
  );
  const sending = x.status === "sending" || busy.has(x.key);
  if (sending)
    return (
      <li className="tk-item tk-item--sending">
        <span className="tk-item__state">
          <Spinner small label="보내는 중" />
        </span>
        <div className="tk-item__main">
          {body}
          <span className="tk-item__meta">보내는 중…</span>
        </div>
      </li>
    );
  if (x.status === "sent")
    return (
      <li className="tk-item tk-item--done">
        <span className="tk-item__state">
          <Icon name="checkCircle" size={20} />
        </span>
        <div className="tk-item__main">
          {body}
          <span className="tk-item__meta">
            <span className="tk-item__sent">{sentText(x, group)}</span>
            {isLink(x.result) ? (
              <a className="tk-item__link" href={x.result} target="_blank" rel="noreferrer">
                열기
                <Icon name="external" size={13} />
              </a>
            ) : (
              x.result && <span>{x.result}</span>
            )}
            {!nl && <span className="num">{itemMeta(x, group)}</span>}
          </span>
        </div>
      </li>
    );
  if (x.status === "failed")
    return (
      <li className="tk-item tk-item--fail">
        <span className="tk-item__state">
          <Icon name="alert" size={20} />
        </span>
        <div className="tk-item__main">
          {body}
          <span className="tk-item__meta">
            <span className="tk-item__fail">못 보냄</span>
            {x.message && <span className="tk-item__why">{x.message}</span>}
          </span>
          <span className="tk-item__retry">
            <Button size="sm" variant="secondary" icon="refresh" disabled={busy.size > 0} onClick={() => onRetry(x, group)}>
              다시 보내기
            </Button>
          </span>
        </div>
      </li>
    );
  const on = picks.has(x.key);
  const ref = refOf(card, x.refs);
  return (
    <li className={`tk-item${on ? "" : " tk-item--off"}`}>
      <button type="button" role="checkbox" aria-checked={on} className={`tk-pick${on ? " tk-pick--on" : ""}`} aria-label={`${on ? "고름" : "안 고름"}: ${nl ? (x.text ?? x.title) : x.title}`} title={on ? "눌러 빼기" : "눌러 고르기"} onClick={() => onPick(x.key)}>
        <span className="tk-pick__box">
          <Icon name="check" size={14} />
        </span>
      </button>
      <button type="button" className="tk-item__main" title={nl ? "눌러 글·종류 힌트 고치기" : "눌러 제목·날짜·시각·보낼 곳 고치기"} onClick={onEdit}>
        {body}
        <span className="tk-item__meta">
          {!nl && <span className="num">{itemMeta(x, group)}</span>}
          {x.estimated && <span className="tk-item__guess">날짜를 어림함{ref ? ` — ${refTime(ref.at)} 말에서` : ""}</span>}
          <span className="tk-item__edit">
            <Icon name="pencil" size={13} />
            고치기
          </span>
        </span>
      </button>
    </li>
  );
}

function Minutes({ x, busy, disabled, onSave }: { x: CardItem; busy: boolean; disabled: boolean; onSave: () => void }) {
  return (
    <Grp icon="file" title="회의록" note="Google 문서, 「모모 회의록」 폴더">
      {x.status === "sent" ? (
        <p className="tk-min tk-min--done">
          <Icon name="checkCircle" size={18} />
          <span className="tk-item__sent">{TARGET.minutes.done} ✓</span>
          {isLink(x.result) ? (
            <a className="tk-item__link" href={x.result} target="_blank" rel="noreferrer">
              문서 열기
              <Icon name="external" size={13} />
            </a>
          ) : (
            x.result && <span className="tk-acts__note">{x.result}</span>
          )}
        </p>
      ) : (
        <>
          {x.status === "failed" && (
            <p className="tk-min tk-min--fail">
              <Icon name="alert" size={18} />
              <span className="tk-item__fail">못 저장함</span>
              {x.message && <span className="tk-item__why">{x.message}</span>}
            </p>
          )}
          <div className="tk-acts">
            <Button size="sm" variant="primary" icon={x.status === "failed" ? "refresh" : "file"} busy={busy || x.status === "sending"} disabled={disabled} onClick={onSave}>
              {x.status === "failed" ? "다시 저장" : TARGET.minutes.put}
            </Button>
            <span className="tk-acts__note">주제·함께한 사람·요점·정한 것·할 일을 한 문서로</span>
          </div>
        </>
      )}
    </Grp>
  );
}

/** 보내기 전에 고치기(ui/sheet.tsx): 할 일·일정은 제목·날짜·시각·보낼 곳, 나날로그는 글·종류 힌트. 발 단추가 그 줄 하나를 바로 보낸다 */
function ItemSheet({ s, card, onChange, onClose, onSend }: { s: SheetState; card: TalkCard; onChange: (f: EditForm) => void; onClose: () => void; onSend: () => void }) {
  const { item, group, form } = s;
  const nl = group === "nanalog";
  const target: SendTarget = nl ? "nanalog" : form.target;
  const ref = refOf(card, item.refs);
  const set = (p: Partial<EditForm>) => onChange({ ...form, ...p });
  const ready = formReady(group, form);
  return (
    <Sheet
      open
      onClose={onClose}
      title="보내기 전에 고치기"
      subtitle={`${card.title}, ${nl ? "나날로그" : group === "todos" ? "할 일" : "일정"}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button variant="primary" icon={TARGET[target].icon} disabled={!ready} onClick={onSend}>
            {TARGET[target].put}
          </Button>
        </>
      }
    >
      {nl ? (
        <>
          <label className="mo-field">
            <span>보낼 글</span>
            <Dictate><textarea className="mo-input" value={form.text} maxLength={2000} onChange={(e) => set({ text: e.target.value })} /></Dictate>
          </label>
          <div className="mo-field">
            <span>종류 힌트</span>
            <div className="tsheet-seg tsheet-seg--3" role="group" aria-label="종류 힌트">
              {NANALOG_HINTS.map((h: NanalogHint) => (
                <button key={h} type="button" className="tsheet-seg__opt" aria-pressed={form.kindHint === h} onClick={() => set({ kindHint: h })}>
                  {h}
                </button>
              ))}
            </div>
            <p className="hint">나날로그 inbox 시트에 「대기」로 들어가고, 나날로그가 열릴 때 일기·가계부·메모 후보로 뜹니다.</p>
          </div>
        </>
      ) : (
        <>
          <label className="mo-field">
            <span>제목</span>
            <input className="mo-input" value={form.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <div className="tsheet-row">
            <label className="mo-field">
              <span>날짜</span>
              <input className="mo-input" type="date" value={form.due} onChange={(e) => set({ due: e.target.value })} />
            </label>
            <label className="mo-field">
              <span>시각</span>
              <input className="mo-input" type="time" value={form.time} onChange={(e) => set({ time: e.target.value })} />
            </label>
          </div>
          {item.estimated && <p className="hint tk-item__guess">날짜는 OTTO가 어림한 것입니다 — 한 번 봐 주세요.</p>}
          <div className="mo-field">
            <span>보낼 곳</span>
            <div className="tsheet-seg" role="group" aria-label="보낼 곳">
              {(["tasks", "calendar"] as const).map((t) => (
                <button key={t} type="button" className="tsheet-seg__opt" aria-pressed={form.target === t} onClick={() => set({ target: t })}>
                  <Icon name={TARGET[t].icon} size={16} />
                  {t === "tasks" ? "할 일" : "캘린더"}
                </button>
              ))}
            </div>
            <p className="hint">할 일 → Google 할 일 기본 목록(날짜는 기한), 캘린더 → 기본 캘린더(시각이 없으면 종일 일정)</p>
          </div>
        </>
      )}
      {ref && (
        <div className="ui-callout">
          <Icon name="chat" size={16} />
          <span className="ui-callout__text">
            <b className="num">{refTime(ref.at)}</b> 「{ref.text}」
          </span>
        </div>
      )}
    </Sheet>
  );
}

// ───────── 상세 #/heard/talks/<groupId> ─────────

/**
 * 카드 상세. 새 카드(하루 단위 계약 — diary 있음)는 편 카드 한 장(TalkDayDetail — 넓은 화면·폰 같다, 2026-11-12 리디자인 A ③).
 * diary 가 없는 카드(1단계 core)는 옛 편 카드, 카드가 없으면(옛 정리 v1·짧은 대화·옛 core 404) 지금 대화 정리 상세 그대로.
 */
export function TalkCardPage({
  id,
  now,
  talkKey,
  onBack,
  onError,
  onApprovalChange,
}: {
  id: number;
  now: number;
  talkKey: number;
  onBack: () => void;
  onError: (e: unknown) => void;
  onApprovalChange: () => void;
}) {
  const [st, setSt] = useState<{ card: TalkCard } | { old: true } | { error: string } | null>(talkGate.hidden ? { old: true } : null);
  useEffect(() => {
    if (talkGate.hidden) return setSt({ old: true });
    let live = true;
    api
      .talkCard(id)
      .then((r) => live && setSt({ card: r.card }))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof NotFoundError) setSt({ old: true });
        else if (e instanceof AuthError) onError(e);
        else setSt((old) => (old && "card" in old ? old : { error: errText(e) }));
      });
    return () => {
      live = false;
    };
  }, [id, talkKey, onError]);
  if (st && "old" in st) return <TalkInsightDetail id={id} now={now} onBack={onBack} onError={onError} onApprovalChange={onApprovalChange} />;
  if (st && "card" in st && st.card.diary) {
    return <TalkDayDetail card={st.card} onBack={onBack} />;
  }
  return (
    <>
      <header className="topbar topbar--session">
        <BackButton onBack={onBack} />
        <h1 className="topbar__title">들은 대화</h1>
        <span />
      </header>
      <div className="page tkp">
        <div className="nowv__column tkp__column">
          {!st && <Skeleton lines={4} height={28} label="대화 불러오는 중" />}
          {st && "error" in st && <p className="page__empty">못 불러왔습니다 — {st.error}</p>}
          {st && "card" in st && <TalkOpenCard card={st.card} now={now} onCard={(c) => setSt({ card: c })} onError={onError} />}
        </div>
      </div>
    </>
  );
}

// ───────── 기록 화면 #/heard/talks ─────────

/** 칩은 앱을 쓰는 동안 기억한다(상세에 갔다 와도 그대로) */
const recordFilters: { state: "open" | "done"; kind: TalkKind | "all" } = { state: "open", kind: "all" };

export function TalkRecord({ now, selected, bar, talkKey, onBack, onError }: { now: number; selected: number | null; bar: boolean; talkKey: number; onBack: () => void; onError: (e: unknown) => void }) {
  const [state, setState] = useState(recordFilters.state);
  const [kind, setKind] = useState(recordFilters.kind);
  const [data, setData] = useState<{ open: TalkCard[]; done: TalkCard[]; openCount: number } | "old" | null>(talkGate.hidden ? "old" : null);
  const [problem, setProblem] = useState<string | null>(null);
  const [plain, setPlain] = useState<GlanceTalk[] | null>(null);
  useEffect(() => {
    recordFilters.state = state;
    recordFilters.kind = kind;
  }, [state, kind]);
  useEffect(() => {
    if (talkGate.hidden) return setData("old");
    let live = true;
    Promise.all([api.talkCards("open", RECORD_LIMIT), api.talkCards("done", RECORD_LIMIT)])
      .then(([o, d]) => {
        if (!live) return;
        talkGate.ok();
        setData({ open: o.cards ?? [], done: d.cards ?? [], openCount: o.openCount ?? (o.cards ?? []).length });
        setProblem(null);
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof NotFoundError) {
          talkGate.notFound();
          setData("old");
        } else if (e instanceof AuthError) onError(e);
        else setProblem(errText(e));
      });
    return () => {
      live = false;
    };
  }, [talkKey, onError]);
  // 카드 없는 대화(옛 정리 v1·짧은 대화): 「정리함」·전체일 때만 — 지금 대화 정리 목록(최근 7일)에서 카드가 없는 것
  const wantPlain = data !== "old" && data !== null && state === "done" && kind === "all";
  useEffect(() => {
    if (!wantPlain) return;
    let live = true;
    api
      .insightTalks({})
      .then((r) => live && setPlain(r.talks))
      .catch(() => live && setPlain([]));
    return () => {
      live = false;
    };
  }, [wantPlain, talkKey]);

  if (data === "old") return <TalksList now={now} selected={selected} bar={bar} onBack={onBack} onError={onError} />;
  const cards = data ? (state === "open" ? data.open : data.done) : [];
  const shown = byKind(cards, kind);
  const ids = new Set(data ? [...data.open, ...data.done].map((c) => c.groupId) : []);
  const others = (plain ?? []).filter((t) => !ids.has(t.id) && t.state === "done");
  return (
    <>
      {bar && (
        <header className="topbar topbar--session">
          <BackButton onBack={onBack} />
          <h1 className="topbar__title">들은 대화</h1>
          <span />
        </header>
      )}
      <div className="page talks tks">
        <div className="nowv__column talks__column">
          <div className="tks-tools">
            <div className="ui-chips" role="group" aria-label="처리 상태">
              {(
                [
                  ["open", "정리할 것", data?.openCount ?? null],
                  ["done", "정리함", data ? data.done.length : null],
                ] as const
              ).map(([k, label, n]) => (
                <button key={k} type="button" className="ui-chip" aria-pressed={state === k} onClick={() => setState(k)}>
                  {label}
                  {n !== null && <span className="ui-chip__n">{n}</span>}
                </button>
              ))}
            </div>
            <div className="ui-chips" role="group" aria-label="종류">
              {kindChips(cards).map((c) => (
                <button key={c.kind} type="button" className="ui-chip" aria-pressed={kind === c.kind} onClick={() => setKind(c.kind)}>
                  {c.label}
                  <span className="ui-chip__n">{c.n}</span>
                </button>
              ))}
            </div>
          </div>
          {problem && <p className="page__empty">못 불러왔습니다 — {problem}</p>}
          {!data && !problem && <Skeleton lines={3} height={64} label="들은 대화 불러오는 중" />}
          {data && shown.length === 0 && <p className="page__empty">{state === "open" ? "정리할 대화가 없습니다." : "정리한 대화가 없습니다."}</p>}
          {byDay(shown).map((g) => (
            <section key={g.day} className="tks-day" aria-label={dayHead(g.day, now)}>
              <h2 className="tks-day__h">{dayHead(g.day, now)}</h2>
              <div className="tk-list">
                {g.cards.map((c) => (
                  <TalkFolded key={c.groupId} card={c} now={now} selected={selected === c.groupId} />
                ))}
              </div>
            </section>
          ))}
          {wantPlain && others.length > 0 && (
            <section className="tks-day" aria-label="카드 없는 대화">
              <h2 className="tks-day__h">카드 없는 대화, 옛 정리·짧은 대화(최근 7일)</h2>
              <div className="stack stack--tight">
                {others.map((t) => (
                  <OldTalkCard key={t.id} t={t} now={now} selected={selected === t.id} />
                ))}
              </div>
            </section>
          )}
          <a className="tks-all" href={TALKS_HASH}>
            <Icon name="search" size={16} />
            모든 대화 찾기 — 기간·찾기·원문
            <Icon name="chevronRight" size={14} />
          </a>
          <p className="tks-foot">TV·영상 소리, 60자 안 되는 짧은 조각, 버림 판단된 소리는 카드를 만들지 않습니다. 정리할 것은 끝난 지 7일이 지나면 저절로 「정리함」으로 갑니다(지우지 않음).</p>
        </div>
      </div>
    </>
  );
}
