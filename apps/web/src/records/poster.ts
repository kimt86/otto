// 첨부 동영상 첫 장면 기억(U37a — 모모 nanalog/poster.ts 를 옮김).
// 기록 본문의 동영상은 같은 출처 주소(/api/photos/…)의 <video preload="metadata"> 로 첫 장면을 그리는데, 그대로 두면 기록을 열 때마다 앞 구간을 다시 받는다.
// 첫 장면을 브라우저 캐시(POSTER_CACHE)에 JPEG 로, 이 브라우저가 못 푸는 형식이면 「없음」 표시를 둬서 다음엔 서버에 묻지 않는다. 캐시가 막힌 곳(사생활 보호 창)은 늘 동영상으로.
// 바꾼 것: 모모는 나날로그 lib google.ts 의 PHOTO_CACHE(드라이브 사진 캐시 — 구글 연결 해제 때 함께 지움)를 같이 썼다. OTTO 는 구글을 거치지 않으므로 이 파일의 캐시 이름을 따로 둔다.

/** 첫 장면을 담는 브라우저 캐시 이름 */
export const POSTER_CACHE = "otto-record-posters-v1";

/** image: 기억한 첫 장면(blob 주소) · none: 이 브라우저가 못 푸는 파일이라 그림 없음 · load: 동영상으로 첫 장면을 받아 그린다 */
export type Poster = { kind: "image"; url: string } | { kind: "none" } | { kind: "load" };

const NONE_TYPE = "application/x-otto-no-poster";
const keyOf = (id: string) => `/__poster/${encodeURIComponent(id)}`;
const seen = new Map<string, Poster>();

async function cache(): Promise<Cache | null> {
  try {
    return typeof caches === "undefined" ? null : await caches.open(POSTER_CACHE);
  } catch {
    return null;
  }
}

/** 기억한 첫 장면 — 없으면 load */
export async function cachedPoster(id: string): Promise<Poster> {
  const known = seen.get(id);
  if (known) return known;
  const c = await cache();
  const hit = c ? await c.match(keyOf(id)).catch(() => undefined) : undefined;
  if (!hit) return { kind: "load" };
  const p: Poster = hit.headers.get("content-type") === NONE_TYPE ? { kind: "none" } : { kind: "image", url: URL.createObjectURL(await hit.blob()) };
  seen.set(id, p);
  return p;
}

/** 첫 장면(JPEG) 또는 null(못 푸는 형식 — 「없음」)을 기억한다 */
export async function savePoster(id: string, frame: Blob | null): Promise<void> {
  const c = await cache();
  if (!c) return;
  const res = frame ? new Response(frame, { headers: { "content-type": frame.type || "image/jpeg" } }) : new Response("", { headers: { "content-type": NONE_TYPE } });
  await c.put(keyOf(id), res).catch(() => undefined);
}

/** 지금 보이는 장면을 JPEG 로(같은 출처 동영상이라 캔버스가 막히지 않는다). 못 그리면 null */
export function grabFrame(v: HTMLVideoElement, maxWidth = 640): Promise<Blob | null> {
  const w = v.videoWidth;
  const h = v.videoHeight;
  if (!w || !h) return Promise.resolve(null);
  const scale = Math.min(1, maxWidth / w);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const g = canvas.getContext("2d");
  if (!g) return Promise.resolve(null);
  try {
    g.drawImage(v, 0, 0, canvas.width, canvas.height);
  } catch {
    return Promise.resolve(null);
  }
  return new Promise((res) => canvas.toBlob((b) => res(b), "image/jpeg", 0.8));
}

/** 시험용 — 이 창에서 기억한 것을 비운다 */
export function resetPosters(): void {
  seen.clear();
}
