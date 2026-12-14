// 세션에서 지금 도는 쉘 명령·모니터(2026-11-02 「쉘 명령이 돌아가고 있으면 표시, 어떤 일을 하는 쉘인지도」).
// relay 가 세션 기록에서 읽은 live.shells(도구 설명 한 줄 · 명령 앞부분 — 비밀값 가림)와 화면이 말하는 수(live.bgCount)를 보인다.
// 설명이 없으면 명령을 제목으로. 화면의 수가 기록에서 찾은 것보다 많으면(오래전에 띄운 것) 「그 밖에 N개」. 둘 다 없으면 칸을 숨긴다.
import { useEffect, useState } from "react";
import type { LiveShell, LiveState } from "@otto/shared";
import { Chapter } from "../design/index.ts";
import { durationText } from "./activity.ts";
import { Spin } from "./side-panel.tsx";
import { language, t, useT } from "../i18n.ts";

export interface ShellsModel {
  rows: { key: string; title: string; command: string | null; tag: string; started: number | null }[];
  /** 화면은 도는 중이라는데 기록에서 못 찾은 수 */
  more: number;
  /** 머리 글: 「쉘 2 · 모니터 1 도는 중」 */
  note: string;
}

export function shellsModel(live: Pick<LiveState, "shells" | "bgCount"> | null | undefined): ShellsModel | null {
  const list: LiveShell[] = live?.shells ?? [];
  const bgShells = list.filter((s) => s.background && s.kind === "shell").length;
  const bgMonitors = list.filter((s) => s.kind === "monitor").length;
  const more = Math.max(0, (live?.bgCount?.shells ?? 0) - bgShells) + Math.max(0, (live?.bgCount?.monitors ?? 0) - bgMonitors);
  if (!list.length && !more) return null;
  const rows = list.map((s, i) => {
    const desc = s.description.trim();
    const started = s.startedAt ? Date.parse(s.startedAt) : NaN;
    return {
      key: `${i}:${s.startedAt}:${s.command}`,
      title: desc || s.command || (s.kind === "monitor" ? t("session.runningShellsMonitor") : t("session.runningShellsCommand")),
      command: desc && s.command ? s.command : null,
      tag: s.kind === "monitor" ? t("session.runningShellsMonitor") : s.background ? t("session.runningShellsBackground") : t("session.runningShellsNow"),
      started: Number.isFinite(started) ? started : null,
    };
  });
  const shells = list.filter((s) => s.kind === "shell").length + Math.max(0, (live?.bgCount?.shells ?? 0) - bgShells);
  const monitors = bgMonitors + Math.max(0, (live?.bgCount?.monitors ?? 0) - bgMonitors);
  const note = [shells ? t("session.runningShellsShells", { count: shells }) : "", monitors ? t("session.runningShellsMonitors", { count: monitors }) : ""].filter(Boolean).join(", ") + t("session.runningShellsRunningSuffix");
  return { rows, more, note };
}

export function ShellsCard({ live }: { live: Pick<LiveState, "shells" | "bgCount"> | null | undefined }) {
  const tr = useT();
  const m = shellsModel(live);
  const [now, setNow] = useState(Date.now());
  const ticking = !!m?.rows.length;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  if (!m) return null;
  return (
    <Chapter small title={tr("session.runningShellsTitle")} meta={m.note} className="ccs-pn">
      <ul className="ccs-pn__rows">
        {m.rows.map((r) => (
          <li key={r.key} className="ccs-pn__row ccs-pn__row--live">
            <span className="ccs-pn__when" role="img" aria-label={tr("session.runningShellsRunning")} title={tr("session.runningShellsRunning")}>
              <Spin />
            </span>
            <span className="ccs-pn__body">
              <span className="ccs-pn__title">
                {r.title}
                <code className="ccs-pn__kind">{r.tag}</code>
              </span>
              {r.command && (
                <code className="ccs-shell__cmd" title={r.command}>
                  {r.command}
                </code>
              )}
              {r.started !== null && (
                <span className="ccs-pn__note" title={tr("session.runningShellsStarted", { at: new Date(r.started).toLocaleString(language() === "ko" ? "ko-KR" : "en-US") })}>
                  {tr("session.runningShellsFor", { d: durationText(Math.max(0, now - r.started)) })}
                </span>
              )}
            </span>
          </li>
        ))}
        {m.more > 0 && <li className="ccs-pn__empty t-caption">{tr("session.runningShellsMore", { count: m.more })}</li>}
      </ul>
    </Chapter>
  );
}
