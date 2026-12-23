// LIVE 「흐름」(O-92) — core live/service.ts 와 같은 모양(바꾸면 둘 다). GET /api/live?date=
import { wallClock } from "@otto/shared/tz";
import { call } from "../api.ts";
import type { CommandRunView } from "./commands.tsx";

export const LIVE_KINDS = ["voice", "noti", "link", "work", "money", "aside"] as const;
export type LiveKind = (typeof LIVE_KINDS)[number];
export interface LiveItem {
  id: string;
  kind: LiveKind;
  at: string;
  hour: number;
  who: string;
  text: string;
  sub: string;
  href: string | null;
  quiet: boolean;
}
export interface LiveNeed {
  type: "question" | "candidate";
  id: number;
  at: string;
  who: string;
  text: string;
}
export interface LiveDay {
  date: string;
  prev: string | null;
  next: string | null;
  items: LiveItem[];
  hours: { h: number; text: string }[];
  writing: boolean;
  needs: LiveNeed[];
}

export const liveApi = {
  day: (date?: string | null) => call<LiveDay>(`/api/live${date ? `?date=${date}` : ""}`),
  closeQuestion: (id: number) => call<{ ok: boolean }>(`/api/phone-notify/reads/${id}/close`, { method: "POST" }),
};

/** 펼친 묶음의 줄: 들어온 것 또는 「오토야」 말 명령(되돌리기) */
export type FlowRow = { k: "item"; at: string; i: LiveItem } | { k: "run"; at: string; r: CommandRunView };
export interface FlowHour {
  h: number;
  text: string;
  kinds: { kind: LiveKind; rows: FlowRow[] }[];
}

/** 하루 → 시간마다(새 시간 위), 묶음 안도 새 것 위. 말 명령은 「말」에 든다 */
export function flowHours(d: Pick<LiveDay, "items" | "hours"> | null, runs: readonly CommandRunView[]): FlowHour[] {
  const by = new Map<number, Map<LiveKind, FlowRow[]>>();
  const put = (h: number, kind: LiveKind, row: FlowRow) => {
    const m = by.get(h) ?? new Map<LiveKind, FlowRow[]>();
    by.set(h, m.set(kind, [...(m.get(kind) ?? []), row]));
  };
  for (const i of d?.items ?? []) put(i.hour, i.kind, { k: "item", at: i.at, i });
  for (const r of runs) if (r.createdAt && r.notice.trim()) put(wallClock(Date.parse(r.createdAt)).getUTCHours(), "voice", { k: "run", at: r.createdAt, r });
  const text = new Map((d?.hours ?? []).map((x) => [x.h, x.text]));
  return [...by]
    .sort((a, b) => b[0] - a[0])
    .map(([h, m]) => ({ h, text: text.get(h) ?? "", kinds: LIVE_KINDS.flatMap((kind) => (m.has(kind) ? [{ kind, rows: m.get(kind)!.sort((a, b) => (a.at < b.at ? 1 : -1)) }] : [])) }));
}

/** 그 종류에서 가장 새것(광고·꺼진 방 같은 조용한 것은 빼고) */
export const latestOf = (d: Pick<LiveDay, "items"> | null, kind: LiveKind): LiveItem | null => (d?.items ?? []).filter((i) => i.kind === kind && !i.quiet).at(-1) ?? null;
