// 밤 일기 초안 편집(O-29, #/today/diary/<날>). OTTO 가 모은 초안을 사용자가 고쳐서 확정한다(자동 확정 없음 — research P11).
// - 문장마다 출처 표시(내 답 · 기록 · 들은 대화). 사용자가 고친 문장은 「고침」. 인용(들은 말)은 인주 글자로 「인용」.
// - 문장 고치기·빼기·더하기, 기분 고르기, 글자 수·들은 말 수. 「확정」 → 기록 일기, 「버리기」 → 초안 버림.
// - 확정한 본문에는 출처 표시가 들어가지 않는다(일기 글만).
import { useEffect, useRef, useState } from "react";
import { NotFoundError } from "../api.ts";
import { Button, Masthead, OttoDot, WordLinks } from "../design/index.ts";
import { t, useT } from "../i18n.ts";
import { dailyApi, dayKo, type DailyApi, type DiaryDraft, type DraftSentence } from "./daily-api.ts";
import "./daily.css";

export const MOODS = ["🥰", "😊", "🙂", "😌", "😐", "😔", "😢", "😣", "😡", "😴", "🤩", "🤔"];
const SRC_NAME: Record<DraftSentence["src"], string> = {
  get answer() {
    return t("today.srcAnswer");
  },
  get record() {
    return t("today.srcRecord");
  },
  get heard() {
    return t("today.srcHeard");
  },
};

interface Line extends DraftSentence {
  key: number;
  /** 사용자가 고쳤거나 더한 문장 */
  edited: boolean;
}

export function DiaryDraftScreen({ day, api = dailyApi, onError = () => {} }: { day: string; api?: DailyApi; onError?: (e: unknown) => void }) {
  const t = useT();
  const [draft, setDraft] = useState<DiaryDraft | null>(null);
  const [missing, setMissing] = useState(false);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => {
    api
      .draft(day)
      .then(setDraft)
      .catch((e: unknown) => {
        if (e instanceof NotFoundError) setMissing(true);
        else err.current(e);
      });
  }, [api, day]);
  if (missing)
    return (
      <div className="diary-draft">
        <main className="d-page diary-draft__page">
          <p className="t-lead">{t("today.draftMissing", { day: dayKo(day) })}</p>
        </main>
      </div>
    );
  if (!draft)
    return (
      <div className="diary-draft" aria-busy="true">
        <main className="d-page diary-draft__page">
          <OttoDot state="thinking" size={10} label="" />
        </main>
      </div>
    );
  return <DiaryDraftBody draft={draft} api={api} onError={(e) => err.current(e)} onChange={setDraft} />;
}

export function DiaryDraftBody({ draft, api = dailyApi, onError = () => {}, onChange = () => {} }: { draft: DiaryDraft; api?: DailyApi; onError?: (e: unknown) => void; onChange?: (d: DiaryDraft) => void }) {
  const t = useT();
  const seq = useRef(0);
  const [lines, setLines] = useState<Line[]>(() => draft.sentences.map((s) => ({ ...s, key: ++seq.current, edited: false })));
  const [mood, setMood] = useState<string | null>(draft.mood);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ diaryId: number } | null>(draft.status === "confirmed" && draft.diaryId ? { diaryId: draft.diaryId } : null);
  const chars = lines.reduce((n, l) => n + l.text.trim().length, 0);
  const quotes = lines.filter((l) => l.quote).length;
  const payload = (): DraftSentence[] => lines.filter((l) => l.text.trim()).map(({ text, src, refs, quote }) => ({ text: text.trim(), src, refs, quote }));
  const locked = draft.status !== "draft";

  const confirm = () => {
    setBusy(true);
    api
      .confirm(draft.day, { sentences: payload(), mood })
      .then((r) => {
        setDone({ diaryId: r.diaryId });
        onChange(r.draft);
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };
  const discard = () => {
    setBusy(true);
    api
      .discard(draft.day)
      .then(onChange)
      .catch(onError)
      .finally(() => setBusy(false));
  };

  return (
    <div className="diary-draft" data-screen="diary-draft">
      <main className="d-page diary-draft__page" aria-label={t("today.draftOf", { day: dayKo(draft.day) })}>
        {/* 「← 오늘」은 틀의 뒤로 줄(shell BackLine)이 그린다 — 여기서 또 그리면 폰에 둘이 보였다(O-29 판정) */}
        <Masthead eyebrow={t("today.draftEyebrow")} title={dayKo(draft.day)} size="display" />
        <p className="t-body diary-draft__lead">
          {done
            ? t("today.draftDone")
            : draft.status === "skipped"
              ? t("today.draftSkipped")
              : t("today.draftLead")}
        </p>
        {draft.note && !done && <p className="t-caption diary-draft__note">{draft.note}</p>}
        <ol className="diary-lines" data-lines>
          {lines.map((l, i) => (
            <li key={l.key} className="diary-line" data-src={l.src}>
              <span className={`t-caption diary-line__src diary-line__src--${l.edited ? "mine" : l.src}`}>
                {l.edited ? t("today.edited") : SRC_NAME[l.src]}
                {l.quote ? <span className="diary-line__quote">{t("today.quote")}</span> : null}
              </span>
              <textarea
                className="diary-line__text"
                rows={1}
                value={l.text}
                disabled={locked || !!done}
                aria-label={t("today.sentenceLabel", { n: i + 1, src: SRC_NAME[l.src] })}
                onChange={(e) => {
                  const v = e.target.value;
                  setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, text: v, edited: true } : x)));
                }}
              />
              {!locked && !done ? (
                <button type="button" className="diary-line__del" aria-label={t("today.sentenceRemove", { n: i + 1 })} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                  ×
                </button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ol>
        {!locked && !done && (
          <p className="diary-draft__add">
            <button type="button" className="d-word" onClick={() => setLines((ls) => [...ls, { text: "", src: "answer", refs: [], quote: false, key: ++seq.current, edited: true }])}>
              <span className="d-word__text">{t("today.addSentence")}</span>
            </button>
          </p>
        )}
        <p className="t-caption diary-draft__count" data-count>
          {t("today.charCount", { count: chars })}
          {quotes ? t("today.quotesCount", { count: quotes }) : ""}
        </p>
        <p className="t-label">{t("today.mood")}</p>
        <ul className="diary-moods" role="group" aria-label={t("today.mood")}>
          {MOODS.map((m) => (
            <li key={m}>
              <button type="button" className="diary-mood" aria-pressed={mood === m} disabled={locked || !!done} onClick={() => setMood((x) => (x === m ? null : m))}>
                {m}
              </button>
            </li>
          ))}
        </ul>
        {done ? (
          <WordLinks items={[{ label: t("today.viewInWords"), href: "#/records/words", seal: true }, { label: t("today.toToday"), href: "#/today" }]} />
        ) : !locked ? (
          <div className="diary-draft__acts">
            <Button onClick={confirm} busy={busy} disabled={!chars}>
              {t("today.confirmDraft")}
            </Button>
            <WordLinks items={[{ label: t("today.draftDiscard"), onClick: discard, disabled: busy }]} />
          </div>
        ) : null}
        {draft.sources.length > 0 && (
          <section className="diary-draft__sources" aria-label={t("today.sources")}>
            <p className="t-label">{t("today.sourcesHead")}</p>
            <ul>
              {draft.sources.map((s) => (
                <li key={s.id} className="t-caption">
                  {s.label}
                  {s.q ? ` · ${s.q}` : ""} — {s.kind === "quote" ? `「${s.text}」` : s.text}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
