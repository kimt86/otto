// 자동화(O-116) — #/errands/auto(OTTO 화면의 「자세히」로 온다, O-118). 왼쪽에 자동화 셋, 오른쪽에 고른 하나의 설정과 지금까지 한 일.
// 상태·기록 글은 core(automations/service.ts)가 준 그대로 보인다. 화면은 뜻을 짐작하지 않는다.
// 코치님 요청의 답은 여기서 고쳐서 누를 때만 나간다(누른 것이 승인).
import { useCallback, useEffect, useState } from "react";
import { api, type AutoCoach, type AutoLog, type AutoMeetup, type Automations } from "./api.ts";
import { Button, Chapter, EmptyLine, LensRail, WordLinks, type WordLinkProps } from "./design/index.ts";
import { routineTime } from "./errands-model.ts";
import { useT } from "./i18n.ts";
import { AUTO_IDS, autoHash, taskChatHash, type AutoId } from "./tasks-nav.ts";
import { StateText } from "./tasks-view.tsx";
import "./errands-auto.css";

export const NAME = { meetup: "errands.autoMeetup", cancel: "errands.autoCancel", coach: "errands.autoCoach" } as const;
export const WHEN = { meetup: "errands.autoMeetupWhen", cancel: "errands.autoCancelWhen", coach: "errands.autoCoachWhen" } as const;
const WHAT = { meetup: "errands.autoMeetupWhat", cancel: "errands.autoCancelWhat", coach: "errands.autoCoachWhat" } as const;
const STAGE = {
  waiting: "errands.autoStWaiting", asking: "errands.autoStAsking", posted: "errands.autoStPosted", kept: "errands.autoStKept", cancel_asking: "errands.autoStAsking",
  cancelled: "errands.autoStCancelled", refund_asking: "errands.autoStAsking", refunding: "errands.autoStRefunding", refund_requested: "errands.autoStRefundAsked", refunded: "errands.autoStRefunded",
  declined: "errands.autoStDeclined", skipped: "errands.autoStSkipped", gone: "errands.autoStGone", failed: "errands.autoStFailed",
} as const;
/** 사용자가 볼 일이 있는 상태 */
const WAITS = new Set(["asking", "cancel_asking", "refund_asking", "failed"]);
/** 「인원 확인과 취소」가 맡은 뒤의 상태 */
const AFTER_POST = new Set(["posted", "kept", "cancel_asking", "cancelled", "refund_asking", "refunding", "refund_requested", "refunded", "gone"]);

export const autoWaiting = (a: Pick<Automations, "meetups" | "coach">, id: AutoId): number =>
  id === "coach" ? a.coach.filter((c) => c.status === "open").length : a.meetups.filter((m) => !m.over && WAITS.has(m.stage) && (id === "meetup") === (m.step === "post")).length;

/** GET /api/automations. 못 읽으면(옛 core) null */
export function useAutomations(signal: number): [Automations | null, (a: Automations) => void] {
  const [v, setV] = useState<Automations | null>(null);
  useEffect(() => {
    let live = true;
    api.automations().then((r) => live && setV(r)).catch(() => {});
    return () => {
      live = false;
    };
  }, [signal]);
  return [v, setV];
}

/** 자동화 셋의 줄 */
function AutoList({ data, current }: { data: Automations; current?: AutoId }) {
  const t = useT();
  return (
    <ul className="tasks-lines auto-list">
      {AUTO_IDS.map((id) => {
        const n = autoWaiting(data, id);
        return (
          <li key={id} className="tasks-line">
            <a className="tasks-line__in" href={autoHash(id)} aria-current={current === id ? "page" : undefined}>
              <span className="tasks-line__top">
                <span className="tasks-line__title t-body-strong">{t(NAME[id])}</span>
                {!data.settings.on[id] ? <StateText state="stopped">{t("errands.autoOff")}</StateText> : n ? <StateText state="check">{t("errands.autoWaits", { count: n })}</StateText> : null}
              </span>
              <span className="tasks-line__last t-caption">{t(WHEN[id])}</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function Logs({ log, now }: { log: AutoLog[]; now: number }) {
  return (
    <ol className="auto-log">
      {log.map((l, i) => (
        <li key={i} className="t-caption">
          <time dateTime={l.at}>{routineTime(l.at, now)}</time>
          <span>{l.text}</span>
        </li>
      ))}
    </ol>
  );
}

function MeetupItem({ m, now, onRetry }: { m: AutoMeetup; now: number; onRetry: (id: string) => void }) {
  const t = useT();
  const links: WordLinkProps[] = [];
  if ((m.stage === "failed" || m.stage === "declined") && !m.over) links.push({ label: t("errands.autoRetry"), onClick: () => onRetry(m.id) });
  if (m.asideChatId) links.push({ label: t("errands.autoAsideChat"), href: taskChatHash(m.asideChatId) });
  const key = STAGE[m.stage as keyof typeof STAGE];
  return (
    <li className="auto-item">
      <p className="tasks-line__top">
        <span className="t-body-strong">{m.title}</span>
        {key && <StateText state={WAITS.has(m.stage) && !m.over ? "check" : "done"}>{t(key)}</StateText>}
      </p>
      <p className="t-caption auto-item__sub">
        {[m.courtText, m.attending !== null && t("errands.autoAttend", { count: m.attending }), m.stage === "posted" && !m.over && t("errands.autoCheckAt", { when: routineTime(m.checkAt, now) })].filter(Boolean).join(" · ")}
      </p>
      {m.blocked && !m.over && <p className="t-body auto-item__blocked">{m.blocked}</p>}
      <Logs log={m.log} now={now} />
      {links.length > 0 && <WordLinks items={links} />}
    </li>
  );
}

function SendBox({ label, value, action, busy, onSend }: { label: string; value: string; action: string; busy: boolean; onSend: (text: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className="auto-send">
      <label className="t-label">
        {label}
        <textarea rows={3} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      </label>
      <Button onClick={() => onSend(text)} busy={busy} disabled={!text.trim()}>
        {action}
      </Button>
    </div>
  );
}

function CoachCard({ c, now, room, busy, act }: { c: AutoCoach; now: number; room: string; busy: boolean; act: (f: () => Promise<Automations>) => void }) {
  const t = useT();
  const court = c.kind === "court" || c.kind === "meetup";
  const links: WordLinkProps[] = [
    ...(court && !c.asideChatId && !c.meetupId ? [{ label: t("errands.autoFindCourt"), disabled: busy, onClick: () => act(() => api.automationCoach(c.id, "book")) }] : []),
    ...(court && !c.meetupId ? [{ label: t("errands.autoPostMeetup"), disabled: busy, onClick: () => act(() => api.automationCoach(c.id, "meetup")) }] : []),
    ...(c.asideChatId ? [{ label: t("errands.autoAsideChat"), href: taskChatHash(c.asideChatId) }] : []),
    { label: t("errands.autoFinish"), disabled: busy, onClick: () => act(() => api.automationCoach(c.id, "done")) },
  ];
  return (
    <li className="auto-item">
      <p className="t-body-strong">{c.summary || t("errands.autoCoach")}</p>
      <div className="auto-quotes">
        {c.quotes.map((q, i) => (
          <p key={i} className="t-body">
            {q}
          </p>
        ))}
      </div>
      <p className="t-caption auto-item__sub">{[routineTime(c.at, now), c.date && [c.date, c.start].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}</p>
      <WordLinks items={links} />
      {c.kind === "notice" && room && <SendBox label={t("errands.autoNoticeTo", { room })} value={c.notice} action={t("errands.autoSendRoom")} busy={busy} onSend={(x) => act(() => api.automationSend(c.id, "room", x))} />}
      <SendBox label={t("errands.autoReply")} value={c.reply} action={t("errands.autoSendCoach")} busy={busy} onSend={(x) => act(() => api.automationSend(c.id, "coach", x))} />
      {c.log.length > 0 && <Logs log={c.log} now={now} />}
    </li>
  );
}

/** 톡캘린더 QR 로그인 — 사용자가 폰 카카오톡으로 찍는다 */
function CalendarLogin({ onDone, onError }: { onDone: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [s, setS] = useState<{ state: string; qr?: string; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const waiting = s?.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => {
      api
        .automationLogin(false)
        .then((r) => {
          setS(r);
          if (r.state === "done") onDone();
        })
        .catch(() => {});
    }, 3000);
    return () => clearInterval(id);
  }, [waiting, onDone]);
  const start = () => {
    setBusy(true);
    api
      .automationLogin(true)
      .then((r) => {
        setS(r);
        if (r.state === "done") onDone();
      })
      .catch(onError)
      .finally(() => setBusy(false));
  };
  return (
    <section className="auto-login" aria-live="polite">
      <div>
        <p className="t-body-strong">{t("errands.autoLogin")}</p>
        <p className="t-body">{waiting ? t("errands.autoLoginScan") : s?.state === "failed" ? t("errands.autoLoginFailed", { why: s.error ?? "" }) : t("errands.autoLoginWhy")}</p>
        {!waiting && (
          <Button onClick={start} busy={busy}>
            {t(busy ? "errands.autoLoginOpening" : "errands.autoLoginStart")}
          </Button>
        )}
      </div>
      {waiting && s.qr && <img src={s.qr} alt={t("errands.autoLoginQr")} width={180} height={180} />}
    </section>
  );
}

export function AutoPage({ id, signal, now, onError }: { id: AutoId; signal: number; now: number; onError: (e: unknown) => void }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [data, setData] = useAutomations(signal + tick);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => setTick((k) => k + 1), []);
  const act = (f: () => Promise<Automations>) => {
    setBusy(true);
    f().then(setData).catch(onError).finally(() => setBusy(false));
  };
  if (!data) return <article className="ws-page tasks errands"><div className="tasks-wait" aria-busy="true" aria-label={t("errands.reading")} /></article>;
  const { settings } = data;
  const on = settings.on[id];
  const who = id === "coach" ? settings.coach : settings.room;
  const names = data.rooms.filter((r) => r.group === (id !== "coach")).map((r) => r.name);
  const rooms = who && !names.includes(who) ? [who, ...names] : names;
  const list = id === "cancel" ? data.meetups.filter((m) => AFTER_POST.has(m.stage) || (m.step !== null && m.step !== "post")) : data.meetups;
  const soon = list.filter((m) => !m.over).reverse();
  const past = list.filter((m) => m.over).slice(0, 6);
  const open = data.coach.filter((c) => c.status === "open");
  const closed = data.coach.filter((c) => c.status === "done").slice(0, 8);
  const items = (ms: AutoMeetup[]) => (
    <ul className="auto-items">
      {ms.map((m) => (
        <MeetupItem key={m.id} m={m} now={now} onRetry={(x) => act(() => api.automationRetry(x))} />
      ))}
    </ul>
  );
  return (
    <article className="ws-page tasks errands auto" aria-label={t("errands.auto")}>
      <div className="auto-cols">
        <div className="auto-side">
          <Chapter small title={t("errands.auto")} className="tasks-ch">
            <AutoList data={data} current={id} />
          </Chapter>
        </div>
        <div className="auto-pane">
          <header>
            <h1 className="t-title">{t(NAME[id])}</h1>
            <p className="t-body auto-what">{t(WHAT[id])}</p>
          </header>
          {data.calendarOk === false && id !== "coach" && <CalendarLogin onDone={reload} onError={onError} />}
          <div className="auto-set">
            <label className="t-label">
              {t(id === "coach" ? "errands.autoFrom" : "errands.autoRoom")}
              <select value={who} disabled={busy} onChange={(e) => act(() => api.automationSettings(id === "coach" ? { coach: e.target.value } : { room: e.target.value }))}>
                {!who && <option value="">{t("errands.autoPick")}</option>}
                {rooms.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <LensRail
              label={t("errands.autoOnLabel")}
              items={[{ id: "on", label: t("errands.autoOn") }, { id: "off", label: t("errands.autoOff") }]}
              value={on ? "on" : "off"}
              onChange={(v) => act(() => api.automationSettings({ on: { [id]: v === "on" } }))}
            />
            {id !== "coach" && (
              <LensRail
                label={t("errands.autoModeLabel")}
                items={[{ id: "ask", label: t("errands.autoAsk") }, { id: "auto", label: t("errands.autoAuto") }]}
                value={settings.mode[id]}
                onChange={(v) => act(() => api.automationSettings({ mode: { [id]: v } }))}
              />
            )}
          </div>
          {id !== "coach" && settings.mode[id] === "ask" && data.trialEnds && Date.parse(data.trialEnds) > now && (
            <p className="t-caption auto-trial">{t("errands.autoTrial", { when: routineTime(data.trialEnds, now) })}</p>
          )}
          {id === "coach" ? (
            <>
              {open.length > 0 ? (
                <Chapter small title={t("errands.autoOpen")} className="tasks-ch">
                  <ul className="auto-items">
                    {open.map((c) => (
                      <CoachCard key={c.id} c={c} now={now} room={settings.room} busy={busy} act={act} />
                    ))}
                  </ul>
                </Chapter>
              ) : (
                <EmptyLine sentence={t("errands.autoCoachEmpty")} />
              )}
              {closed.length > 0 && (
                <Chapter small title={t("errands.autoDone")} className="tasks-ch">
                  <ul className="auto-items">
                    {closed.map((c) => (
                      <li key={c.id} className="auto-item">
                        <p className="t-body">{c.summary || c.quotes[0]}</p>
                        <Logs log={c.log} now={now} />
                      </li>
                    ))}
                  </ul>
                </Chapter>
              )}
            </>
          ) : (
            <>
              {soon.length > 0 ? <Chapter small title={t("errands.autoSoon")} className="tasks-ch">{items(soon)}</Chapter> : <EmptyLine sentence={t("errands.autoEmpty")} />}
              {past.length > 0 && <Chapter small title={t("errands.autoPast")} className="tasks-ch">{items(past)}</Chapter>}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
