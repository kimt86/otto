// 세션에서 지금 도는 쉘 명령·모니터(2026-11-02 「쉘 명령이 돌아가고 있으면 표시, 어떤 일을 하는 쉘인지도」).
// relay 가 세션 기록에서 읽은 live.shells(도구 설명 한 줄 · 명령 앞부분 — 비밀값 가림)와 화면이 말하는 수(live.bgCount)를 보인다.
// 설명이 없으면 명령을 제목으로. 화면의 수가 기록에서 찾은 것보다 많으면(오래전에 띄운 것) 「그 밖에 N개」. 둘 다 없으면 칸을 숨긴다.
import { useEffect, useState } from "react";
import type { LiveShell, LiveState } from "@otto/shared";
import { Card } from "../ui/index.ts";
import { durationText } from "./activity.ts";
import { Spin } from "./side-panel.tsx";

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
      title: desc || s.command || (s.kind === "monitor" ? "모니터" : "쉘 명령"),
      command: desc && s.command ? s.command : null,
      tag: s.kind === "monitor" ? "모니터" : s.background ? "뒤에서" : "지금",
      started: Number.isFinite(started) ? started : null,
    };
  });
  const shells = list.filter((s) => s.kind === "shell").length + Math.max(0, (live?.bgCount?.shells ?? 0) - bgShells);
  const monitors = bgMonitors + Math.max(0, (live?.bgCount?.monitors ?? 0) - bgMonitors);
  const note = [shells ? `쉘 ${shells}` : "", monitors ? `모니터 ${monitors}` : ""].filter(Boolean).join(", ") + " 도는 중";
  return { rows, more, note };
}

export function ShellsCard({ live }: { live: Pick<LiveState, "shells" | "bgCount"> | null | undefined }) {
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
    <Card as="section" className="ccs-side-card" title="도는 쉘" icon="terminal" actions={<span className="ccs-side-card__note tone-text-blue">{m.note}</span>}>
      <ul className="ccs-agents">
        {m.rows.map((r) => (
          <li key={r.key} className="ccs-agent">
            <span className="ccs-agent__mark ccs-agent__mark--live" role="img" aria-label="도는 중" title="도는 중">
              <Spin size={14} />
            </span>
            <span className="ccs-agent__main">
              <span className="ccs-agent__top">
                <span className="ccs-agent__desc">{r.title}</span>
                <code className="ccs-agent__type">{r.tag}</code>
              </span>
              {r.command && (
                <code className="ccs-shell__cmd" title={r.command}>
                  {r.command}
                </code>
              )}
              {r.started !== null && (
                <span className="ccs-agent__time ccs-agent__time--live" title={`시작 ${new Date(r.started).toLocaleString("ko-KR")}`}>
                  {durationText(Math.max(0, now - r.started))}째
                </span>
              )}
            </span>
          </li>
        ))}
        {m.more > 0 && <li className="ccs-shell__more">그 밖에 {m.more}개 — 오래전에 띄워 무슨 일인지 못 읽음</li>}
      </ul>
    </Card>
  );
}
