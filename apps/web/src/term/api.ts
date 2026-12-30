// 지킴이 터미널(O-120) 부르기 — 약속은 docs/ref/own-terminal.md §3 「웹이 부를 것」.
import type { TermInfo } from "@otto/shared";
import { call } from "../api.ts";

export type { TermInfo };

export interface TermHost {
  host: string;
  connected: boolean;
  /** 거짓이면 그 기기에 지킴이가 없거나 못 읽는 중 — 새 터미널을 열지 못한다 */
  available: boolean;
  terms: TermInfo[];
}

export interface NewTerm {
  session?: string;
  cwd?: string;
  command?: string;
  label?: string;
  cols: number;
  rows: number;
  key?: string;
}

export interface SignalChange {
  file: string;
  created: boolean;
  deleted: boolean;
  added: string[];
  removed: string[];
}
export interface SignalPlan {
  ok: true;
  state: "on" | "partial" | "off" | "broken";
  files: string[];
  changes: SignalChange[];
  token: string;
}

const enc = encodeURIComponent;
const paneAt = (host: string, pane: string) => `/api/cc/terms/${enc(host)}/${enc(pane)}`;
const signalAt = (host: string, agent: string) => `/api/agents/${enc(host)}/${enc(agent)}/signals`;

export const termsApi = {
  list: () => call<{ hosts: TermHost[] }>("/api/cc/terms"),
  create: (host: string, body: NewTerm) => call<{ ok: true; pane: string }>(`/api/cc/terms/${enc(host)}`, { method: "POST", body: JSON.stringify(body) }),
  rename: (host: string, pane: string, label: string) => call<{ ok: true }>(paneAt(host, pane), { method: "PATCH", body: JSON.stringify({ label }) }),
  end: (host: string, pane: string) => call<{ ok: true }>(paneAt(host, pane), { method: "DELETE" }),
  ticket: (host: string, pane: string) => call<{ token: string; path: string }>(`${paneAt(host, pane)}/ticket`, { method: "POST", body: "{}" }),
  signalPlan: (host: string, agent: string, on: boolean) => call<SignalPlan>(`${signalAt(host, agent)}?on=${on ? 1 : 0}`),
  setSignal: (host: string, agent: string, on: boolean, token: string) => call<SignalPlan>(signalAt(host, agent), { method: "POST", body: JSON.stringify({ on, token }) }),
};

/** 같은 누름이 두 번 가도 하나만 열리게 하는 임의 글 */
export const pressKey = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
