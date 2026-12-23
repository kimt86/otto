// OTTO 말 하나를 지면으로(O-98 「답이 지면」) — PC 대화 한 장에서만. 왼쪽은 결론, 오른쪽은 근거 칸.
//   글은 원문 그대로 자리만 나눈다(@otto/shared/say-page readPage). 큰 숫자·전과 후·고를 것·하루 눈금은 core 가 고른 재료(face)가 있을 때만.
//   「글로 보기」는 늘 원문이다.
import { useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import { readPage, withoutName, type FaceAsk, type SayFace } from "@otto/shared/say-page";
import type { Message } from "../api.ts";
import { Button, WordLink } from "../design/words.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import { useT } from "../i18n.ts";
import { MD_PLUGINS } from "../markdown-links.ts";
import { safeUrl } from "../otto-chat.ts";
import { fillLine } from "../shell/line-events.ts";
import { MD } from "./md.tsx";
import { hhmm } from "./conversation-model.ts";
import { answerText, barsOf, daySlots, isOptionTile, isQuiet, titleSize, type Answer } from "./say-model.ts";
import "./say.css";

const INLINE: Components = { ...MD, p: ({ children }) => <>{children}</> };
const Inline = ({ text }: { text: string }) => (
  <Markdown remarkPlugins={MD_PLUGINS} components={INLINE} allowedElements={["p", "strong", "em", "code", "a", "del"]} unwrapDisallowed>
    {text}
  </Markdown>
);
const Block = ({ text }: { text: string }) => (
  <Markdown remarkPlugins={MD_PLUGINS} components={MD}>
    {text}
  </Markdown>
);

/** 답하는 길: 누구에게 가는지와 보내기. 없으면(지난 물음·끝난 세션) 고르기만 못 한다 */
export interface AnswerWay {
  /** 받는 이 이름(세션 이름 또는 OTTO) */
  to: string;
  send: (text: string) => Promise<void> | void;
}

function Bars({ from, to }: { from: string; to: string }) {
  const t = useT();
  const w = barsOf(from, to);
  if (!w)
    return (
      <p className="say-num">
        <span className="say-num__was">{from}</span> <span aria-label={t("otto.sayTo")}>→</span> {to}
      </p>
    );
  return (
    <dl className="say-bars">
      <dt>{t("otto.sayBefore")}</dt>
      <dd>
        <i style={{ width: `${w[0]}%` }} />
        <span>{from}</span>
      </dd>
      <dt>{t("otto.sayAfter")}</dt>
      <dd data-now="">
        <i style={{ width: `${w[1]}%` }} />
        <b>{to}</b>
      </dd>
    </dl>
  );
}

function Day({ day }: { day: NonNullable<SayFace["day"]> }) {
  const t = useT();
  const d = daySlots(day);
  const step = d.to - d.from > 10 ? 3 : d.to - d.from > 6 ? 2 : 1;
  const hours = Array.from({ length: Math.floor((d.to - d.from) / step) + 1 }, (_, i) => d.from + i * step);
  return (
    <section className="say-tile" data-wide="">
      <h4 className="say-tile__label">{t("otto.sayDay")}</h4>
      <ol className="say-day" style={{ gridTemplateRows: `repeat(${d.lanes}, auto)` }}>
        {d.slots.map((e) => (
          <li key={e.at + e.name} style={{ marginLeft: `${e.left}%`, width: `${e.width}%`, gridRow: e.lane + 1 }}>
            <time>
              {e.at}
              {e.end ? `–${e.end}` : ""}
            </time>
            <b>{e.name}</b>
          </li>
        ))}
      </ol>
      <div className="say-hours" aria-hidden="true">
        {hours.map((h) => (
          <span key={h} style={{ left: `${((h - d.from) / (d.to - d.from)) * 100}%` }}>
            {h}
          </span>
        ))}
      </div>
    </section>
  );
}

/** 고를 것: 물음마다 보기 카드. 고르고 「답 보내기」를 눌러야 간다(보낸 뒤에는 되돌릴 수 없으므로 한 번에 보내지 않는다) */
function Asks({ asks, answer, way }: { asks: FaceAsk[]; answer: Answer | null; way: AnswerWay | null }) {
  const t = useT();
  const [picked, setPicked] = useState<(string | undefined)[]>([]);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const open = !answer && !!way;
  const n = asks.filter((_, i) => picked[i]).length;
  const send = async () => {
    setBusy(true);
    setFail(null);
    try {
      await way!.send(answerText(asks, picked, (q, label) => (q ? t("otto.sayAnswerLine", { q, label }) : t("otto.sayAnswerOne", { label }))));
    } catch (e) {
      setFail(e instanceof Error && e.message ? e.message : t("otto.saySendFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="say-asks" data-open={open ? "" : undefined}>
      {asks.map((a, i) => (
        <div key={i} role="group" aria-label={a.q || t("otto.sayAsk")}>
          <h4 className="say-tile__label">{a.q || t("otto.sayAsk")}</h4>
          <div className="say-opts">
            {a.options.map((o) => {
              const on = answer ? answer.chosen.includes(o.label) : picked[i] === o.label;
              const inside = (
                <>
                  <span className="say-opt__name">
                    <b>{o.label}</b>
                    {on ? <small>{answer ? t("otto.sayChosen") : t("otto.sayPicked")}</small> : a.best === o.label ? <small>{t("otto.sayBest")}</small> : null}
                  </span>
                  {o.facts.map(([k, v], j) => (
                    <span key={j} className="say-opt__fact">
                      <span>{k}</span>
                      <span>{v}</span>
                    </span>
                  ))}
                </>
              );
              return open ? (
                <button key={o.label} type="button" className="say-opt" aria-pressed={on} disabled={busy} onClick={() => setPicked((p) => asks.map((_, k) => (k === i ? (on ? undefined : o.label) : p[k])))}>
                  {inside}
                </button>
              ) : (
                <div key={o.label} className="say-opt" data-on={on ? "" : undefined}>
                  {inside}
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {open && n > 0 && (
        <p className="say-asks__send">
          <Button busy={busy} onClick={() => void send()}>
            {t("otto.saySend", { name: way!.to })}
          </Button>
          <span className="t-caption">{t("otto.saySendNote")}</span>
        </p>
      )}
      {fail && (
        <p className="t-caption say-asks__fail" role="alert">
          <b>{t("otto.needsCheck")}</b> {fail}
        </p>
      )}
      {answer && <p className="t-caption">{t("otto.sayAnswered", { time: hhmm(answer.m.createdAt) })}</p>}
    </section>
  );
}

export function SayPageView({
  m,
  face,
  eyebrow,
  names = [],
  answer = null,
  way = null,
  found = false,
  fresh = false,
  after,
}: {
  m: Message;
  face?: SayFace | undefined;
  /** 머리 한 줄(「08:00 아침 브리핑」) */
  eyebrow: ReactNode;
  /** 첫 줄에서 뗄 세션 이름(묶음 판 안) */
  names?: string[];
  answer?: Answer | null;
  way?: AnswerWay | null;
  found?: boolean;
  fresh?: boolean;
  /** 글 아래 덧줄(쓴 도구) */
  after?: ReactNode;
}) {
  const t = useT();
  const [plain, setPlain] = useState(false);
  const p = readPage(m.content);
  const title = names.reduce((s, n) => withoutName(s, n), p.title);
  const big = new Map((face?.big ?? []).map((x) => [x.i, x.text]));
  const pair = new Map((face?.pair ?? []).map((x) => [x.i, x]));
  const right = p.tiles.length > 0 || !!face?.asks?.length || !!face?.day?.length;
  const link = safeUrl(p.link ?? undefined);
  // 오른쪽에 놓을 것이 없는 긴 말은 나머지 글이 오른쪽으로 간다(넓은 화면이 비지 않게)
  const split = !right && p.rest.length + p.tail.length > 160;
  const text = (
    <>
      {p.rest && (
        <p className="say-rest">
          <Inline text={p.rest} />
        </p>
      )}
      {p.tail && (
        <div className="say-tail">
          {p.tailLabel && <span className="say-tile__label">{p.tailLabel}</span>}
          <Block text={p.tail} />
        </div>
      )}
    </>
  );
  const rich = right || p.suggest.length > 0;
  return (
    <article className="otto-turn say" data-msg={m.id} data-found={found ? "" : undefined} data-fresh={fresh ? "" : undefined} data-quiet={isQuiet(m, p) ? "" : undefined} data-cols={!plain && (right || split) ? "" : undefined}>
      <div className="say-lead">
        <p className="say-eyebrow">
          <OttoDot size={8} label="" />
          <span>{eyebrow}</span>
        </p>
        {plain ? (
          <div className="otto-says say-plain">
            <Block text={m.content} />
          </div>
        ) : (
          <>
            <h3 className="say-title" data-size={titleSize(title)}>
              <Inline text={title} />
            </h3>
            {!split && text}
            {p.suggest.length > 0 && (
              <ul className="say-suggest" aria-label={t("otto.saySuggest")}>
                {p.suggest.map((s) => (
                  <li key={s}>
                    <button type="button" onClick={() => fillLine(s)}>
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {(rich || link || after) && (
          <div className="say-foot">
            {rich && <WordLink label={plain ? t("otto.sayAsPage") : t("otto.sayAsText")} onClick={() => setPlain((x) => !x)} />}
            {link && !plain && <WordLink label={t("otto.sayLink")} href={link} newTab />}
            {after}
          </div>
        )}
      </div>
      {!plain && split && <div className="say-side">{text}</div>}
      {!plain && right && (
        <div className="say-tiles">
          {face?.day && <Day day={face.day} />}
          {face?.asks && <Asks key={m.id} asks={face.asks} answer={answer} way={way} />}
          {p.tiles.map((x, i) => isOptionTile(x.label, face?.asks) ? null : (
            <section key={i} className="say-tile" data-wide={x.wide ? "" : undefined} data-group={x.group ? "" : undefined}>
              {x.group && <h3 className="say-group">{x.group}</h3>}
              {x.label && <h4 className="say-tile__label">{x.label}</h4>}
              {big.has(i) && <p className="say-num">{big.get(i)}</p>}
              {pair.has(i) && <Bars from={pair.get(i)!.from} to={pair.get(i)!.to} />}
              <div className="otto-says say-tile__body">
                <Block text={x.body} />
              </div>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}
