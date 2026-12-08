// 앱 화면(가계부·일기·캘린더·메모 — U37b)이 같이 쓰는 데이터 흐름: 한 번에 읽기 · 저장(새 기록 POST / 있던 기록은 바뀐 칸만 PATCH) · 읽기 훅.
// 모모는 앱마다 useAppFile(구글 시트 찾기·캐시)이었다. OTTO 는 기록 원본이 DB 한 곳이라 GET /api/records/:app 한 번이면 된다.
import { useCallback, useEffect, useState } from "react";
import { AuthError } from "../api.ts";
import { createRecord, missing, saveChanged, tidy } from "./col-form.tsx";
import { errText } from "./kit.tsx";
import { colsOf, rowOf, type Col, type Row, type Values } from "./model.ts";
import { recordsApi, type RecordAppInfo } from "./records-api.ts";
import { useRecordDelete } from "./record-delete.tsx";

/** 앱 기록 전부(한 번에 5000개까지 — 1인용 기록 앱에 충분, 가설) */
export async function loadRows(info: RecordAppInfo, api: Pick<typeof recordsApi, "list"> = recordsApi): Promise<Row[]> {
  const r = await api.list(info.app, { limit: 5000 });
  return r.records.map((d) => rowOf(info, d));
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
  return { rows, error, reading, reload };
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
