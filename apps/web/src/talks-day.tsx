// 들은 것 하루 대화 기록(frame 「주로 쓸 장면: 하루 대화 기록」 — 2026-11-12 리디자인 A ③ R11 의 줄 틀 그대로, 자료는 F1-4 core 하루 묶음 API).
//   #/heard/talks(날짜별 모든 대화): 안경 상태 한 줄 · 첫 문장(오늘 들은 대화 수) · 날짜별로 대화 묶음 하나가 한 줄(오늘 또는 가장 최근 날 + 그 앞 날, 「앞 날 더 보기」로 하루씩) ·
//     날짜 고르기(시트) · 찾기(기간·요약·원문 — insights-view TalksList) · 아래 작은 줄 링크(힌트 · 소리·장소 · 목소리 · 기기 · 받아쓴 원문).
//   #/heard/talks/day/<날짜>: 그날만(첫 문장도 그날 것) + 앞날·다음 날 링크.
//   자료: GET /api/insights/days(대화가 있는 날) · GET /api/insights/days/:date(그날 대화 묶음) — 모모 talk-cards(/api/talks/days·cards)와 「404 → 옛 목록으로 물러남」은 걷었다.
//   줄을 누르면 대화 상세(#/heard/talks/<번호> — 대화 정리 상세 + 후보함).
import { useEffect, useState } from "react";
import { api, AuthError, type TalkDay, type TalkDayData, type Today } from "./api.ts";
import { LiveNowLink } from "./g2-live-link.tsx";
import { TalksList } from "./insights-view.tsx";
import { G2_SECTIONS, HEARD_HASH, talkDayHash, TALKS_HASH } from "./nav.ts";
import { PhoneMicButton } from "./phone-mic-button.tsx";
import { g2StateText, sayText } from "./talk-lines.ts";
import { dayRel, dayShort, dayTitle, kstDay, TALK_DAYS_SHOWN, talkLines, talksSay, type TalkLine } from "./talks.ts";
import { Icon } from "./ui/icon.tsx";
import { Skeleton } from "./ui/notice.tsx";
import { Sheet } from "./ui/sheet.tsx";
import "./heard-home.css";
// 모모 main.tsx 순서 그대로 talks.css 다음 talks-day.css(하루 화면도 .tk… 규칙을 쓰고 talks-day.css 가 일부를 덮는다)
import "./talks.css";
import "./talks-day.css";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** 날짜 목록이 받는 날 수(보관 30일) */
export const DAYS_LIMIT = 30;
export const dayHash = talkDayHash;

/** 대화가 있는 날(새 날부터) — 화면과 시험이 같은 길로 읽는다 */
export const loadTalkDays = (): Promise<TalkDay[]> => api.talkDays(DAYS_LIMIT).then((r) => (Array.isArray(r.days) ? r.days : []));
/** 그날 대화 묶음과 앞뒤 날 */
export const loadTalkDay = (d: string): Promise<TalkDayData> =>
  api.talkDay(d).then((r) => ({ date: r.date ?? d, talks: Array.isArray(r.talks) ? r.talks : [], prev: r.prev ?? null, next: r.next ?? null }));

// ───────── 줄 ─────────

/** 맨 위 작은 줄: 「안경 듣는 중 · 배터리 82%」(/api/today g2 — 지금 가진 값만). 아직 못 읽었으면(undefined) 「안경 …」 */
export function glassesLine(g2: Today["g2"] | undefined): string {
  if (g2 === undefined) return "안경 …";
  return `안경 ${g2StateText(g2)}${g2?.battery !== null && g2?.battery !== undefined ? `, 배터리 ${g2.battery}%` : ""}`;
}

/** 대화 한 줄: 시각 · 길이 · 한 줄 요약 · 힌트 수 · › (누르면 대화 상세) */
export function TalkLineRow({ row }: { row: TalkLine }) {
  return (
    <a className="hr tkl" href={row.href} aria-label={`${row.at}, ${row.text}`} title={row.text}>
      <span className="tkl__when">
        <b className="num">{row.at}</b>
        <span className="num">{row.took}</span>
      </span>
      <span className="tkl__text">{row.dim ? <span className="tkl__sum">{row.text}</span> : <b>{row.text}</b>}</span>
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

/** 첫 화면 맨 아래 작은 줄 링크 — 힌트 · 소리·장소 · 목소리 · 기기와 받아쓴 원문으로 가는 길 */
export const TALK_FOOT_LINKS = [...G2_SECTIONS.filter((x) => x.id !== "talks").map((x) => ({ label: x.label, hash: x.hash })), { label: "받아쓴 원문", hash: `${TALKS_HASH}/raw` }];

function DayList({ days, selected, now, onPick }: { days: TalkDay[]; selected: string | null; now: number; onPick?: () => void }) {
  return (
    <ul className="tkd-days">
      {days.map((d) => {
        const rel = dayRel(d.date, now);
        return (
          <li key={d.date}>
            <a className="tkd-day" href={dayHash(d.date)} aria-current={d.date === selected ? "date" : undefined} onClick={onPick}>
              <span className="tkd-day__t">
                {dayTitle(d.date)}
                {rel && <span className="tkd-day__rel">{rel}</span>}
              </span>
              <span className="tkd-day__n num">{d.count}개</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

// ───────── 화면 ─────────

export interface TalkDayBodyProps {
  /** 주소의 날(없으면 날짜별 모든 대화 — 오늘 또는 가장 최근 날부터) */
  wanted: string | null;
  now: number;
  g2?: Today["g2"] | undefined;
  /** 대화가 있는 날(아직 못 읽었으면 null) */
  days: TalkDay[] | null;
  /** 날짜 → 그날 대화 */
  data: Record<string, TalkDayData>;
  problem: string | null;
  /** 날짜별 모든 대화에서 보이는 날 수 */
  shown: number;
  sheet: boolean;
  onMore?: () => void;
  onSheet?: (open: boolean) => void;
  onFind?: () => void;
}

/** 보일 날: 주소의 날 하나, 아니면 대화가 있는 날 앞에서부터 shown 개 */
export const shownDates = (wanted: string | null, days: TalkDay[] | null, shown: number): string[] => (wanted ? [wanted] : (days ?? []).slice(0, shown).map((d) => d.date));

/** 하루 대화 기록의 몸(상태 없음 — 시험은 받은 자료로 그린다) */
export function TalkDayBody({ wanted, now, g2, days, data, problem, shown, sheet, onMore, onSheet, onFind }: TalkDayBodyProps) {
  const dates = shownDates(wanted, days, shown);
  const today = kstDay(now);
  const one = wanted ? (data[wanted] ?? null) : null;
  const todayDay = days?.find((d) => d.date === today);
  // 첫 문장: 날짜별 모든 대화는 오늘 것(날짜 목록의 수), 날짜 화면은 그날 대화로 센다
  const say = wanted ? (one ? talksSay({ date: wanted, rel: dayRel(wanted, now), count: one.talks.length }) : null) : days ? talksSay({ date: today, rel: "오늘", count: todayDay?.count ?? 0 }) : null;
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
            const rows = day ? talkLines(day.talks) : null;
            return (
              <section key={d} className="hsec hband tkl-day" aria-label={`${rel ? `${rel}, ` : ""}${dayTitle(d)}`} data-day={d}>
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

          {/* 다른 날로: 날짜별 모든 대화는 「앞 날 더 보기 · 날짜 고르기 · 찾기」, 날짜 화면은 「앞날 · 다음 날 · 최근으로 · 날짜 고르기」 */}
          {(days === null || days.length > 0 || wanted) && (
            <p className="tkl-more">
              {!wanted && <span className="tkl-more__note">들은 대화는 30일 보관합니다</span>}
              {more && (
                <button type="button" className="tkl-more__btn" onClick={onMore}>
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
                <a className="tkl-more__btn" href={TALKS_HASH}>
                  최근으로
                </a>
              )}
              <button type="button" className="tkl-more__btn" aria-haspopup="dialog" onClick={() => onSheet?.(true)}>
                날짜 고르기
              </button>
              {!wanted && (
                <button type="button" className="tkl-more__btn" onClick={onFind}>
                  찾기
                </button>
              )}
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
        <Sheet open onClose={() => onSheet?.(false)} title="날짜 고르기" subtitle="들은 대화가 있는 날, 30일 보관" size="sm">
          <div className="tkd-sheet">
            {days ? (
              days.length ? (
                <DayList days={days} selected={wanted} now={now} onPick={() => onSheet?.(false)} />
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

/**
 * 하루 대화 기록 화면: #/heard/talks(date null — 날짜별 모든 대화)·#/heard/talks/day/<날짜>(그날만).
 * 「찾기」를 누르면 같은 자리에 기간·찾기 목록(insights-view TalksList — /api/insights/talks)을 보인다.
 */
export function TalkDayView({
  date: wanted,
  now,
  talkKey,
  g2,
  onBack,
  onError,
}: {
  date: string | null;
  now: number;
  talkKey: number;
  /** /api/today 의 안경 상태(들은 것 화면이 읽어 둔 것). 아직 없으면 undefined */
  g2?: Today["g2"] | undefined;
  onBack: () => void;
  onError: (e: unknown) => void;
}) {
  const [days, setDays] = useState<TalkDay[] | null>(null);
  const [data, setData] = useState<Record<string, TalkDayData>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState(TALK_DAYS_SHOWN);
  const [sheet, setSheet] = useState(false);
  const [find, setFind] = useState(false);

  useEffect(() => {
    let live = true;
    loadTalkDays()
      .then((r) => live && setDays(r))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof AuthError) onError(e);
        else setProblem(errText(e));
      });
    return () => {
      live = false;
    };
  }, [talkKey, onError]);

  const datesKey = shownDates(wanted, days, shown).join(",");
  useEffect(() => {
    let live = true;
    for (const d of datesKey ? datesKey.split(",") : [])
      loadTalkDay(d)
        .then((r) => {
          if (!live) return;
          setData((m) => ({ ...m, [d]: r }));
          setProblem(null);
        })
        .catch((e: unknown) => {
          if (!live) return;
          if (e instanceof AuthError) onError(e);
          else setProblem(errText(e));
        });
    return () => {
      live = false;
    };
  }, [datesKey, talkKey, onError]);

  if (find && !wanted)
    return (
      <>
        <p className="tkl-more">
          <button type="button" className="tkl-more__btn" onClick={() => setFind(false)}>
            ‹ 날짜별로 보기
          </button>
        </p>
        <TalksList now={now} selected={null} bar={false} onBack={onBack} onError={onError} />
      </>
    );
  return (
    <TalkDayBody
      wanted={wanted}
      now={now}
      g2={g2}
      days={days}
      data={data}
      problem={problem}
      shown={shown}
      sheet={sheet}
      onMore={() => setShown((n) => n + 1)}
      onSheet={setSheet}
      onFind={() => setFind(true)}
    />
  );
}
