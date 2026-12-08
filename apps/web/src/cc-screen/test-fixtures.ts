// 시험용 세션(작업 #44 시험들이 같이 씀)
import type { CcSession } from "../api.ts";

export const ses = (sessionId: string, state: CcSession["state"], o: Partial<CcSession> = {}): CcSession => ({
  host: "mbp",
  sessionId,
  pane: null,
  title: "",
  name: sessionId,
  cwd: "/Users/a/Projects/momo",
  state,
  stateAt: "2026-10-21T00:00:00Z",
  lastPrompt: null,
  lastPromptAt: null,
  lastMessage: null,
  lastMessageAt: null,
  lastError: null,
  viaHerdr: true,
  startedAt: "2026-10-21T00:00:00Z",
  updatedAt: "2026-10-21T01:00:00Z",
  endedAt: null,
  hostConnected: true,
  ...o,
});
