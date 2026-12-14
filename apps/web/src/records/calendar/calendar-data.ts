// 캘린더에 얹을 것 읽기(G1-2 — 모모 calendar/cal-data.ts useRecords·useCustomRows 와 google-events.ts useGoogleEvents 자리). 읽기만 한다.
// 모모는 화면이 구글 시트·구글 캘린더를 바로 불렀다. OTTO 는 core API 만(no-google.test):
//   GET /api/records/:app?from&to&limit     일기·운동·식사·여행(보이는 달력 범위), 독서는 완독일로 골라야 해서 범위 없이(시작일 칸으로 범위가 걸리므로)
//   GET /api/custom-apps/:id/rows?from&to   날짜 칸이 있는 직접 만든 앱
//   GET /api/calendar/events?from&to        Google 캘린더 기본 캘린더(core 가 읽어 한국 날짜로 잘라 줌 — 늘 200 {connected, events, truncated, error?})
// 하나가 실패해도 나머지는 보인다(그 까닭은 notes 한 줄씩). Google 이 연결 안 됐으면 기록만 + 안내 한 줄 — 오류가 아니다.
import { useEffect, useState } from "react";
import { AuthError, call, NotFoundError } from "../../api.ts";
import { errText } from "../model.ts";
import { t } from "../../i18n.ts";
import { rowOf } from "../model.ts";
import { recordsApi, type CustomAppInfo, type RecordAppInfo } from "../records-api.ts";
import { OVERLAY_APPS, type CustomPart, type Overlay, type OutsideEvent } from "./calendar-model.ts";

/** Google 칸 상태 — off: 연결 안 됨(기록만), on: 읽음, error: 연결은 됐는데 못 읽음 */
export type OutsideState = { state: "off" } | { state: "on"; truncated: boolean } | { state: "error"; message: string };

export interface Overlays {
  src: Overlay;
  custom: CustomPart[];
  google: OutsideEvent[];
  outside: OutsideState;
  /** 못 읽은 기록 앱(한 줄씩) */
  notes: string[];
}

export const EMPTY_OVERLAYS: Overlays = { src: {}, custom: [], google: [], outside: { state: "off" }, notes: [] };

interface Api {
  list: (typeof recordsApi)["list"];
  customRows: (id: number, from: string, to: string) => Promise<{ rows: { id: number; date: string | null }[] }>;
  outside: (from: string, to: string) => Promise<{ connected: boolean; events: OutsideEvent[]; truncated?: boolean; error?: string }>;
}

const enc = encodeURIComponent;
export const realApi: Api = {
  list: recordsApi.list,
  customRows: (id, from, to) => call(`/api/custom-apps/${id}/rows?from=${enc(from)}&to=${enc(to)}&limit=500`),
  outside: (from, to) => call(`/api/calendar/events?from=${enc(from)}&to=${enc(to)}`),
};

const HUE_NAME = /^[a-z]+$/;
const customColor = (c: CustomAppInfo) => (typeof c.spec.hue === "string" && HUE_NAME.test(c.spec.hue) ? `var(--hue-c-${c.spec.hue}, var(--seal))` : "var(--seal)");

/**
 * [from, to] 에 얹을 것 전부 — registry 는 기록 레지스트리(GET /api/records/apps), customs 는 직접 만든 앱 목록.
 * 로그인 만료(AuthError)만 던진다(화면이 로그인으로 보냄). 그 밖 실패는 그 칸만 비우고 notes·outside 에 까닭.
 */
export async function loadOverlays(registry: RecordAppInfo[], customs: CustomAppInfo[], from: string, to: string, api: Api = realApi): Promise<Overlays> {
  const infos = OVERLAY_APPS.map((app) => registry.find((r) => r.app === app && r.table)).filter((x): x is RecordAppInfo => !!x);
  const dated = customs.filter((c) => !c.archivedAt && typeof c.spec.date === "string" && c.spec.date);
  const [recs, cus, out] = await Promise.all([
    Promise.allSettled(infos.map((info) => api.list(info.app, info.app === "reading" ? { limit: 5000 } : { from, to, limit: 5000 }))),
    Promise.allSettled(dated.map((c) => api.customRows(c.id, from, to))),
    api.outside(from, to).then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    ),
  ]);
  const auth = [...recs, ...cus].find((r) => r.status === "rejected" && r.reason instanceof AuthError) as PromiseRejectedResult | undefined;
  if (auth) throw auth.reason;
  if (!out.ok && out.e instanceof AuthError) throw out.e;

  const res: Overlays = { src: {}, custom: [], google: [], outside: { state: "off" }, notes: [] };
  recs.forEach((r, i) => {
    const info = infos[i]!;
    if (r.status === "fulfilled") res.src[info.app as keyof Overlay] = r.value.records.map((d) => rowOf(info, d));
    else res.notes.push(t("records.calReadFailed", { name: info.label, why: errText(r.reason) }));
  });
  cus.forEach((r, i) => {
    const c = dated[i]!;
    if (r.status === "fulfilled") res.custom.push({ id: c.id, name: c.name, color: customColor(c), dates: r.value.rows.map((x) => x.date) });
    else res.notes.push(t("records.calReadFailed", { name: c.name, why: errText(r.reason) }));
  });
  if (out.ok) {
    if (!out.v.connected) res.outside = { state: "off" };
    else if (out.v.error) res.outside = { state: "error", message: out.v.error };
    else {
      res.google = out.v.events;
      res.outside = { state: "on", truncated: !!out.v.truncated };
    }
  } else if (out.e instanceof NotFoundError) res.outside = { state: "off" }; // 옛 core·Google 모듈 없음
  else res.outside = { state: "error", message: errText(out.e) };
  return res;
}

/** Google 칸 안내 한 줄(없으면 null) */
export function outsideNote(o: OutsideState): string | null {
  if (o.state === "off") return t("records.calGoogleOff");
  if (o.state === "error") return t("records.calGoogleError", { why: o.message });
  return o.truncated ? t("records.calGoogleTruncated") : null;
}

/** 보이는 범위가 바뀌거나 nonce 가 오르면 다시 읽는다. 읽기 전·실패 때는 빈 것(일정 기록만 보임) */
export function useOverlays(registry: RecordAppInfo[], customs: CustomAppInfo[], from: string, to: string, nonce: number, onError: (e: unknown) => void) {
  const [v, setV] = useState<Overlays>(EMPTY_OVERLAYS);
  const [loading, setLoading] = useState(false);
  const regKey = registry.map((r) => r.app).join(",");
  const cusKey = customs.map((c) => `${c.id}:${String(c.spec.date ?? "")}:${c.archivedAt ?? ""}`).join(",");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    loadOverlays(registry, customs, from, to)
      .then((x) => alive && setV(x))
      .catch((e: unknown) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        setV({ ...EMPTY_OVERLAYS, notes: [t("records.calOthersFailed", { why: errText(e) })] });
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 앱 목록은 이름·날짜 칸이 바뀔 때만
  }, [regKey, cusKey, from, to, nonce]);
  return { ...v, loading };
}
