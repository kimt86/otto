// 시험용 세션(작업 #44 시험들이 같이 씀)
import type { CcSession } from "../api.ts";

export const ses = (sessionId: string, state: CcSession["state"], o: Partial<CcSession> = {}): CcSession => ({
  host: "mbp",
  sessionId,
  pane: null,
  title: "",
  name: sessionId,
  cwd: "/Users/a/Projects/otto",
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

/** 낱말 줄: [이름, 막힘, 오른쪽 낱말] */
export const choiceLines = (h: string) =>
  [...h.matchAll(/<button type="button" class="ccs-mline__in"( disabled="")?[^>]*><span class="ccs-mline__label t-body-strong">([^<]+)<\/span>(?:<span class="ccs-mline__hint t-caption">[^<]*<\/span>)?(?:<span class="ccs-mline__aside t-caption">([^<]+)<\/span>)?/g)].map((m) => [m[2], !!m[1], m[3] ?? ""]);

