// 실시간 회의록·대화록 칸(2026-11-16 사용자 「실시간으로 회의록이나 대화록을 바로바로 작성해서 확인할 수 있게」) — #/heard/live 자막 칸 자리에 「자막 | 회의록」으로 바꿔 본다.
// 기록은 core 가 30초쯤마다 바뀐 것을 합쳐 보낸다(g2/live-notes.ts → live 이벤트 notes). 여기는 그리기와 「복사」(마크다운)만.
import { useState } from "react";
import { notesMarkdown, notesName, type LiveNotes } from "./g2-live.ts";
import { Icon } from "./ui/icon.tsx";
import { toast } from "./ui/index.ts";

const hm = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(11, 16);

/** 기록 머리 아래 한 줄: 「14:05 시작 · 14:32 고침 · 문장 42개」 */
export const notesMeta = (n: Pick<LiveNotes, "startedAt" | "at" | "lines">): string => `${hm(n.startedAt)} 시작, ${hm(n.at)} 고침, 문장 ${n.lines}개`;

export function LiveNotesPanel({ notes, off = false }: { notes: LiveNotes | null; off?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!notes)
    return (
      <div className="glv-notes glv-notes--empty">
        <Icon name="file" size={24} />
        <b>{off ? "회의록 쓰기가 꺼져 있습니다." : "아직 쓴 기록이 없습니다."}</b>
        <span>{off ? "위 스위치를 켜면 지금 대화부터 회의록·대화록을 씁니다." : "대화가 네 문장쯤 이어지면 여기에 회의록·대화록이 쓰이기 시작하고, 새 말이 들릴 때마다 30초쯤 간격으로 더해 씁니다."}</span>
      </div>
    );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(notesMarkdown(notes));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast("복사하지 못했습니다", { tone: "error", body: "브라우저가 클립보드 쓰기를 막았습니다." });
    }
  };
  const empty = !notes.topics.length && !notes.decisions.length && !notes.todos.length && !notes.questions.length;
  return (
    <article className="glv-notes" aria-label={`${notesName(notes.kind)} — ${notes.title}`}>
      <header className="glv-notes__head">
        <div className="glv-notes__title">
          <span className={`glv-notes__kind glv-notes__kind--${notes.kind}`}>{notesName(notes.kind)}</span>
          <h2>{notes.title || notesName(notes.kind)}</h2>
        </div>
        <button type="button" className="glv-notes__copy" onClick={() => void copy()} title="마크다운 글로 복사">
          <Icon name={copied ? "check" : "copy"} size={15} />
          {copied ? "복사됨" : "복사"}
        </button>
        <p className="glv-notes__meta num">
          {notesMeta(notes)}
          {notes.ended ? <span className="glv-notes__ended">끝남</span> : off ? <span className="glv-notes__ended">멈춤</span> : <span className="glv-notes__live">쓰는 중</span>}
        </p>
      </header>
      {notes.summary && <p className="glv-notes__sum">{notes.summary}</p>}
      {empty && <p className="glv-notes__none">아직 적을 만한 내용이 없습니다.</p>}
      {notes.topics.map((t) => (
        <section key={t.title} className="glv-notes__sec">
          <h3>{t.title}</h3>
          <ul>
            {t.points.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </section>
      ))}
      {notes.decisions.length > 0 && (
        <section className="glv-notes__sec glv-notes__sec--mark">
          <h3>정한 것</h3>
          <ul>
            {notes.decisions.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
      )}
      {notes.todos.length > 0 && (
        <section className="glv-notes__sec glv-notes__sec--mark">
          <h3>할 일</h3>
          <ul>
            {notes.todos.map((t, i) => (
              <li key={i}>
                {t.who && <b className="glv-notes__who">{t.who}</b>}
                {t.what}
                {t.due && <span className="glv-notes__due">{t.due}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {notes.questions.length > 0 && (
        <section className="glv-notes__sec">
          <h3>남은 물음</h3>
          <ul>
            {notes.questions.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
