// 사진 화면의 데이터 흐름(U39 — 모모 nanalog photo.tsx·kit PhotoPicker 는 드라이브 사진이라 옮기지 않고, OTTO 사진 API(U24, data/photos)로 새로 짬).
// 올리기(여러 장 차례로, 실패는 장마다) · 기록에 붙이기/떼기(record_kind = 레지스트리 앱 이름, record_id = 줄 번호) · 캡션 · 지우기.
// 화면 밖 함수로 떼어 가짜 API 로 시험한다.
import { photosApi, type PhotoInfo, type PhotosApi } from "../extra-api.ts";
import { colsOf, rowOf } from "../model.ts";
import { cellText } from "../record-list.tsx";
import { recordsApi, type RecordAppInfo, type RecordData } from "../records-api.ts";

export interface UploadResult {
  added: PhotoInfo[];
  /** 이미 있던 사진(같은 바이트)이라 새로 안 만든 것 */
  same: PhotoInfo[];
  failed: { name: string; message: string }[];
}

/** 사진 고르기에서 받은 파일들을 차례로 올린다(한 장이 실패해도 나머지는 계속) */
export async function uploadPhotos(files: File[], api: Pick<PhotosApi, "upload"> = photosApi): Promise<UploadResult> {
  const out: UploadResult = { added: [], same: [], failed: [] };
  for (const f of files) {
    try {
      const r = await api.upload(f);
      (r.created ? out.added : out.same).push(r.photo);
    } catch (e) {
      out.failed.push({ name: f.name, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

/** 올린 결과 한 줄 알림 */
export function uploadNotice(r: UploadResult): string {
  const parts = [r.added.length ? `${r.added.length}장 올렸어요` : "", r.same.length ? `${r.same.length}장은 이미 있었어요` : "", r.failed.length ? `${r.failed.length}장은 못 올렸어요` : ""].filter(Boolean);
  return parts.join(", ") || "올릴 사진이 없어요";
}

/** 사진을 붙일 수 있는 앱 — 저장 표가 있는 레지스트리 앱(영상 글처럼 표 없는 앱은 뺀다) */
export const attachableApps = (registry: RecordAppInfo[]): RecordAppInfo[] => registry.filter((a) => a.table);

/** 기록 고르기 목록 줄 이름 — 날짜 · 제목 */
export function recordChoice(info: RecordAppInfo, d: RecordData): { id: number; label: string } {
  const row = rowOf(info, d);
  const cols = colsOf(info);
  const pick = (key?: string) => {
    const c = key ? cols.find((x) => x.key === key) : undefined;
    return c ? cellText(c, row.values[c.key]) : null;
  };
  const title = pick(info.titleField) ?? pick(cols.find((c) => c.kind === "text")?.key);
  return { id: d.id, label: [pick(info.dateField), title].filter(Boolean).join(" · ") || `${info.label} #${d.id}` };
}

/** 그 앱의 최근 기록 고르기 목록 */
export async function loadRecordChoices(info: RecordAppInfo, api: Pick<typeof recordsApi, "list"> = recordsApi): Promise<{ id: number; label: string }[]> {
  const r = await api.list(info.app, { limit: 100 });
  return r.records.map((d) => recordChoice(info, d)).sort((a, b) => b.id - a.id);
}

/** 붙이기 — 사진 하나 = 기록 하나 */
export const attachPhoto = (id: number, kind: string, recordId: number, api: Pick<PhotosApi, "patch"> = photosApi) => api.patch(id, { recordKind: kind, recordId });
/** 떼기 */
export const detachPhoto = (id: number, api: Pick<PhotosApi, "patch"> = photosApi) => api.patch(id, { recordKind: null, recordId: null });

/** 사진이 붙은 곳 글(「가계부 #12」) — 앱 이름은 레지스트리에서 */
export function attachedText(p: PhotoInfo, registry: RecordAppInfo[]): string | null {
  if (!p.recordKind || p.recordId == null) return null;
  const name = registry.find((a) => a.app === p.recordKind)?.label ?? p.recordKind;
  return `${name} #${p.recordId}`;
}

/** 브라우저가 못 그리는 형식(HEIC) — 썸네일 대신 이름 자리를 보인다 */
export const canPreview = (p: PhotoInfo) => p.ext !== "heic";
