// 기록을 날짜로 보기(O-64)의 데이터 층 — core /api/records/period(records/period.ts).
//   GET  /api/records/period/:kind/:at           하루(items) · 주·달·해(days + summary, refreshing 이면 뒤에서 쓰는 중 → records.summary 이벤트)
//   POST /api/records/period/:kind/:at/refresh   요약을 지금 다시(기다림)
import { useEffect, useState } from "react";
import { call } from "../../api.ts";
import { onData } from "../../live-data.ts";

export type PeriodKind = "day" | "week" | "month" | "year";

export interface PeriodItem {
  date: string;
  time: string | null;
  source: "record" | "custom" | "heard" | "todo" | "photo" | "situation";
  app: string;
  kind: string;
  title: string;
  detail: string | null;
  weight: number;
  ref: string;
  end?: string;
}
export interface Highlight {
  date: string;
  text: string;
  ref?: string;
}
export interface PeriodSummaryView {
  headline: string;
  highlights: Highlight[];
  from: "otto" | "rule";
  at: number;
}
export interface DayLine {
  date: string;
  count: number;
  top: string[];
}
export interface PeriodView {
  kind: PeriodKind;
  key: string;
  start: string;
  end: string;
  prev: string;
  next: string;
  current: boolean;
  counts: { records: number; heard: number; todos: number; photos: number; days: number };
  items: PeriodItem[];
  days: DayLine[];
  summary: PeriodSummaryView | null;
  refreshing: boolean;
}

const enc = encodeURIComponent;
export const periodApi = {
  view: (kind: PeriodKind, at: string) => call<PeriodView>(`/api/records/period/${kind}/${enc(at)}`),
  refresh: (kind: PeriodKind, at: string) => call<PeriodView>(`/api/records/period/${kind}/${enc(at)}/refresh`, { method: "POST" }),
};
export type PeriodApi = typeof periodApi;

/** 하루 지면에서 렌즈 줄이 아닌 core 줄 — 들은 대화·끝낸 할 일·일정(캘린더는 렌즈가 아니라 달 한 장에만 있었다) */
export const isDayExtra = (x: PeriodItem) => x.source === "heard" || x.source === "todo" || (x.source === "record" && x.app === "calendar");

/** 하루 흐름(O-66 — 안경 「지금 상황」 줄을 밤에 정리한 한 장, title = 머리 문장 · detail = 시간 순 줄) */
export const daySituation = (v: PeriodView | null, day: string): PeriodItem | null =>
  v?.kind === "day" && v.key === day ? (v.items.find((x) => x.source === "situation") ?? null) : null;

/** 들은 대화 줄이 가는 곳(core ref talk:<번호>) */
export const talkHref = (ref: string): string | null => (ref.startsWith("talk:") ? `#/heard/talks/${enc(ref.slice(5))}` : null);

/**
 * 구간 보기 훅. rev(기록 바뀜)·records.summary(요약을 다 씀)·todos.changed(끝낸 할 일) 가 오면 다시 읽는다.
 * 다시 읽는 동안에는 앞 자료를 그대로 둔다(지면이 비었다 다시 차지 않게).
 */
export function usePeriod(kind: PeriodKind | null, at: string, rev: number, api: PeriodApi = periodApi) {
  const key = kind ? `${kind}|${at}` : "";
  const [state, setState] = useState<{ key: string; view: PeriodView | null; failed: boolean } | null>(null);
  const [bump, setBump] = useState(0);
  useEffect(() => {
    if (!kind) return;
    return onData((e) => {
      if (e.type === "todos.changed") setBump((b) => b + 1);
      else if (e.type === "records.summary" && e.data.kind === kind && e.data.key === at) setBump((b) => b + 1);
    });
  }, [kind, at]);
  useEffect(() => {
    if (!kind) return;
    let live = true;
    api
      .view(kind, at)
      .then((view) => live && setState({ key, view, failed: false }))
      .catch(() => live && setState((s) => ({ key, view: s?.key === key ? s.view : null, failed: true })));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rev, bump]);
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    if (!kind || busy) return;
    setBusy(true);
    try {
      const view = await api.refresh(kind, at);
      setState({ key, view, failed: false });
    } catch {
      /* 그대로 */
    } finally {
      setBusy(false);
    }
  };
  const cur = state?.key === key ? state : null;
  return { view: cur?.view ?? null, failed: !!cur?.failed, loaded: !!cur, refresh, busy };
}
