// 노래 알아맞히기 AudD(https://docs.audd.io/) 한 번 묻기 — 음악 찾기(g2/song.ts)가 쓴다.
//   - 보내는 것: 12초 WAV(16kHz 모노) + market=kr(Apple Music 한국 상점 표기 — 한국 곡 이름을 한글로 받으려고) + return=apple_music.
//   - 답: 맞힌 곡 하나 또는 null. 확신도는 표준 요청에 없다(조사 AudD-한국곡.md 4장) — 틀린 곡은 song.ts 가 두 번 연달아로 거른다.
//   - 키는 Keychain(otto-audd-api-token) → core 가 읽어 넘긴다. 오류 글에 키를 넣지 않는다.

export interface SongHit {
  artist: string;
  title: string;
  album: string | null;
  /** AudD 곡 쪽(lis.tn) 또는 Apple Music 주소 */
  link: string | null;
}

type Fetch = (url: string, init: { method: string; body: FormData; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

const URL = "https://api.audd.io/";
const TIMEOUT_MS = 20_000;
const RATE = 16_000;

/** 16kHz 모노 s16le → WAV 파일 바이트 */
export function wavOf(pcm: Int16Array, rate = RATE): Uint8Array<ArrayBuffer> {
  const data = pcm.length * 2;
  const buf = new ArrayBuffer(44 + data);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + data, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, data, true);
  new Int16Array(buf, 44).set(pcm);
  return new Uint8Array(buf);
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** AudD 답 읽기: 맞힌 곡(Apple Music 표기를 먼저), 못 맞혔으면 null. 오류 답이면 던진다 */
export function parseAudd(j: unknown): SongHit | null {
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  if (o.status !== "success") {
    const e = (o.error && typeof o.error === "object" ? o.error : {}) as Record<string, unknown>;
    throw new Error(`AudD 오류 ${String(e.error_code ?? "?")}`); // i18n-ignore — 서버 기록
  }
  const r = o.result && typeof o.result === "object" ? (o.result as Record<string, unknown>) : null;
  if (!r) return null;
  const am = r.apple_music && typeof r.apple_music === "object" ? (r.apple_music as Record<string, unknown>) : {};
  const artist = str(am.artistName) ?? str(r.artist);
  const title = str(am.name) ?? str(r.title);
  if (!artist || !title) return null;
  return { artist, title, album: str(am.albumName) ?? str(r.album), link: str(r.song_link) ?? str(am.url) };
}

export class AudD {
  private readonly token: string;
  private readonly fetch: Fetch;

  constructor(o: { token: string; fetch?: Fetch }) {
    this.token = o.token;
    this.fetch = o.fetch ?? (globalThis.fetch as unknown as Fetch);
  }

  async recognize(pcm: Int16Array): Promise<SongHit | null> {
    const f = new FormData();
    f.set("api_token", this.token);
    f.set("return", "apple_music");
    f.set("market", "kr");
    f.set("file", new Blob([wavOf(pcm)], { type: "audio/wav" }), "clip.wav");
    const r = await this.fetch(URL, { method: "POST", body: f, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`AudD HTTP ${r.status}`);
    return parseAudd(await r.json());
  }
}
