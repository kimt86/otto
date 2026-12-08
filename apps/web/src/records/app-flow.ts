// 앱 화면(가계부·일기·캘린더·메모 — U37b)이 같이 쓰는 데이터 흐름: 한 번에 읽기 · 저장(새 기록 POST / 있던 기록은 바뀐 칸만 PATCH) · 읽기 훅.
// 모모는 앱마다 useAppFile(구글 시트 찾기·캐시)이었다. OTTO 는 기록 원본이 DB 한 곳이라 GET /api/records/:app 한 번이면 된다.
import { useCallback, useEffect, useRef, useState } from "react";
import { AuthError } from "../api.ts";
import { createRecord, missing, saveChanged, tidy } from "./col-form.tsx";
import { editing, errText } from "./kit.tsx";
import { liveRefresh, recordsEventFor, RECORDS_LIVE, type LiveOptions, type LiveRefresh } from "../live-data.ts";
import { colsOf, rowOf, type Col, type Row, type Values } from "./model.ts";
import { recordsApi, type RecordAppInfo } from "./records-api.ts";
import { useRecordDelete } from "./record-delete.tsx";

/** core 목록 한 번 최대 줄 수(apps/core records store·custom list 의 상한과 같게) */
export const PAGE_LIMIT = 5000;

/** 앱 기록 전부 — 한 쪽(5000줄)이 꽉 차면 offset 으로 끝까지 이어 읽는다(G1-3 advisor: 가계부 잔액은 처음부터 쌓는 셈이라
 *  최신 5000줄만 읽으면 오래된 줄(가져온 「기초 잔액 → 계정」 이체 등)이 빠져 잔액이 알림 없이 틀린다). 덜 찬 쪽이 오면 끝. */
export async function loadRows(info: RecordAppInfo, api: Pick<typeof recordsApi, "list"> = recordsApi): Promise<Row[]> {
  const out: Row[] = [];
  for (let offset = 0; ; ) {
    const r = await api.list(info.app, offset ? { limit: PAGE_LIMIT, offset } : { limit: PAGE_LIMIT });
    for (const d of r.records) out.push(rowOf(info, d));
    if (r.records.length < PAGE_LIMIT) return out;
    offset += r.records.length;
  }
}

/** 양식 저장 — 꼭 채울 칸이 비었으면 까닭 글, 아니면 서버에 쓰고 null. 있던 기록은 바뀐 칸만 PATCH(바뀐 게 없으면 서버에 가지 않는다) */
export async function saveForm(info: RecordAppInfo, row: Row | null, values: Values, cols: Col[] = colsOf(info), api: Pick<typeof recordsApi, "create" | "patch"> = recordsApi): Promise<string | null> {
  const v = tidy(cols, values);
  const why = missing(cols, v);
  if (why.length) return why[0]!;
  if (row) await saveChanged(info.app, row.id, row.values, v, cols, api);
  else await createRecord(info.app, v, cols, api);
  return null;
}

/** 앱 기록 읽기 훅 — rows 는 읽기 전 null */
export function useAppRows(info: RecordAppInfo, onError: (e: unknown) => void) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const reload = useCallback(async () => {
    setReading(true);
    try {
      setRows(await loadRows(info));
      setError(null);
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      setError(errText(e));
    } finally {
      setReading(false);
    }
  }, [info, onError]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useRecordsLive(info.app, reload);
  return { rows, error, reading, reload };
}

/**
 * 열린 기록 앱 화면이 core 변경 이벤트에 다시 읽기(G3-2): records.changed 는 이 앱일 때만, records.line 은 이 앱에 넣었거나 되돌렸을 때.
 * 고치는 중인 입력 창(양식 시트·문서 편집 — data-nl-editing)이 열려 있으면 닫힐 때까지 미룬다(쓰던 글을 덮지 않게).
 */
export function useRecordsLive(app: string, reload: () => unknown): void {
  const run = useRef(reload);
  run.current = reload;
  useEffect(() => {
    const r = recordsLive({ app, reload: () => run.current() });
    return () => r.stop();
  }, [app]);
}

/** useRecordsLive 의 몸(시험이 가짜 이벤트·타이머로 부른다). 돌아오기는 화면마다 useReloadOnReturn 이 따로 한다 */
export function recordsLive(o: { app: string; reload: () => unknown; busy?: () => boolean } & Pick<LiveOptions, "target" | "setTimer" | "clearTimer" | "wait">): LiveRefresh {
  const { app, reload, busy = editing, ...rest } = o;
  return liveRefresh({ ...rest, types: RECORDS_LIVE, match: (e) => recordsEventFor(app, e), busy, run: reload, visibility: null });
}

/** 밀어 지우기(6초 되돌리기) — 앱 화면마다 같은 모양 */
export function useAppDelete(info: RecordAppInfo, noun: string, unit: string, reload: () => Promise<void>) {
  return useRecordDelete<Row>({
    noun,
    unit,
    keyOf: (r) => r.id,
    commit: async (items) => {
      for (const r of items) await recordsApi.remove(info.app, r.id);
    },
    reload,
  });
}
