// 오늘 고를 것(O-59 — 시안 ⑤ 「건진 것」을 ① 지면 끝에): 대화에서 건진 할 일·약속·정한 것·알게 된 것·질문·기록.
//   하루 상한 3(core GET /api/heard/picks 가 센다) · 넣기(할 일·기록에 들어감) · 나중에(내일 아침 다시) · 버리기 · 고른 것은 영수증 + 되돌리기.
//   #/heard/picks = 「다 보기」: 상한 밖까지 전부 + 나중에 + 고른 것.
import { localDay } from "@otto/shared/tz";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import { Chapter, Page } from "../design/index.ts";
import { t as tr, useT } from "../i18n.ts";
import { onCore } from "./core-events.ts";
import { heardApi2, type Picks } from "./heard-api.ts";
import { PickReceipts, PickRows, type PickCalls } from "./paper.tsx";

type PickDeps = Pick<typeof candidatesApi, "accept" | "drop" | "later" | "reopen">;

/** 단추 일(순수에 가깝게 — 시험은 가짜 API 를 넣는다). 하나가 도는 동안 다른 단추는 쉰다 */
export function pickActions(a: PickDeps, o: { busy: (id: number | null) => void; done: () => void; onError: (e: unknown) => void }): PickCalls {
  let running = false;
  const run = (id: number, f: () => Promise<unknown>) => {
    if (running) return;
    running = true;
    o.busy(id);
    void f()
      .then(() => o.done())
      .catch(o.onError)
      .finally(() => {
        running = false;
        o.busy(null);
      });
  };
  return {
    accept: (id) => run(id, () => a.accept(id)),
    later: (id) => run(id, () => a.later(id)),
    drop: (id) => run(id, () => a.drop(id)),
    undo: (c: Candidate) => {
      if (c.status === "pending") return;
      run(c.id, () => a.reopen(c.id, c.status as "accepted" | "dropped" | "later"));
    },
  };
}

/** 그날 고를 것을 읽고(버스 candidates.changed 에 다시) 단추 일을 붙인다 */
export function usePicks(day: string, all: boolean, onError: (e: unknown) => void, key = 0): { picks: Picks | null; busy: number | null; act: PickCalls } {
  const [picks, setPicks] = useState<Picks | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [n, setN] = useState(0);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => onCore((e) => e.type === "candidates.changed" && setN((k) => k + 1)), []);
  useEffect(() => {
    let live = true;
    heardApi2
      .picks(day, all)
      .then((r) => live && setPicks(r && Array.isArray(r.items) ? r : null))
      .catch(() => live && setPicks(null));
    return () => {
      live = false;
    };
  }, [day, all, n, key]);
  const reload = useCallback(() => setN((k) => k + 1), []);
  const act = useMemo(() => pickActions(candidatesApi, { busy: setBusy, done: reload, onError: (e) => err.current(e) }), [reload]);
  return { picks, busy, act };
}

export function PicksPageBody({ picks, busy, act }: { picks: Picks | null; busy: number | null; act: PickCalls }) {
  useT();
  const today = localDay(Date.now());
  return (
    <Page className="hp-pickspage" eyebrow={tr("heard.title")} title={tr("heard.picksAllTitle")} label={tr("heard.picksAllTitle")}>
      {picks && (
        <p className="t-caption hp-pickspage__cap">{tr("heard.picksAllLede", { n: Math.min(picks.decidedToday, picks.limit), limit: picks.limit })}</p>
      )}
      <Chapter title={tr("heard.picksWaiting")} meta={picks ? String(picks.items.length) : ""}>
        {picks && picks.items.length ? <PickRows items={picks.items} busy={busy} act={act} /> : <p className="t-caption">{tr("heard.picksNone")}</p>}
      </Chapter>
      {picks && picks.later.length > 0 && (
        <Chapter title={tr("heard.laterTitle")} meta={String(picks.later.length)}>
          <PickReceipts items={picks.later} busy={busy} act={act} />
        </Chapter>
      )}
      {picks && picks.decided.length > 0 && (
        <Chapter title={tr("heard.pickedTitle")} meta={tr("heard.pickedToday", { n: picks.decided.filter((c) => c.decidedAt && localDay(Date.parse(c.decidedAt)) === today).length })}>
          <PickReceipts items={picks.decided.filter((c) => c.status !== "later")} busy={busy} act={act} />
        </Chapter>
      )}
    </Page>
  );
}

export function PicksPage({ day, onError }: { day: string; onError: (e: unknown) => void }) {
  const { picks, busy, act } = usePicks(day, true, onError);
  return <PicksPageBody picks={picks} busy={busy} act={act} />;
}
