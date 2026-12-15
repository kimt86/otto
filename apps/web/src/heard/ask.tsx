// 찾기·묻기 답 #/heard/ask?q=&scope=(O-59 — 시안 ④ 답 화면을 ① 지면 문법으로).
//   글자 그대로 찾은 곳을 먼저(두뇌 없이도 늘 나온다), 그 아래 OTTO 의 답 — 문장마다 근거 번호(누르면 그 대화 그 문장), 「확인 못 함」 줄, 근거 문장(누가·시각·대화).
//   자료: POST /api/heard/ask {q, scope}(core heard/ask.ts — listen 자막·정리를 읽어 두뇌에 한 번 묻고, 근거 번호를 검사해 지어낸 번호를 버린다).
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { OttoDot, Page, WordLink, WordLinks } from "../design/index.ts";
import { heardAskHash, talkSegHash } from "../nav.ts";
import { t as tr, useT } from "../i18n.ts";
import { heardApi2, type AskScope, type HeardAnswer } from "./heard-api.ts";
import { ASK_SCOPES, AskField } from "./paper.tsx";

const hm = (iso: string) => localHm(Date.parse(iso));
const dayShort = (iso: string) => {
  const d = wallClock(Date.parse(iso));
  return tr("heard.dayTitle", { mon: tr("heard.months").split(" ")[d.getUTCMonth()] ?? "", d: d.getUTCDate(), w: tr("heard.weekdaysShort").split(" ")[d.getUTCDay()] ?? "" });
};

export function parseScope(s: string | null): AskScope {
  if (s === "today" || s === "week" || s === "30d") return s;
  if (s && /^talk:\d+$/.test(s)) return s as AskScope;
  return "today";
}

/** 찾은 낱말에 인주 밑줄 */
export function marked(text: string, words: readonly string[]): ReactNode[] {
  const ws = words.filter((w) => w.trim()).sort((a, b) => b.length - a.length);
  if (!ws.length) return [text];
  const re = new RegExp(`(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>));
}

export function AskBody({ q, scope, a, loading, editing, onEdit }: { q: string; scope: AskScope; a: HeardAnswer | null; loading: boolean; editing?: boolean; onEdit?: () => void }) {
  useT();
  const src = new Map((a?.sources ?? []).map((s) => [s.n, s]));
  const today = localDay(Date.now());
  return (
    <Page className="hp hp-askpage" eyebrow={tr("heard.askEyebrow")} title={q} label={tr("heard.askEyebrow")} aside={<WordLink label={tr("heard.edit")} onClick={() => onEdit?.()} />}>
      {editing && <AskField initial={q} scope={scope} />}
      <div className="hp-askpage__scope">
        <WordLinks items={ASK_SCOPES.map((s) => ({ label: s.label(), href: heardAskHash(q, s.id), current: s.id === scope }))} />
        {a && <span className="t-caption">{tr("heard.readTalks", { n: a.readTalks })}</span>}
      </div>

      <section className="hp-sect" data-block="matches" aria-label={tr("heard.matchesTitle")}>
        <div className="hp-sect__head">
          <h2 className="t-label">{tr("heard.matchesTitle")}{a && a.words.length ? ` · 「${a.words.join("」「")}」` : ""}</h2>
          {a && <span className="t-caption">{tr("heard.matchesN", { n: a.matches.reduce((n, m) => n + m.count, 0) })}</span>}
        </div>
        {a && !a.matches.length && <p className="t-caption hp-quiet">{tr("heard.matchesNone")}</p>}
        <ol className="hp-hits">
          {(a?.matches ?? []).map((m) => (
            <li key={m.talkId} className="hp-hit" data-talk={m.talkId}>
              <span className="hp-hit__d">
                {localDay(Date.parse(m.startedAt)) === today ? hm(m.startedAt) : dayShort(m.startedAt)}
                <small>{localDay(Date.parse(m.startedAt)) === today ? tr("heard.today") : hm(m.startedAt)}</small>
              </span>
              <span className="hp-hit__main">
                <a className="hp-hit__t" href={talkSegHash(m.talkId, m.lines[0]?.segId ?? 0)}>
                  {m.title ?? tr("heard.talk")}
                </a>
                {m.lines.map((l) => (
                  <a key={l.segId} className="hp-hit__s" href={talkSegHash(m.talkId, l.segId)}>
                    「{marked(l.text, a!.words)}」
                  </a>
                ))}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="hp-sect" data-block="answer" aria-label={tr("heard.answerTitle")}>
        <div className="hp-sect__head">
          <h2 className="t-label">{tr("heard.answerTitle")}</h2>
        </div>
        {loading && !a ? (
          <p className="hp-answer__wait" aria-live="polite">
            <OttoDot state="thinking" label={tr("heard.answerReading")} />
          </p>
        ) : a?.answer ? (
          <div className="hp-answer" aria-live="polite">
            <p className="hp-answer__text">
              {a.answer.sentences.map((s, i) => (
                <Fragment key={i}>
                  {s.text}
                  {s.refs.map((n) => {
                    const x = src.get(n);
                    return x ? (
                      <a key={n} className="hp-ref" href={talkSegHash(x.talkId, x.segId)} aria-label={tr("heard.refN", { n })}>
                        <sup>{n}</sup>
                      </a>
                    ) : null;
                  })}{" "}
                </Fragment>
              ))}
            </p>
            {a.answer.unsure.length > 0 && (
              <p className="hp-answer__unsure" data-block="unsure">
                <b>{tr("heard.unsure")}</b>
                {a.answer.unsure.join(" ")}
              </p>
            )}
          </div>
        ) : a ? (
          <p className="t-caption hp-quiet" data-block="no-answer">
            {a.error === "no_brain" ? tr("heard.answerNoBrain") : tr("heard.answerFailed")}
          </p>
        ) : null}
      </section>

      {a && a.sources.length > 0 && (
        <section className="hp-sect" data-block="sources" aria-label={tr("heard.sourcesTitle")}>
          <div className="hp-sect__head">
            <h2 className="t-label">{tr("heard.sourcesN", { n: a.sources.length })}</h2>
          </div>
          <ol className="hp-sources">
            {a.sources.map((s) => (
              <li key={s.n} className="hp-source" data-source={s.n}>
                <span className="hp-source__n">{s.n}</span>
                <a className="hp-source__main" href={talkSegHash(s.talkId, s.segId)}>
                  <span className="hp-source__q">「{s.text}」</span>
                  <span className="t-caption">{[s.voice ?? (s.speaker ? tr("heard.speaker", { n: s.speaker }) : ""), localDay(Date.parse(s.at)) === today ? hm(s.at) : `${dayShort(s.at)} ${hm(s.at)}`, s.talkTitle ?? ""].filter(Boolean).join(" · ")}</span>
                </a>
              </li>
            ))}
          </ol>
        </section>
      )}
    </Page>
  );
}

export function AskPage({ hash, onError }: { hash: string; onError: (e: unknown) => void }) {
  const qs = new URLSearchParams(hash.includes("?") ? hash.slice(hash.indexOf("?") + 1) : "");
  const q = (qs.get("q") ?? "").trim();
  const scope = parseScope(qs.get("scope"));
  const [a, setA] = useState<HeardAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(!q);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => {
    if (!q) return;
    let live = true;
    setA(null);
    setLoading(true);
    heardApi2
      .ask(q, scope)
      .then((r) => live && setA(r))
      .catch((e: unknown) => live && err.current(e))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [q, scope]);
  return <AskBody q={q || tr("heard.askPlaceholder")} scope={scope} a={a} loading={loading} editing={editing} onEdit={() => setEditing((v) => !v)} />;
}
