// 머문 곳 이름 붙이기(소리 상황 2단계, research/2026-10-27-소리-상황/조사.md 3-1): Kakao Local API.
//   - 좌표 → 행정동(coord2regioncode, region_type H)과 반경 안 가장 가까운 장소(카테고리 검색, 여러 갈래 중 가장 가까운 것).
//   - 키는 Keychain(otto-kakao-rest-key) → core 가 읽어 넘긴다. 키를 출력·기록하지 않는다.
//   - 무료 한도: 각 API 하루 10만 건(사용자 계정에서 카카오맵을 처음 켠 앱). 체류점에만, 같은 자리(약 50m 칸)는 캐시라 하루 수백 건 아래.
//   - 보내는 것: 머문 곳 가운데 좌표뿐(언제·누가는 안 보냄).

/** 가까운 장소를 찾을 갈래(Kakao category_group_code) — 주차장·주유소·중개업소·어린이집은 뺐다 */
export const CATEGORIES = ["CE7", "FD6", "SW8", "HP8", "PM9", "CS2", "MT1", "BK9", "AC5", "SC4", "PO3", "CT1", "AT4", "AD5"] as const;
/** 머문 곳 가운데에서 이만큼 안의 장소만 */
export const RADIUS_M = 60;
const TIMEOUT_MS = 5000;

export interface PlaceName {
  /** 행정동 이름(예: 역삼1동), 전체 주소 이름 */
  region: string | null;
  regionFull: string | null;
  /** 가장 가까운 장소(없으면 null) */
  place: string | null;
  category: string | null;
  distance: number | null;
  /** 다음으로 가까운 후보 이름(최대 2개) */
  others: string[];
}

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class KakaoLocal {
  private readonly key: string;
  private readonly fetch: Fetch;

  constructor(o: { key: string; fetch?: Fetch }) {
    this.key = o.key;
    this.fetch = o.fetch ?? (globalThis.fetch as unknown as Fetch);
  }

  private async get(path: string, q: Record<string, string>): Promise<Record<string, unknown>> {
    const url = `https://dapi.kakao.com${path}?${new URLSearchParams(q).toString()}`;
    const r = await this.fetch(url, { headers: { Authorization: `KakaoAK ${this.key}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    // 오류 글에 키가 섞이지 않게 상태 번호만
    if (!r.ok) throw new Error(`Kakao ${path} ${r.status}`);
    return (await r.json()) as Record<string, unknown>;
  }

  /** 좌표 하나의 이름. 행정동은 늘, 장소는 반경 안에 있을 때만 */
  async name(lat: number, lon: number): Promise<PlaceName> {
    const xy = { x: String(lon), y: String(lat) };
    const reg = await this.get("/v2/local/geo/coord2regioncode.json", xy);
    const h = docs(reg).find((d) => d.region_type === "H") ?? docs(reg)[0];
    const found: { name: string; category: string; distance: number }[] = [];
    for (const code of CATEGORIES) {
      const r = await this.get("/v2/local/search/category.json", { ...xy, category_group_code: code, radius: String(RADIUS_M), sort: "distance", size: "3" });
      for (const d of docs(r)) {
        const distance = Number(d.distance);
        if (typeof d.place_name === "string" && Number.isFinite(distance))
          found.push({ name: d.place_name, category: typeof d.category_group_name === "string" ? d.category_group_name : code, distance });
      }
    }
    found.sort((a, b) => a.distance - b.distance);
    const best = found[0] ?? null;
    return {
      region: typeof h?.region_3depth_name === "string" && h.region_3depth_name ? h.region_3depth_name : null,
      regionFull: typeof h?.address_name === "string" ? h.address_name : null,
      place: best?.name ?? null,
      category: best?.category ?? null,
      distance: best ? Math.round(best.distance) : null,
      others: [...new Set(found.slice(1).map((f) => f.name))].filter((n) => n !== best?.name).slice(0, 2),
    };
  }
}

const docs = (r: Record<string, unknown>) => (Array.isArray(r.documents) ? (r.documents as Record<string, unknown>[]) : []);
