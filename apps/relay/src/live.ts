// 세션 화면 진행 상태 읽기(1차 A+C, caps cc.live): core 의 live 명령 → 그 pane 이 정말 Claude Code 인지 다시 확인 →
// 화면을 ANSI 째 읽어 parseLive 로 풀고, 푼 값(LiveState)만 돌려준다. 화면 원문은 돌려주지도 기록하지도 않는다.
// 질문·권한 창이 떠 있으면 최근 줄을 더 읽어 창 바로 위 Claude 답 글만 풀어(parsePendingReply) pendingReply 로 붙인다 —
// Claude Code 가 창이 떠 있는 동안 그 답을 기록 파일에 쓰지 않아서(2026-10-30). 못 읽으면 그 칸만 뺀다.
// core 가 실행 중 서브 에이전트 id 를 실어 보내면 그 기록 끝의 마지막 도구를 subagents 로 붙인다(2026-11-01 G7, subagent-tools.ts) — 못 읽으면 그 칸만 뺀다.
// 읽기만 한다(키를 보내지 않음). 다른 pane·셸은 읽지 않는다(agent 가 claude 가 아니면 거절).
import { ansiCells, dialogStart, LIVE_PENDING_LINES, LiveState, parseLive, parsePendingReply, type LiveShell, type LiveSubagent } from "@otto/shared";
import type { PaneInfo } from "./terminal.ts";
import { t as tr } from "./i18n.ts";

export interface LiveHerdr {
  paneInfo(pane: string): Promise<PaneInfo | null>;
  readVisibleAnsi(pane: string): Promise<string>;
  readRecentText(pane: string, lines: number): Promise<string>;
}

export type LiveResult = { ok: true; live: LiveState } | { ok: false; error: string };

/**
 * subagents: 실행 중 서브 에이전트의 지금 도구를 읽는 함수(main.ts 가 세션 기록 폴더로 만든다). 없으면 그 칸 없음
 * shells: 세션 기록에서 지금 도는 쉘·모니터를 읽는 함수(shell-tasks.ts, 2026-11-02). 화면과 맞춰 거른다(mergeShells)
 */
export async function readLive(herdr: LiveHerdr, pane: string, o: { subagents?: () => Promise<LiveSubagent[]>; shells?: () => Promise<LiveShell[]> } = {}): Promise<LiveResult> {
  let info: PaneInfo | null;
  try {
    info = await herdr.paneInfo(pane);
  } catch {
    return { ok: false, error: tr("relay.livePaneInfoFailed") };
  }
  if (!info) return { ok: false, error: tr("relay.liveNoPane") };
  // 읽기 직전에 다시 본다: 세션이 끝나 셸만 남았거나 다른 프로그램이면 읽지 않는다
  if (info.agent !== "claude") return { ok: false, error: tr("relay.liveNotClaude") };
  let ansi: string;
  try {
    ansi = await herdr.readVisibleAnsi(pane);
  } catch {
    return { ok: false, error: tr("relay.liveScreenFailed") };
  }
  const parsed: LiveState = parseLive(ansi);
  // 지금 화면에 질문·권한 창이 보일 때만 최근 줄을 더 읽는다(평소 읽기는 그대로 한 번)
  const visible = ansiCells(ansi).map((row) => row.map((c) => c.ch).join(""));
  if (dialogStart(visible) >= 0) {
    try {
      const reply = parsePendingReply(await herdr.readRecentText(pane, LIVE_PENDING_LINES));
      if (reply) parsed.pendingReply = reply;
    } catch {
      // 답 글만 빠진다(진행 상태는 그대로 보낸다)
    }
  }
  if (o.subagents) {
    try {
      const subs = await o.subagents();
      if (subs.length) parsed.subagents = subs;
    } catch {
      // 서브 에이전트 줄만 빠진다
    }
  }
  if (o.shells) {
    try {
      const shells = mergeShells(await o.shells(), parsed);
      if (shells.length) parsed.shells = shells;
    } catch {
      // 쉘 줄만 빠진다
    }
  }
  const live = LiveState.safeParse(parsed);
  return live.success ? { ok: true, live: live.data } : { ok: false, error: tr("relay.liveBadShape") };
}

/**
 * 기록에서 찾은 쉘·모니터를 화면과 맞춘다: 앞쪽 명령은 화면이 일하는 중일 때만(끊긴 차례의 결과 없는 명령을 버림),
 * 뒤쪽은 화면이 말하는 수(bgCount)만큼 최근 것만(세션을 다시 켜 사라진 것·끝남 알림을 못 본 것을 버림). 화면에 수가 없으면 기록 그대로.
 */
export function mergeShells(found: readonly LiveShell[], live: Pick<LiveState, "busy" | "bgCount">): LiveShell[] {
  const keep = (kind: LiveShell["kind"], n: number | undefined) => {
    const bg = found.filter((s) => s.background && s.kind === kind);
    return n === undefined ? bg : bg.slice(Math.max(0, bg.length - n));
  };
  const bgKept = new Set([...keep("shell", live.bgCount?.shells), ...keep("monitor", live.bgCount?.monitors)]);
  return found.filter((s) => (s.background ? bgKept.has(s) : live.busy));
}
