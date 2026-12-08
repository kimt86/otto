// 시험용: main.ts 를 가짜 브리지(SDK 흉내)·가짜 시계로 돌린다(main.test.ts). 플러그인 번들에는 들어가지 않는다(main.ts 가 부르지 않음).
// 글라스로 가는 화면 호출(만들기·다시 짜기·글·그림)을 시각·칸 이름·내용과 함께 적고, 동시에 몇 개가 떠 있었는지 센다.
// 그림 내용은 가짜 그리기(main.test.ts 의 hud.ts 흉내)가 PNG 대신 이름표 글자("clock 00:01", "blank" …)를 넣어 보낸다.

export interface Call {
  at: number;
  end?: number;
  m: "create" | "rebuild" | "text" | "image";
  name?: string;
  /** 글: 보낸 글. 그림: 이름표. 만들기·다시 짜기: 칸 목록 */
  v: string;
  /** 만들기·다시 짜기의 그림 칸 수 */
  images?: number;
  /** 만들기·다시 짜기: 글 칸 [이름, 글]·그림 칸 이름 */
  page?: { text: [string, string][]; images: string[] };
}

/** 화면 호출 하나에 걸리는 가짜 시간(ms) — 블루투스가 느린 것을 흉내(그림 0.5초, 글 0.08초) */
export const DELAY = { create: 300, rebuild: 300, text: 80, image: 500 } as const;

type Handler = (e: unknown) => void;

const dec = new TextDecoder();
const label = (d: unknown) => (d instanceof Uint8Array ? dec.decode(d) : Array.isArray(d) ? dec.decode(new Uint8Array(d as number[])) : String(d));

export class FakeBridge {
  readonly calls: Call[] = [];
  readonly audio: boolean[] = [];
  readonly store = new Map<string, string>();
  /** 참이면 호출이 시간을 쓰지 않고 바로 끝난다(시험이 main.ts 를 읽어 들이는 동안) */
  instant = false;
  /** 호출 종류별 걸리는 시간(ms) — 시험이 느린 블루투스를 흉내 내려고 바꾼다 */
  readonly delay: Record<keyof typeof DELAY, number> = { ...DELAY };
  inflight = 0;
  maxInflight = 0;
  /** 글·그림 호출만 센 동시에 떠 있던 수(0.1.25 는 2 — 글과 그림이 겹쳐도 된다) */
  inflightTI = 0;
  maxInflightTI = 0;
  /** 종류별로 동시에 떠 있던 수 — 글끼리·그림끼리는 1 이어야 한다(기준 H3) */
  private readonly open = { create: 0, rebuild: 0, text: 0, image: 0 };
  readonly maxSame = { create: 0, rebuild: 0, text: 0, image: 0 };
  /** 만들기·다시 짜기가 다른 호출과 겹친 수(만들기·다시 짜기 중엔 글·그림이 기다린다) */
  pageOverlaps = 0;
  shutdowns = 0;
  event: Handler = () => {};
  status: Handler = () => {};

  private display<T>(m: Call["m"], c: Omit<Call, "at" | "m">, ret: T): Promise<T> {
    const e: Call = { at: Date.now(), m, ...c };
    this.calls.push(e);
    this.inflight++;
    this.maxInflight = Math.max(this.maxInflight, this.inflight);
    const ti = m === "text" || m === "image";
    if (ti) this.maxInflightTI = Math.max(this.maxInflightTI, ++this.inflightTI);
    const pageOpen = this.open.create + this.open.rebuild;
    if (pageOpen > 0 || (!ti && this.inflight > 1)) this.pageOverlaps++;
    this.maxSame[m] = Math.max(this.maxSame[m], ++this.open[m]);
    const done = () => {
      this.inflight--;
      this.open[m]--;
      if (ti) this.inflightTI--;
      e.end = Date.now();
    };
    if (this.instant) {
      done();
      return Promise.resolve(ret);
    }
    return new Promise((res) =>
      setTimeout(() => {
        done();
        res(ret);
      }, this.delay[m]),
    );
  }

  private page(a: { textObject?: { containerName?: string; content?: string }[]; imageObject?: { containerName?: string }[] }) {
    const text = (a.textObject ?? []).map((x): [string, string] => [x.containerName ?? "", x.content ?? ""]);
    const images = (a.imageObject ?? []).map((x) => x.containerName ?? "");
    return { v: [...text.map(([n, c]) => `${n}=${JSON.stringify(c)}`), ...images].join(" "), images: images.length, page: { text, images } };
  }

  getLocalStorage = async (k: string) => this.store.get(k) ?? "";
  setLocalStorage = async (k: string, v: string) => {
    this.store.set(k, v);
    return true;
  };
  createStartUpPageContainer = (a: never) => this.display("create", this.page(a), 0);
  rebuildPageContainer = (a: never) => this.display("rebuild", this.page(a), true);
  textContainerUpgrade = (a: { containerName?: string; content?: string }) => this.display("text", { name: a.containerName ?? "", v: a.content ?? "" }, true);
  updateImageRawData = (a: { containerName?: string; imageData?: unknown }) => this.display("image", { name: a.containerName ?? "", v: label(a.imageData) }, "success");
  audioControl = async (on: boolean) => {
    this.audio.push(on);
    return true;
  };
  onEvenHubEvent = (cb: Handler) => {
    this.event = cb;
    return () => {};
  };
  onDeviceStatusChanged = (cb: Handler) => {
    this.status = cb;
    return () => {};
  };
  getDeviceInfo = async () => null;
  /** 위치: 연속 받기를 켠 옵션들, 묻기에 줄 점, 연속 받기 알림 */
  locStarts: unknown[] = [];
  fix: unknown = null;
  location: Handler = () => {};
  startAppLocationUpdates = async (o: unknown) => {
    this.locStarts.push(o);
    return true;
  };
  getAppLocation = async () => this.fix;
  onAppLocationChanged = (cb: Handler) => {
    this.location = cb;
    return () => {};
  };
  shutDownPageContainer = async () => {
    this.shutdowns++;
    return true;
  };

  /** 지금 글라스에 보이는 것: 글 칸은 마지막 글, 그림 칸은 마지막 그림(만들기·다시 짜기 뒤엔 빈 칸 "empty") */
  screen(): { text: Record<string, string>; image: Record<string, string> } {
    const text: Record<string, string> = {};
    const image: Record<string, string> = {};
    for (const c of this.calls) {
      if (c.end === undefined) continue;
      if (c.m === "create" || c.m === "rebuild") {
        for (const k of Object.keys(image)) delete image[k];
        for (const k of Object.keys(text)) delete text[k];
        for (const [n, v] of c.page!.text) text[n] = v;
        for (const n of c.page!.images) image[n] = "empty";
      } else if (c.m === "text") text[c.name!] = c.v;
      else if (c.m === "image") image[c.name!] = c.v;
    }
    return { text, image };
  }
}

/** 이름표 그림(가짜 PNG) */
export const tag = (s: string) => new TextEncoder().encode(s);
