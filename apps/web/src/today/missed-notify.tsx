// 오늘 띠의 「놓친 알림」(O-65 D): 방마다 한 줄(중요도 높은 앞 셋 방은 셋까지 펼침) + 답 기다리는 물음(「확인」으로 닫음).
// 답했는지는 알 수 없다(내가 보낸 말은 알림이 안 온다) — 사용자가 「확인」을 눌러야 닫히고, 같은 방에 새 알림이 와도 닫히지 않는다.
import { useState } from "react";
import { WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { todayApi, type TodayStrip } from "./today-api.ts";

type Missed = NonNullable<TodayStrip["missed"]>;

/** 펼치는 방 수(core MISSED_OPEN 과 같음) */
export const MISSED_OPEN = 3;

export function MissedNotify({ m, close = todayApi.closeQuestion }: { m: Missed; close?: (id: number) => Promise<unknown> }) {
  const t = useT();
  const [closed, setClosed] = useState<Set<number>>(() => new Set());
  const [failed, setFailed] = useState(false);
  const questions = m.questions.filter((q) => !closed.has(q.id));
  if (!m.rooms.length && !questions.length) return null;
  const done = async (id: number) => {
    setClosed((s) => new Set(s).add(id));
    setFailed(false);
    try {
      await close(id);
    } catch {
      setClosed((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
      setFailed(true);
    }
  };
  return (
    <div className="today-lead__groups today-missed" data-group="missed">
      {m.rooms.length > 0 && (
        <div className="today-lead__group" data-group="missed-rooms">
          <p className="t-label">{t("today.missedHead", { count: m.total })}</p>
          <ul>
            {m.rooms.map((r, i) => (
              <li key={r.roomId} className="t-body" data-room={r.roomId}>
                <span className="today-missed__room">{r.name}</span>
                <span className="t-caption"> · {t("today.missedCount", { count: r.count })}</span>
                {i < MISSED_OPEN ? (
                  r.lines.length > 0 && (
                    <ul className="today-missed__lines">
                      {r.lines.map((l, k) => (
                        <li key={k} className="t-caption">
                          {l}
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  r.lines[0] && <span className="t-caption today-lead__quiet"> — {r.lines[0]}</span>
                )}
              </li>
            ))}
            {m.more > 0 && <li className="t-caption today-lead__quiet">{t("today.missedMore", { count: m.more })}</li>}
          </ul>
        </div>
      )}
      {questions.length > 0 && (
        <div className="today-lead__group" data-group="missed-questions">
          <p className="t-label">{t("today.missedQuestions")}</p>
          <ul>
            {questions.map((q) => (
              <li key={q.id} className="t-body today-missed__q" data-question={q.id}>
                <span>
                  <span className="today-missed__room">{q.sender ? `${q.sender} · ${q.room}` : q.room}</span>
                  <span className="t-caption"> — {q.text}</span>
                </span>
                <WordLink label={t("today.missedConfirm")} onClick={() => void done(q.id)} />
              </li>
            ))}
          </ul>
          {failed && <p className="t-caption">{t("today.missedConfirmFailed")}</p>}
        </div>
      )}
    </div>
  );
}
