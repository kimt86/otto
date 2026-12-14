// 오늘 지면의 「매일 질문」 자리(O-29). 상자 없이 괘선·글자 크기로만(docs/design.md 오늘호 — 종이·먹·인주 하나).
// - 질문 하나씩: 지금 답할 질문만 크게, 답한 것은 작게 「답 — 반영 한 줄」, 남은 질문은 수만.
// - 답 꼴: 고르기(줄), 점수(0–10 한 줄), 글(받아쓰기 단추 같이). 「건너뛰기」는 늘 있다(답 안 해도 탓하지 않는다).
// - 이어 온 날 수·놓친 날은 보이지 않는다(연속 기록 없음 — research §4.2).
// - 위기 안내는 인주 괘선 한 줄 + 번호. 일기 초안이 있으면 한 줄 링크(#/today/diary/<날>), 알게 된 것 후보는 「맞아요 · 아니에요」.
import { useCallback, useEffect, useRef, useState } from "react";
import { WordLinks } from "../design/index.ts";
import { DictateButton } from "../dictate-button.tsx";
import { t, useT } from "../i18n.ts";
import { openChatSheet } from "../shell/line-events.ts";
import { currentAsk, dailyApi, dayKo, slotOf, type DailyApi, type DailyAsk, type DailyInsight, type DailyView } from "./daily-api.ts";
import "./daily.css";

export interface DailyActions {
  answer(a: DailyAsk, p: { text?: string; choice?: number }): void;
  skip(a: DailyAsk): void;
  accept(i: DailyInsight): void;
  reject(i: DailyInsight): void;
  /** 「넘김」(이번엔 정하지 않음) */
  pass?(i: DailyInsight): void;
  /** 답 고치기 */
  edit?(a: DailyAsk, p: { text?: string; choice?: number }): void;
  /** 「그런 뜻이 아니었어요」 */
  undoCrisis?(day: string): void;
}

const SLOT_LABEL: Record<"morning" | "evening", string> = {
  get morning() {
    return t("today.slotMorning");
  },
  get evening() {
    return t("today.slotEvening");
  },
};

/** 오늘 지면 안 매일 질문 자리(스스로 받아 온다) */
export function DailyCard({ api = dailyApi, onError = () => {} }: { api?: DailyApi; onError?: (e: unknown) => void }) {
  const [view, setView] = useState<DailyView | null>(null);
  const [busy, setBusy] = useState(false);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    api
      .today()
      .then(setView)
      .catch((e) => err.current(e));
  }, [api]);
  useEffect(() => {
    load();
    const timer = setInterval(load, 5 * 60_000);
    return () => clearInterval(timer);
  }, [load]);
  const run = (p: Promise<DailyView | void>) => {
    setBusy(true);
    p.then((v) => v && setView(v))
      .catch((e) => err.current(e))
      .finally(() => setBusy(false));
  };
  const act: DailyActions = {
    answer: (a, p) => run(api.answer(a.id, p).then((r) => r.view)),
    skip: (a) => run(api.skip(a.id)),
    accept: (i) => run(api.accept(i.id).then(() => api.today())),
    reject: (i) => run(api.reject(i.id).then(() => api.today())),
    pass: (i) => run(api.pass(i.id).then(() => api.today())),
    edit: (a, p) => run(api.edit(a.id, p)),
    undoCrisis: (day) => run(api.undoCrisis(day)),
  };
  if (!view) return null;
  return <DailyCardBody view={view} busy={busy} act={act} />;
}

/** 그리기만(시험·미리 보기) */
export function DailyCardBody({ view, busy = false, act }: { view: DailyView; busy?: boolean; act: DailyActions }) {
  const t = useT();
  const slot = slotOf(view);
  const asks = slot ? view[slot] : [];
  const cur = currentAsk(asks);
  const done = asks.filter((a) => a.status !== "open");
  const left = asks.filter((a) => a.status === "open").length - (cur ? 1 : 0);
  const insights = view.insights.filter((i) => i.status === "proposed");
  if (!slot && !view.draft && !insights.length && !view.crisis) return null;
  return (
    <section className="daily" data-part="daily" aria-label={t("today.dailyLabel")}>
      {slot && (
        <p className="t-label daily__eyebrow">
          {SLOT_LABEL[slot]}
          {slot === "evening" && view.eveningDay !== view.day ? ` · ${dayKo(view.eveningDay)}` : ""}
          {view.why ? <span className="daily__why"> · {view.why}</span> : null}
        </p>
      )}
      {view.crisis ? (
        <div className="daily-crisis" role="note" data-crisis>
          {view.crisis.map((l, i) => (
            <p key={i} className={i === 0 ? "t-lead" : "t-body"}>
              {l}
            </p>
          ))}
          <WordLinks items={[{ label: t("today.call", { n: "109" }), href: "tel:109" }, { label: t("today.call", { n: "1577-0199" }), href: "tel:15770199" }, { label: t("today.call", { n: "119" }), href: "tel:119" }]} />
          <p className="daily-ask__quiet">
            <button type="button" className="d-word d-word--seal" data-crisis-chat onClick={() => openChatSheet({ context: { tab: "today", screen: "today" } })}>
              <span className="d-word__text">{t("today.talkToOtto")}</span>
            </button>
          </p>
          {view.crisisDay && act.undoCrisis ? (
            <p className="daily-ask__quiet">
              <button type="button" className="d-word" data-undo-crisis disabled={busy} onClick={() => act.undoCrisis?.(view.crisisDay!)}>
                <span className="d-word__text">{t("today.notWhatIMeant")}</span>
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      {done.length > 0 && (
        <ol className="daily-done">
          {done.map((a) => (
            <DoneLine key={a.id} a={a} busy={busy} act={act} />
          ))}
        </ol>
      )}
      {cur && <AskNow key={cur.id} a={cur} busy={busy} act={act} />}
      {cur && left > 0 && <p className="t-caption daily__left">{t("today.moreLeft", { count: left })}</p>}
      {!cur && slot && !view.crisis && asks.some((a) => a.status === "answered") && (
        <p className="t-caption daily__closed">{slot === "evening" ? t("today.closedEvening") : t("today.closedMorning", { time: view.eveningAt })}</p>
      )}
      {view.draft && (
        <p className="daily-draft t-body" data-draft>
          <a className="d-word d-word--seal" href={`#/today/diary/${view.draft.day}`}>
            <span className="d-word__text">{t("today.draftOf", { day: dayKo(view.draft.day) })}</span>
          </a>
          <span className="t-caption daily-draft__meta">
            {" · "}
            {t("today.charCount", { count: view.draft.chars })}
            {view.draft.quotes ? t("today.quotesCount", { count: view.draft.quotes }) : ""}
            {t("today.draftMetaTail")}
          </span>
        </p>
      )}
      {insights.length > 0 && (
        <div className="daily-insights" data-insights>
          <p className="t-label daily__eyebrow">{t("today.insightsHead")}</p>
          <ul>
            {insights.map((i) => (
              <li key={i.id} className="daily-insight">
                <p className="t-body daily-insight__text">{i.sensitive ? t("today.insightSensitive", { text: i.text }) : i.text}</p>
                <p className="t-caption daily-insight__basis">{i.basis}</p>
                <WordLinks
                  items={[
                    { label: t("today.insYes"), onClick: () => act.accept(i), disabled: busy },
                    { label: t("today.insNo"), onClick: () => act.reject(i), disabled: busy },
                    ...(act.pass ? [{ label: t("today.insPass"), onClick: () => act.pass?.(i), disabled: busy }] : []),
                  ]}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** 답한 줄: 「답 — 반영」 + 「고치기」(보기를 잘못 눌렀을 때 — 고친 답을 일기 초안·알게 된 것이 다시 읽는다) */
function DoneLine({ a, busy = false, act }: { a: DailyAsk; busy?: boolean; act?: DailyActions }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const canEdit = a.status === "answered" && a.kind !== "system" && a.closed !== "crisis" && !!act?.edit;
  if (editing && act?.edit)
    return (
      <li className={`daily-done__item${a.kind === "followup" ? " daily-done__item--follow" : ""}`} data-editing>
        <AnswerForm
          a={a}
          busy={busy}
          initial={a.choices.includes(a.answer ?? "") ? "" : (a.answer ?? "")}
          submitLabel={t("today.saveEdit")}
          onAnswer={(p) => {
            act.edit?.(a, p);
            setEditing(false);
          }}
        />
        <p className="daily-ask__quiet">
          <button type="button" className="d-word" disabled={busy} onClick={() => setEditing(false)}>
            <span className="d-word__text">{t("today.keepAsIs")}</span>
          </button>
        </p>
      </li>
    );
  return (
    <li className={`daily-done__item${a.kind === "followup" ? " daily-done__item--follow" : ""}`}>
      <p className="t-caption daily-done__q">{a.text}</p>
      {a.status === "answered" ? (
        <p className="t-body daily-done__a">
          {a.answer}
          {a.reflection ? <span className="daily-done__r"> — {a.reflection}</span> : null}
          {a.edited ? <span className="t-caption daily-done__r"> · {t("today.edited")}</span> : null}
          {canEdit ? (
            <>
              {" "}
              <button type="button" className="d-word daily-done__edit" data-edit={a.id} disabled={busy} onClick={() => setEditing(true)}>
                <span className="d-word__text">{t("today.editAnswer")}</span>
              </button>
            </>
          ) : null}
        </p>
      ) : (
        <p className="t-caption daily-done__a daily-done__a--skip">{a.status === "skipped" ? t("today.skipped") : t("today.closed")}</p>
      )}
    </li>
  );
}

function AskNow({ a, busy, act }: { a: DailyAsk; busy: boolean; act: DailyActions }) {
  const t = useT();
  return (
    <div className="daily-ask" data-ask={a.qid}>
      <AnswerForm a={a} busy={busy} onAnswer={(p) => act.answer(a, p)} />
      {a.kind !== "system" && (
        <p className="daily-ask__quiet">
          <button type="button" className="d-word" disabled={busy} onClick={() => act.skip(a)}>
            <span className="d-word__text">{t("today.skip")}</span>
          </button>
        </p>
      )}
    </div>
  );
}

/** 질문 + 답 꼴(보기·점수·글) — 처음 답할 때와 고칠 때 같이 쓴다 */
function AnswerForm({ a, busy, onAnswer, initial = "", submitLabel }: { a: DailyAsk; busy: boolean; onAnswer: (p: { text?: string; choice?: number }) => void; initial?: string; submitLabel?: string }) {
  const t = useT();
  const [text, setText] = useState(initial);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const send = () => {
    const v = text.trim();
    if (v) onAnswer({ text: v });
  };
  return (
    <>
      <p className="t-lead daily-ask__q">{a.text}</p>
      {a.hint && <p className="t-caption daily-ask__hint">{a.hint}</p>}
      {a.source && <p className="t-caption daily-ask__src">{t("today.sourceOf", { source: a.source })}</p>}
      {a.form === "choice" && a.choices.length > 0 && (
        <ul className="daily-choices" data-choices>
          {a.choices.map((c, i) => (
            <li key={c}>
              <button type="button" className="daily-choice t-ui" disabled={busy} aria-pressed={a.answer === c ? true : undefined} onClick={() => onAnswer({ choice: i })}>
                {c}
              </button>
            </li>
          ))}
        </ul>
      )}
      {a.form === "scale" && (
        <div className="daily-scale" role="group" aria-label={t("today.scaleLabel")} data-scale>
          {Array.from({ length: 11 }, (_v, n) => (
            <button key={n} type="button" className="daily-scale__n t-ui" disabled={busy} onClick={() => onAnswer({ text: String(n) })} aria-label={t("today.scalePoint", { n })}>
              {n}
            </button>
          ))}
          <span className="daily-scale__ends t-caption" aria-hidden="true">
            <span>0</span>
            <span>10</span>
          </span>
        </div>
      )}
      {a.kind !== "system" && a.form !== "scale" && (
        <form
          className="daily-answer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={box}
            className="daily-answer__input t-body"
            rows={1}
            value={text}
            aria-label={t("today.answer")}
            placeholder={a.form === "choice" ? t("today.phOther") : t("today.phShort")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
          />
          <DictateButton target={() => box.current} className="daily-answer__mic" size="sm" disabled={busy} />
          <button type="submit" className="daily-answer__send t-ui" disabled={busy || !text.trim()}>
            {submitLabel ?? t("today.answerBtn")}
          </button>
        </form>
      )}
    </>
  );
}
