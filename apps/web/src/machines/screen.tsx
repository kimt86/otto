// WORK 의 「기기」(O-120) — 왼쪽 목록(묶음·찾기·상태·세션 수), 오른쪽 판(새 기기 · 자세히 · 고치기). 좁은 화면은 한 장씩.
// 줄을 누르면 바로 그 기기의 터미널이 열린다. 막힌 기기는 까닭부터 보인다. 목록은 도구 「원격 접속」과 하나다.
import { useCallback, useEffect, useState } from "react";
import type { MachineList, MachineSources, MachineView } from "@otto/shared/machines";
import type { CcSession } from "../api.ts";
import { EmptyLine, Field, WordLink } from "../design/index.ts";
import { useT } from "../i18n.ts";
import { useLiveRefresh } from "../live-data.ts";
import { WORKSHOP_MACHINES_HASH } from "../nav.ts";
import { machinesApi } from "./api.ts";
import { checkSoon, MachineDetail, StateMark } from "./detail.tsx";
import { MachineFormView } from "./form.tsx";
import { doorText, groupMachines, machineHash, machinesView, newMachineHash, opensShell, sessionCount, type MachinesView } from "./model.ts";
import { MachineShell } from "./shell.tsx";
import "./machines.css";

/** 이보다 많으면 찾기 칸 */
const FIND_FROM = 6;
const go = (hash: string) => {
  location.hash = hash;
};
const goList = () => go(WORKSHOP_MACHINES_HASH);

function Row({ m, all, sessions, current }: { m: MachineView; all: readonly MachineView[]; sessions: number; current: boolean }) {
  const t = useT();
  const jump = m.jump ? all.find((x) => x.id === m.jump)?.name : undefined;
  const shell = opensShell(m);
  return (
    <li className="mc-row" data-current={current || undefined}>
      <a className="mc-row__in" href={machineHash(m.id, shell ? "ssh" : undefined)} aria-label={shell ? t("workshop.mcOpenOf", { name: m.name }) : t("workshop.mcDetailOf", { name: m.name })} aria-describedby={`mc-d-${m.id}`}>
        <span className="t-body-strong mc-row__name">{m.name}</span>
        <span className="mc-line" id={`mc-d-${m.id}`}>
          <StateMark m={m} />
          {sessions > 0 && <span className="t-caption">{t("workshop.mcSessions", { n: sessions })}</span>}
          <span className="t-caption mc-row__door">{m.self ? t("workshop.mcHere") : [doorText(m), jump ? t("workshop.mcVia", { name: jump }) : ""].filter(Boolean).join(" · ")}</span>
        </span>
      </a>
      <WordLink label={t("workshop.mcDetail")} ariaLabel={t("workshop.mcDetailOf", { name: m.name })} href={machineHash(m.id)} />
    </li>
  );
}

/** 목록(그리기만) */
export function MachineListView({ machines, sessions, current }: { machines: MachineView[]; sessions: readonly CcSession[]; current: string | null }) {
  const t = useT();
  const [q, setQ] = useState("");
  const g = groupMachines(machines, q);
  const row = (m: MachineView) => <Row key={m.id} m={m} all={machines} sessions={sessionCount(m, sessions)} current={m.id === current} />;
  return (
    <div className="mc-list">
      {machines.length > FIND_FROM && <Field label={t("workshop.mcFind")} hideLabel type="search" placeholder={t("workshop.mcFind")} value={q} onChange={setQ} />}
      {g.self && <ul className="d-plate">{row(g.self)}</ul>}
      {g.groups.map((x) => (
        <section key={x.name}>
          {(x.name || g.groups.length > 1) && <h2 className="t-label mc-list__group">{x.name || t("workshop.mcNoGroup")}</h2>}
          <ul className="d-plate">{x.machines.map(row)}</ul>
        </section>
      ))}
      {!g.self && !g.groups.length && <p className="t-ui mc-dim">{t("workshop.mcFindNone", { q })}</p>}
      {machines.length === 1 && <p className="t-ui mc-dim">{t("workshop.mcOnlySelf")}</p>}
    </div>
  );
}

export function MachinesScreen({ path, sessions, onError }: { path: readonly string[]; sessions: readonly CcSession[]; onError: (e: unknown) => void }) {
  const t = useT();
  const at = machinesView(path);
  const [data, setData] = useState<MachineList | null>(null);
  const [failed, setFailed] = useState(false);
  const [sources, setSources] = useState<MachineSources | null>(null);
  const load = useCallback(
    () =>
      machinesApi.list().then(
        (r) => {
          setData(r);
          setFailed(false);
        },
        (e: unknown) => {
          setFailed(true);
          onError(e);
        },
      ),
    [onError],
  );
  useEffect(() => void load(), [load]);
  useLiveRefresh(["machines.changed"], load, { onVisible: true });
  // 양식을 열 때마다 새로 읽는다(그새 넣은 것은 빠진다)
  const form = at.kind === "new" || at.kind === "list" || at.kind === "edit" || at.kind === "unknown";
  const count = data?.machines.length ?? 0;
  useEffect(() => {
    if (!form) return;
    let live = true;
    machinesApi.sources().then(
      (r) => live && setSources(r),
      () => live && setSources({ tailnet: [], config: [], keys: [] }),
    );
    return () => void (live = false);
  }, [form, count]);

  const id = "id" in at ? at.id : null;
  const m = id ? data?.machines.find((x) => x.id === id) : undefined;
  return (
    <div className="mc" data-open={at.kind === "list" || at.kind === "ssh" || at.kind === "unknown" ? undefined : ""}>
      <header className="mc-head">
        <div>
          <p className="t-label">{data ? t("workshop.mcCount", { n: count }) : t("workshop.mcReading")}</p>
          <h1 className="t-display">{t("workshop.mcTitle")}</h1>
        </div>
        <WordLink label={t("workshop.mcNew")} href={newMachineHash()} current={at.kind === "new"} />
      </header>
      {failed && !data ? (
        <EmptyLine sentence={t("workshop.mcFailed")} action={<WordLink label={t("workshop.mcRetry")} onClick={() => void load()} />} />
      ) : data ? (
        <div className="mc-cols">
          <MachineListView machines={data.machines} sessions={sessions} current={id} />
          <div className="mc-panel">
            <Panel key={`${at.kind === "list" || at.kind === "unknown" ? "new" : at.kind}/${id ?? (at.kind === "new" ? at.from : null) ?? ""}`} at={at} m={m} data={data} sources={sources} sessions={sessions} load={load} onError={onError} />
          </div>
        </div>
      ) : null}
      {at.kind === "ssh" && m && <MachineShell key={m.id} id={m.id} name={m.name} label={t("workshop.mcOpen")} backLabel={t("workshop.mcBack")} onBack={goList} ticket={machinesApi.ticket} onError={onError} />}
    </div>
  );
}

function Panel({ at, m, data, sources, sessions, load, onError }: { at: MachinesView; m: MachineView | undefined; data: MachineList; sources: MachineSources | null; sessions: readonly CcSession[]; load: () => Promise<void>; onError: (e: unknown) => void }) {
  const t = useT();
  if ("id" in at && !m) return <EmptyLine sentence={t("workshop.mcGone")} action={<WordLink label={t("workshop.mcBack")} href={WORKSHOP_MACHINES_HASH} />} />;
  if ((at.kind === "detail" || at.kind === "ssh") && m)
    return <MachineDetail m={m} all={data.machines} installer={data.installer} sessions={sessionCount(m, sessions)} onReload={() => void load()} onRemoved={() => (goList(), void load())} onError={onError} />;
  if (!sources) return <p className="t-caption">{t("workshop.mcReading")}</p>;
  const editing = at.kind === "edit" && m ? m : null;
  return (
    <>
      <h2 className="t-title mc-name">{editing ? t("workshop.mcEditTitle", { name: editing.name }) : t("workshop.mcNew")}</h2>
      <MachineFormView
        machine={editing}
        all={data.machines}
        sources={sources}
        from={at.kind === "new" ? at.from : null}
        onSaved={(id) => {
          checkSoon(id);
          void load().then(() => go(machineHash(id)));
        }}
        {...(editing ? { onCancel: () => go(machineHash(editing.id)) } : {})}
        onError={onError}
      />
    </>
  );
}
