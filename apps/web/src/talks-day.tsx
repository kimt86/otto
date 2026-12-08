// 들은 것(#/heard/talks — 2026-11-12 리디자인 A ③, research/2026-11-12-리디자인-A/기준.md R11. 처음 2026-10-26 하루 단위 「들은 대화」).
//   첫 화면(TalkDayView, #/heard/talks · #/heard/talks/day/<날짜>): 홈과 같은 틀 — 안경 상태 한 줄 · 첫 문장 · 날짜별로 대화 하나가 한 줄 · 날짜 고르기(시트) ·
//     아래 작은 줄 링크(힌트 · 소리·장소 · 목소리 · 기기 · 받아쓴 원문). 예전 왼쪽 날짜 목록·종류 칩·카드 펴기는 없앴다.
//   상세(TalkDayDetail, #/heard/talks/<groupId> — 넓은 화면·폰 같다): 편 카드 = 요약 · 기록 칸(글만) · 안경에 띄운 힌트 · 근거 문장.
//     할 일·일정·회의록 단추와 줄, 처리 상태 칩, 「치우기」는 없다(사용자 Q1 「아니」). 나날로그 보내기는 10-28 없앴다(모모가 매일 06시 초안 — 기록 공간).
//   섞임(U8): days 가 404(옛 core)면 onOld → App 이 예전 카드 목록(TalkRecord)으로 조용히 물러난다. 오류 화면 없음.
import { RefBubbles } from "./talk-refs.tsx";
import { PhoneMicButton } from "./phone-mic-button.tsx";
import { useEffect, useState } from "react";
import { api, AuthError, NotFoundError, type TalkCard, type TalkDay, type TalkDayData, type TalkHint, type TalkKind, type Today } from "./api.ts";
import { sayText } from "./talk-lines.ts";
import { G2_SECTIONS, HEARD_HASH, talkDayHash, TALKS_HASH } from "./nav.ts";
import { BackButton } from "./tabbar.tsx";
import {
  cardSpan,
  dayGate,
  dayRel,
  dayShort,
  dayTitle,
  hintTime,
  HINTS_SHOWN,
  KIND,
  kindCounts,
  kindDots,
  kindOf,
  kindSummary,
  kstDay,
  sceneOf,
  TALK_DAYS_SHOWN,
  talkLines,
  talksSay,
  type TalkLine,
} from "./talks.ts";
import { g2StateText } from "./talk-lines.ts";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";
import { Sheet } from "./ui/sheet.tsx";
import { LiveNowLink } from "./g2-live-link.tsx";
import "./heard-home.css";
// 모모 main.tsx 순서 그대로 talks.css 다음 talks-day.css(하루 화면도 .tk… 규칙을 쓰고 talks-day.css 가 일부를 덮는다)
import "./talks.css";
import "./talks-day.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** 날짜 목록이 받는 날 수(보관 30일) */
const DAYS_LIMIT = 30;
export const dayHash = talkDayHash;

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

export function KindDot({ kind }: { kind: TalkKind }) {
  return <span className={`kdot k-${kindOf(kind)}`} aria-hidden="true" />;
}

/** 머리 오른쪽 표시: 힌트 수 */
function Marks({ card }: { card: TalkCard }) {
  const n = card.hints?.length ?? 0;
  return (
    <span className="tk__marks">
      {n > 0 && (
        <span className="tk__hints" aria-label={`안경 힌트 ${n}개`} title={`안경에 띄운 힌트 ${n}개`}>
          <Icon name="bulb" size={15} />
          {n}
        </span>
      )}
    </span>
  );
}

function Top({ card }: { card: TalkCard }) {
  return (
    <>
      <span className="tk__top">
        <KindBadge kind={card.kind} />
        <span className="tk__when num">{cardSpan(card)}</span>
        <Marks card={card} />
      </span>
      <span className="tk__title">{card.title}</span>
      {card.scene && (
        <span className="tk__scene">
          <Icon name="pin" size={14} />
          {card.scene}
        </span>
      )}
      {card.summary && <span className="tk__sum">{card.summary}</span>}
    </>
  );
}

/** 대화 하나의 편 카드(상세 화면): 머리(종류·시각·제목·상황·요약) · 기록 칸(글만) · 안경에 띄운 힌트 · 근거 문장 */
export function TalkDayCard({ card }: { card: TalkCard }) {
  const label = `${KIND[kindOf(card.kind)].long}, ${card.title}`;
  const hints = card.hints ?? [];
  return (
    <article className="tk tk--open" aria-label={label} id={`talk-${card.groupId}`}>
      <div className="tk__open">
        <Top card={card} />
      </div>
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
        {hints.length > 0 && <Hints hints={hints} />}
        {card.refs.length > 0 && (
          <details className="tk-why">
            <summary>
              <Icon name="chat" size={16} />
              근거 문장 {card.refs.length}개
              <Icon name="chevronDown" size={16} className="tk-why__chev" />
            </summary>
            <RefBubbles refs={card.refs} />
            <p className="tk-why__src">받아쓴 글 그대로, 정리 글은 AI 가 쓴 것, 원문 전체는 들은 것 첫 화면 아래 「받아쓴 원문」</p>
          </details>
        )}
      </div>
    </article>
  );
}

/** 안경에 띄운 힌트: 시각 · 장면 · 안경에 뜬 글(궁금증은 물음 문장 아래 띄운 답). 길면 처음 몇 개 + 「N개 더」 */
function Hints({ hints }: { hints: TalkHint[] }) {
  const [all, setAll] = useState(false);
  const shown = all || hints.length <= HINTS_SHOWN + 1 ? hints : hints.slice(0, HINTS_SHOWN);
  const more = hints.length - shown.length;
  return (
    <section className="tk-grp" aria-label="안경에 띄운 힌트">
      <h4 className="tk-grp__h">
        <Icon name="glasses" size={15} />
        안경에 띄운 힌트 <span className="tk-grp__note">{hints.length}개, 띄운 시각 순</span>
      </h4>
      <ul className="tk-hints">
        {shown.map((h) => {
          const s = sceneOf(h.scene);
          const curious = h.scene === "curious";
          const glass = curious ? [h.body ?? h.title] : [h.title, ...(h.body ? [h.body] : [])];
          return (
            <li key={h.id} className="tk-hint">
              <time className="tk-hint__at num" dateTime={h.shownAt ?? h.saidAt}>
                {hintTime(h)}
              </time>
              <div className="tk-hint__main">
                <span className="ui-badge tone-muted tk-hint__scene">
                  <Icon name={s.icon} size={13} />
                  {s.name}
                </span>
                {curious && h.body && <span className="tk-hint__said">「{h.title}」</span>}
                <p className="tk-hint__glass">
                  {glass.map((g, i) => (
                    <span key={i}>{g}</span>
                  ))}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <button type="button" className="tk-hints__more" onClick={() => setAll(true)}>
          <Icon name="chevronDown" size={16} />
          {more}개 더
        </button>
      )}
    </section>
  );
}

// ───────── 날짜 목록 ─────────

function DayList({ days, selected, now, onPick }: { days: TalkDay[]; selected: string | null; now: number; onPick?: () => void }) {
  return (
    <ul className="tkd-days">
      {days.map((d) => {
        const rel = dayRel(d.date, now);
        const sum = kindSummary(d.kinds).join(", ");
        return (
          <li key={d.date}>
            <a className="tkd-day" href={dayHash(d.date)} aria-current={d.date === selected ? "date" : undefined} onClick={onPick}>
              <span className="tkd-day__t">
                {dayTitle(d.date)}
                {rel && <span className="tkd-day__rel">{rel}</span>}
              </span>
              <span className="tkd-day__n num">{d.count}개</span>
              <span className="tkd-day__dots" role="img" aria-label={sum || "종류 없음"}>
                {kindDots(d.kinds).map((k, i) => (
                  <KindDot key={i} kind={k} />
                ))}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function Legend() {
  return (
    <p className="tkd-legend">
      {(["meeting", "work", "call", "errand", "family", "other"] as const).map((k) => (
        <span key={k}>
          <KindDot kind={k} />
          {KIND[k].name}
        </span>
      ))}
    </p>
  );
}

// ───────── 첫 화면 ─────────

/** 맨 위 작은 줄: 「안경 듣는 중 · 배터리 82%」(/api/today g2 — 지금 가진 값만). 아직 못 읽었으면(undefined) 「안경 …」 */
export function glassesLine(g2: Today["g2"] | undefined): string {
  if (g2 === undefined) return "안경 …";
  return `안경 ${g2StateText(g2)}${g2?.battery !== null && g2?.battery !== undefined ? `, 배터리 ${g2.battery}%` : ""}`;
}

/** 대화 한 줄: 시각 · 길이 · 종류 딱지 · 제목 — 한 줄 정리 · › (누르면 대화 상세) */
export function TalkLineRow({ row }: { row: TalkLine }) {
  return (
    <a className="hr tkl" href={row.href} aria-label={`${row.at} ${row.kindName}, ${row.title}`} title={row.summary || row.title}>
      <span className="tkl__when">
        <b className="num">{row.at}</b>
        <span className="num">{row.took}</span>
      </span>
      <span className="tkl__text">
        <span className={`tkl__kind k-${row.kind}`}>{row.kindName}</span>
        <b>{row.title}</b>
        {row.summary && <span className="tkl__sum"> — {row.summary}</span>}
      </span>
      {row.hints > 0 && (
        <em className="hr__end tkl__hints" title={`안경에 띄운 힌트 ${row.hints}개`}>
          <Icon name="bulb" size={14} />
          <span className="num">{row.hints}</span>
        </em>
      )}
      <Icon name="chevronRight" size={18} className="tkl__go" />
    </a>
  );
}

/** 첫 화면 맨 아래 작은 줄 링크 — 예전 왼쪽 목록·폰 칸 막대(힌트 · 소리·장소 · 목소리 · 기기)와 받아쓴 원문으로 가는 길 */
export const TALK_FOOT_LINKS = [...G2_SECTIONS.filter((x) => x.id !== "talks").map((x) => ({ label: x.label, hash: x.hash })), { label: "받아쓴 원문", hash: `${TALKS_HASH}/raw` }];

/**
 * 들은 것 첫 화면 #/heard/talks(2026-11-12 리디자인 A ③ R11 — 홈과 같은 틀): 맨 위 안경 상태 한 줄 · 첫 문장(오늘 들은 대화 수 — talks.ts talksSay) ·
 * 날짜별로 대화 하나가 한 줄(오늘 또는 가장 최근 날 + 그 앞 날, 「앞 날 더 보기」로 하루씩) · 「날짜 고르기」 · 아래 작은 줄 링크.
 * #/heard/talks/day/<날짜> 는 그날만(첫 문장도 그날 것) + 앞날·다음 날 링크. 종류 칩·왼쪽 날짜 목록·그 자리에서 펴기는 없앴다 — 줄을 누르면 대화 상세.
 * 섞임(U8): days 가 404(옛 core)면 onOld → App 이 예전 카드 목록(TalkRecord)으로 조용히 물러난다.
 */
export function TalkDayView({
  date: wanted,
  now,
  talkKey,
  g2,
  onError,
  onOld,
}: {
  /** 주소의 날(없으면 첫 화면 — 오늘 또는 가장 최근 날부터) */
  date: string | null;
  now: number;
  talkKey: number;
  /** /api/today 의 안경 상태(App 이 읽어 둔 것). 아직 없으면 undefined */
  g2?: Today["g2"] | undefined;
  onError: (e: unknown) => void;
  /** days 가 404(옛 core) — App 이 예전 카드 목록으로 물러난다 */
  onOld: () => void;
}) {
  const [days, setDays] = useState<TalkDay[] | null>(null);
  /** 날짜 → 그날 카드 */
  const [data, setData] = useState<Record<string, TalkDayData>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState(TALK_DAYS_SHOWN);
  const [sheet, setSheet] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .talkDays(DAYS_LIMIT)
      .then((r) => {
        if (!live) return;
        dayGate.ok();
        setDays(Array.isArray(r.days) ? r.days : []);
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof NotFoundError) {
          dayGate.notFound();
          onOld();
        } else if (e instanceof AuthError) onError(e);
        else setProblem(errText(e));
      });
    return () => {
      live = false;
    };
  }, [talkKey, onError, onOld]);

  // 보일 날: 주소의 날 하나, 아니면 대화가 있는 날 앞에서부터 shown 개
  const dates = wanted ? [wanted] : (days ?? []).slice(0, shown).map((d) => d.date);
  const datesKey = dates.join(",");
  useEffect(() => {
    let live = true;
    for (const d of datesKey ? datesKey.split(",") : [])
      api
        .talkDay(d)
        .then((r) => {
          if (!live) return;
          setData((m) => ({ ...m, [d]: { date: r.date ?? d, cards: Array.isArray(r.cards) ? r.cards : [], prev: r.prev ?? null, next: r.next ?? null } }));
          setProblem(null);
        })
        .catch((e: unknown) => {
          if (!live) return;
          if (e instanceof NotFoundError) {
            dayGate.notFound();
            onOld();
          } else if (e instanceof AuthError) onError(e);
          else setProblem(errText(e));
        });
    return () => {
      live = false;
    };
  }, [datesKey, talkKey, onError, onOld]);

  const today = kstDay(now);
  const one = wanted ? (data[wanted] ?? null) : null;
  const todayDay = days?.find((d) => d.date === today);
  // 첫 문장: 첫 화면은 오늘 것(날짜 목록의 수), 날짜 화면은 그날 카드로 센다
  const say = wanted ? (one ? talksSay({ date: wanted, rel: dayRel(wanted, now), count: one.cards.length, kinds: kindCounts(one.cards) }) : null) : days ? talksSay({ date: today, rel: "오늘", count: todayDay?.count ?? 0, kinds: todayDay?.kinds ?? {} }) : null;
  const none = !wanted && days !== null && days.length === 0;
  const more = !wanted && days !== null && days.length > shown;

  return (
    <>
      <div className="sp tkl-page">
        <div className="home__col">
          <p className="home__date">
            <a className="tkl-glass" href={`${HEARD_HASH}/device`} title="기기 — 안경 연결·배터리·실시간 자막">
              <i className={`home__g2dot${g2 && g2.state !== "off" ? " home__g2dot--on" : ""}`} aria-hidden="true" />
              {glassesLine(g2)}
            </a>
          </p>
          {say ? (
            <h1 className="home__say" aria-label={sayText(say)}>
              {say.map((p, i) => (p.tone ? <em key={i} className={`home__num home__num--${p.tone}`}>{p.text}</em> : <span key={i}>{p.text}</span>))}
            </h1>
          ) : (
            !problem && <Skeleton lines={1} height={44} label="들은 대화 불러오는 중" />
          )}
          {/* 안경에서 소리가 들어오는 동안: 지금 듣는 중 — 실시간 보기(2026-11-12) */}
          {!wanted && <LiveNowLink g2={g2} />}
          {/* 안경 없이 이 기기 마이크로 듣기(2026-11-14) */}
          {!wanted && <PhoneMicButton />}
          {problem && <p className="page__empty">못 불러왔습니다 — {problem}</p>}
          {none && <p className="hsec__note">안경으로 들은 대화는 끝나면 저절로 정리되어 여기에 날짜별로 쌓입니다.</p>}

          {dates.map((d) => {
            const day = data[d];
            const rel = dayRel(d, now);
            const rows = day ? talkLines(day.cards) : null;
            return (
              <section key={d} className="hsec hband tkl-day" aria-label={`${rel ? `${rel}, ` : ""}${dayTitle(d)}`}>
                <h2 className="hsec__label hband__head tkl-day__h">
                  {rel && <span className="tkl-day__rel">{rel},</span>}
                  {dayTitle(d)}
                  {/* 오늘 개수는 첫 문장이 말한다 — 띠 머리에는 지난 날만(12-04) */}
                  {rows && rows.length > 0 && rel !== "오늘" && <small>{rows.length}개</small>}
                </h2>
                {!rows ? (
                  !problem && <Skeleton lines={2} height={44} label="그날 대화 불러오는 중" />
                ) : rows.length ? (
                  <ul className="hsec__rows">
                    {rows.map((r) => (
                      <li key={r.key}>
                        <TalkLineRow row={r} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="hsec__note tkl-day__none">이 날 들은 대화가 없습니다.</p>
                )}
              </section>
            );
          })}

          {/* 다른 날로: 첫 화면은 「앞 날 더 보기 · 날짜 고르기」, 날짜 화면은 「앞날 · 다음 날 · 최근으로 · 날짜 고르기」 */}
          {(days === null || days.length > 0 || wanted) && (
            <p className="tkl-more">
              {!wanted && <span className="tkl-more__note">들은 대화는 30일 보관합니다</span>}
              {more && (
                <button type="button" className="tkl-more__btn" onClick={() => setShown((n) => n + 1)}>
                  앞 날 더 보기
                </button>
              )}
              {one?.prev && (
                <a className="tkl-more__btn" href={dayHash(one.prev)}>
                  ‹ 앞날 {dayShort(one.prev)}
                </a>
              )}
              {one?.next && (
                <a className="tkl-more__btn" href={dayHash(one.next)}>
                  다음 날 {dayShort(one.next)} ›
                </a>
              )}
              {wanted && (
                <a className="tkl-more__btn" href={HEARD_HASH}>
                  최근으로
                </a>
              )}
              <button type="button" className="tkl-more__btn" aria-haspopup="dialog" onClick={() => setSheet(true)}>
                날짜 고르기
              </button>
            </p>
          )}

          <nav className="home__foot tkl-foot" aria-label="들은 것의 다른 칸">
            {TALK_FOOT_LINKS.map((x) => (
              <a key={x.hash} href={x.hash}>
                {x.label}
              </a>
            ))}
          </nav>
          <p className="tkl-note">TV·영상 소리, 60자 안 되는 짧은 조각, 버림 판단된 소리는 대화로 남기지 않습니다.</p>
        </div>
      </div>
      {sheet && (
        <Sheet open onClose={() => setSheet(false)} title="날짜 고르기" subtitle="들은 대화가 있는 날, 30일 보관" size="sm">
          <div className="tkd-sheet">
            <Legend />
            {days ? (
              days.length ? (
                <DayList days={days} selected={wanted} now={now} onPick={() => setSheet(false)} />
              ) : (
                <p className="tkd-side__none">들은 대화가 있는 날이 없습니다.</p>
              )
            ) : (
              <Skeleton lines={4} height={44} label="날짜 불러오는 중" />
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** 대화 상세(#/heard/talks/<groupId>)의 몸 — 위 막대에 ‹ 뒤로와 날짜. talks-view.tsx TalkCardPage 가 새 카드(diary 있음)일 때 쓴다(넓은 화면·폰 같다) */
export function TalkDayDetail({ card, onBack }: { card: TalkCard; onBack: () => void }) {
  const d = new Date(Date.parse(card.startedAt) + 9 * 3600_000).toISOString().slice(0, 10);
  return (
    <>
      <header className="topbar topbar--session">
        <BackButton onBack={onBack} />
        <h1 className="topbar__title tkp-title">
          들은 대화<span className="topbar__sub num">{dayShort(d)}</span>
        </h1>
        <span />
      </header>
      <div className="page tkp">
        <div className="nowv__column tkp__column">
          <TalkDayCard card={card} />
          <a className="tks-all" href={dayHash(d)}>
            <Icon name="calendar" size={16} />
            {dayTitle(d)} 대화 모두 보기
            <Icon name="chevronRight" size={14} />
          </a>
        </div>
      </div>
    </>
  );
}
