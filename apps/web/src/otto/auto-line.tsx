// OTTO 화면의 「자동화」(O-118) — 입력 줄 바로 위 한 줄, 누르면 등록된 것이 모두 펼쳐진다.
// 여기서는 보기만 한다: 등록·고치기·지우기는 말로 하므로, 누르면 입력 줄에 말의 앞머리를 채운다(보내기는 사용자가).
import { useEffect, useRef, useState } from "react";
import type { Automations, AutoRoutine } from "../api.ts";
import { WordLink } from "../design/words.tsx";
import { autoWaiting, NAME, useAutomations, WHEN } from "../errands-auto.tsx";
import { routineTime } from "../errands-model.ts";
import { language, t as tt, useT } from "../i18n.ts";
import { fillLine } from "../shell/line-events.ts";
import { AUTO_IDS, autoHash } from "../tasks-nav.ts";
import "./auto-line.css";

/** 「매주 월·수 08:00」 */
export function whenText(w: AutoRoutine["when"]): string {
  if (w.kind === "every") {
    const every = w.minutes % 60 ? tt("otto.autoEveryMin", { n: w.minutes }) : tt("otto.autoEveryHour", { n: w.minutes / 60 });
    return w.from || w.to ? `${w.from ?? "00:00"}–${w.to ?? "24:00"} ${every}` : every;
  }
  if (w.kind === "notice") return tt("otto.autoNotice", { what: [w.app, w.from, w.words?.length ? w.words.map((x) => `“${x}”`).join(" ") : ""].filter(Boolean).join(" · ") });
  const at = w.times.join(" · ");
  if (w.date) return tt("otto.autoOnce", { date: w.date, at });
  if (w.monthday) return tt("otto.autoMonthly", { day: w.monthday, at });
  if (!w.days?.length) return tt("otto.autoDaily", { at });
  const name = new Intl.DateTimeFormat(language() === "en" ? "en-US" : "ko-KR", { weekday: "short", timeZone: "UTC" });
  // 2023-01-01 은 일요일
  return tt("otto.autoWeekly", { days: [...w.days].sort((a, b) => a - b).map((d) => name.format(Date.UTC(2023, 0, 1 + d))).join(" · "), at });
}

/** 접힌 줄이 말할 것: 켜진 수, 봐야 할 수, 가장 먼저 돌 것 */
export function autoSummary(d: Pick<Automations, "settings" | "meetups" | "coach"> & { routines?: AutoRoutine[] | undefined }) {
  const mine = d.routines ?? [];
  const on = mine.filter((r) => r.on);
  return {
    count: on.length + AUTO_IDS.filter((id) => d.settings.on[id]).length,
    check: mine.filter((r) => r.last && !r.last.ok && r.on).length + AUTO_IDS.reduce((n, id) => n + (d.settings.on[id] ? autoWaiting(d, id) : 0), 0),
    next: on.filter((r) => r.nextAt).sort((a, b) => a.nextAt!.localeCompare(b.nextAt!))[0] ?? null,
  };
}

function State({ kind, children }: { kind: "check" | "off" | "run"; children: string }) {
  return (
    <span className="auto-card__state t-caption" data-kind={kind}>
      {children}
    </span>
  );
}

export function AutoPanel({ data, now }: { data: Automations; now: number }) {
  const t = useT();
  return (
    <ul className="auto-cards">
      {(data.routines ?? []).map((r) => (
        <li key={r.id} className="auto-card" data-off={r.on ? undefined : ""}>
          <p className="auto-card__top">
            <b>{r.name}</b>
            {r.waiting ? <State kind="run">{t("otto.autoSoon")}</State> : !r.on ? <State kind="off">{t("otto.autoOff")}</State> : r.last && !r.last.ok ? <State kind="check">{t("otto.needsCheck")}</State> : null}
          </p>
          <p className="t-caption">{[whenText(r.when), r.on && r.nextAt && t("otto.autoNext", { when: routineTime(r.nextAt, now) })].filter(Boolean).join(" · ")}</p>
          <p className="auto-card__ask">{r.ask}</p>
          {r.last && <p className="t-caption auto-card__last">{t("otto.autoLast", { when: routineTime(r.last.at, now), text: r.last.text })}</p>}
          <WordLink label={t("otto.autoEdit")} onClick={() => fillLine(t("otto.autoEditSay", { name: r.name }))} />
        </li>
      ))}
      {AUTO_IDS.filter((id) => data.settings.on[id] || (id === "coach" ? data.settings.coach : data.settings.room)).map((id) => {
        const n = autoWaiting(data, id);
        const on = data.settings.on[id];
        return (
          <li key={id} className="auto-card" data-off={on ? undefined : ""}>
            <p className="auto-card__top">
              <b>{t(NAME[id])}</b>
              {!on ? <State kind="off">{t("otto.autoOff")}</State> : n ? <State kind="check">{t("errands.autoWaits", { count: n })}</State> : null}
            </p>
            <p className="t-caption">{[t(WHEN[id]), id === "coach" ? data.settings.coach : data.settings.room].filter(Boolean).join(" · ")}</p>
            <WordLink label={t("otto.autoDetail")} href={autoHash(id)} />
          </li>
        );
      })}
    </ul>
  );
}

export function AutoLine({ signal, now }: { signal: number; now: number }) {
  const t = useT();
  const [data] = useAutomations(signal);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const out = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", out);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", out);
    };
  }, [open]);
  if (!data) return null;
  const s = autoSummary(data);
  const say = (text: string) => {
    fillLine(text);
    setOpen(false);
  };
  return (
    <section className="auto-line" ref={root} aria-label={t("errands.auto")}>
      {open && (
        <div className="auto-panel" id="auto-panel" onClick={(e) => (e.target as Element).closest("a, .auto-card button") && setOpen(false)}>
          <p className="auto-panel__head">
            <WordLink label={t("otto.autoNew")} onClick={() => say(t("otto.autoNewSay"))} />
            <span className="t-caption">{t("otto.autoHow")}</span>
          </p>
          <AutoPanel data={data} now={now} />
        </div>
      )}
      <button ref={button} type="button" className="auto-line__bar" aria-expanded={open} aria-controls="auto-panel" onClick={() => setOpen((x) => !x)}>
        <b>
          {t("errands.auto")} {s.count}
        </b>
        {s.check > 0 && <State kind="check">{t("errands.autoWaits", { count: s.check })}</State>}
        {s.next && (
          <span className="auto-line__next">
            {t("otto.autoNext", { when: routineTime(s.next.nextAt!, now) })} {s.next.name}
          </span>
        )}
      </button>
    </section>
  );
}
