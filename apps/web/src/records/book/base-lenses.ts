// 기본 렌즈 — 렌즈 폴더(records/lenses/<id>/lens.tsx, D2-4·D2-5 몫)가 아직 없는 종류도 장부에 줄이 서도록 장부가 들고 있는 최소 렌즈.
// 같은 id 의 렌즈 폴더가 생기면 그 렌즈가 이긴다(lens-registry.ts). 여기는 core API 를 읽어 Entry 로 바꾸는 일과 기본 조판 정보(LineRaw)만 한다.
// Entry.id 는 「<core 앱 이름>:<기록 번호>」(entryId) — 갈라 넣기 결과(records.line 의 made {app,id})와 맞대어 방금 넣은 줄을 찾는다.
import { api as coreApi } from "../../api.ts";
import { customApi, photoFileUrl, photosApi, type CustomAppFull } from "../extra-api.ts";
import { rowOfCustom, rowSub, rowText } from "../custom/custom-flow.ts";
import { recordsApi, type CustomAppInfo, type RecordData } from "../records-api.ts";
import type { DateRange, Entry, LensDef } from "../lens-types.ts";
import { localParts, rangeText } from "./dates.ts";
import { DefaultLine, won, type LineRaw } from "./line.tsx";

/** 줄 id 꼴: 「ledger:12」 */
export const entryId = (app: string, id: number | string) => `${app}:${id}`;

/** core 기록 앱 → 렌즈 id */
export const APP_LENS: Record<string, string> = {
  ledger: "money",
  workout: "body",
  meal: "food",
  diary: "words",
  memo: "words",
  reading: "read",
  travel: "place",
  photos: "photo",
  videos: "seen",
};

const LIMIT = 2000;
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 기록의 시각: 그 칸(startTime)이 있으면 그것, 아니면 만든 때가 같은 날이면 그 시각 */
export function timeOf(date: string, createdAt: string | null | undefined, own?: unknown): string | undefined {
  const t = s(own);
  if (/^\d\d:\d\d/.test(t)) return t.slice(0, 5);
  const p = createdAt ? localParts(createdAt) : null;
  return p && p.date === date ? p.time : undefined;
}

function entryOf(app: string, lens: string, d: RecordData, date: string, title: string, raw: Omit<LineRaw, "app" | "record">, o: { time?: unknown; amount?: number } = {}): Entry {
  const time = timeOf(date, d.createdAt, o.time);
  return {
    id: entryId(app, d.id),
    lens,
    date,
    ...(time ? { time } : {}),
    title,
    ...(o.amount !== undefined ? { amount: o.amount } : {}),
    raw: { app, record: d, ...raw } satisfies LineRaw,
    ...(d.sourceLineId ? { pairId: `line:${d.sourceLineId}` } : {}),
  };
}

const list = async (app: string, r: DateRange) => (await recordsApi.list(app, { from: r.from, to: r.to, limit: LIMIT })).records;

// ── 돈 ─────────────────────────────
const KIND_WORD: Record<string, string> = { income: "수입", transfer: "이체", expense: "지출" };
export const isSpend = (e: Entry) => {
  const k = s((lineRaw(e).record as RecordData | undefined)?.kind);
  return e.lens === "money" && k !== "income" && k !== "transfer";
};
const lineRaw = (e: Entry): LineRaw => (e.raw && typeof e.raw === "object" ? (e.raw as LineRaw) : {});

const money: LensDef = {
  id: "money",
  label: "돈",
  grain: "--grain-money",
  order: 10,
  async load(r) {
    return (await list("ledger", r)).map((d) => {
      const kind = s(d.kind) || "expense";
      const amount = n(d.amount) ?? 0;
      const title = s(d.memo) || s(d.category) || KIND_WORD[kind] || "지출";
      const sub = [kind === "expense" ? "" : KIND_WORD[kind], s(d.category), s(d.method)].filter(Boolean).join(" · ");
      return entryOf("ledger", "money", d, s(d.date), title, { sub, trail: `${kind === "income" ? "+" : ""}${won(amount)}`, ...(kind === "income" ? { tone: "in" as const } : {}) }, { amount });
    });
  },
  Line: DefaultLine,
  dayValue: (es) => es.filter(isSpend).reduce((a, e) => a + (e.amount ?? 0), 0),
};

// ── 몸 ─────────────────────────────
export const durText = (sec: number | null) => {
  if (!sec) return "";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const r = Math.round(sec % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
export const paceText = (distanceM: number | null, sec: number | null) => {
  if (!distanceM || !sec) return "";
  const p = sec / (distanceM / 1000);
  return `${Math.floor(p / 60)}′${String(Math.round(p % 60)).padStart(2, "0")}″/km`;
};
const body: LensDef = {
  id: "body",
  label: "몸",
  grain: "--grain-body",
  order: 20,
  async load(r) {
    return (await list("workout", r)).map((d) => {
      const kind = s(d.kind);
      const fromWatch = s(d.source) === "health" || s(d.extId).startsWith("health:");
      let title = s(d.title) || "운동";
      let sub = "";
      let word = "운동";
      if (kind === "run") {
        const km = n(d.distanceM) ? (n(d.distanceM)! / 1000).toFixed(1) : "";
        title = ["달리기" + (km ? ` ${km}km` : ""), durText(n(d.durationS)), paceText(n(d.distanceM), n(d.durationS))].filter(Boolean).join(" · ");
        sub = s(d.title);
        word = "달리기";
      } else if (kind === "weight") {
        title = `웨이트 · ${s(d.title) || "근력"}`;
        sub = n(d.durationS) ? `${Math.round(n(d.durationS)! / 60)}분` : "";
        word = "웨이트";
      } else if (kind === "body") {
        const w = n(d.weightKg);
        title = w ? `체중 ${w.toFixed(1)}kg` : s(d.title) || "체성분";
        const fat = n(d.fatPct);
        sub = fat ? `체지방 ${fat.toFixed(1)}%` : "";
        word = "체중";
      }
      if (fromWatch) sub = [sub, "워치에서"].filter(Boolean).join(" · ");
      return entryOf("workout", "body", d, s(d.date), title, { sub, word }, { time: d.startTime });
    });
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 먹은 것 ─────────────────────────────
const SLOT: Record<string, string> = { breakfast: "아침", lunch: "점심", dinner: "저녁", snack: "간식" };
const food: LensDef = {
  id: "food",
  label: "먹은 것",
  grain: "--grain-food",
  order: 30,
  async load(r) {
    return (await list("meal", r)).map((d) => {
      const sub = [s(d.place), n(d.kcal) ? `${n(d.kcal)}kcal` : ""].filter(Boolean).join(" · ");
      return entryOf("meal", "food", d, s(d.date), s(d.food) || "먹은 것", { kicker: SLOT[s(d.slot)] ?? "", sub, word: SLOT[s(d.slot)] ?? "간식" });
    });
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 글(일기·메모) ─────────────────────────────
const plain = (md: string) =>
  md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[#>\-*\s]+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
const words: LensDef = {
  id: "words",
  label: "글",
  grain: "--grain-words",
  order: 40,
  async load(r) {
    const [diary, memo] = await Promise.all([list("diary", r), list("memo", r)]);
    return [
      ...diary.map((d) => entryOf("diary", "words", d, s(d.date), s(d.title) || "일기", { preview: plain(s(d.bodyMd)), serif: true, word: "일기", sub: [s(d.mood), s(d.place)].filter(Boolean).join(" · ") })),
      ...memo.filter((d) => s(d.date)).map((d) => entryOf("memo", "words", d, s(d.date), s(d.title) || plain(s(d.bodyMd)).slice(0, 40) || "메모", { sub: plain(s(d.bodyMd)).slice(0, 60), word: "메모" })),
    ];
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 읽은 것 ─────────────────────────────
const READ: Record<string, string> = { reading: "읽는 중", want: "읽고 싶음", done: "다 읽음", paused: "쉬는 중", dropped: "그만 읽음" };
const read: LensDef = {
  id: "read",
  label: "읽은 것",
  grain: "--grain-read",
  order: 50,
  async load(r) {
    return (await list("reading", r)).map((d) => entryOf("reading", "read", d, s(d.started) || s(d.finished), s(d.title) || "책", { serif: true, sub: [s(d.author), READ[s(d.status)] ?? ""].filter(Boolean).join(" · "), word: "독서" }));
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 사진 ─────────────────────────────
const photo: LensDef = {
  id: "photo",
  label: "사진",
  grain: "--grain-place",
  order: 60,
  async load(r) {
    const { photos } = await photosApi.list({ limit: 500 });
    const out: Entry[] = [];
    for (const p of photos) {
      const at = localParts(p.takenAt ?? p.createdAt);
      if (!at || at.date < r.from || at.date > r.to) continue;
      out.push({ id: entryId("photos", p.id), lens: "photo", date: at.date, time: at.time, title: p.caption || "사진", raw: { app: "photos", record: p, photos: [photoFileUrl(p.id)], word: "사진" } satisfies LineRaw });
    }
    return out;
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 다닌 곳 ─────────────────────────────
const place: LensDef = {
  id: "place",
  label: "다닌 곳",
  grain: "--grain-place",
  order: 70,
  async load(r) {
    return (await list("travel", r)).map((d) => entryOf("travel", "place", d, s(d.startDate), s(d.title) || s(d.place) || "다닌 곳", { sub: [rangeText(s(d.startDate), s(d.endDate) || null), s(d.place)].filter(Boolean).join(" · "), word: s(d.place) || "여행" }));
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 영상 글 ─────────────────────────────
const seen: LensDef = {
  id: "seen",
  label: "영상 글",
  grain: "--grain-seen",
  order: 80,
  async load(r) {
    const { posts } = await coreApi.videoPosts();
    return posts
      .filter((p) => p.created >= r.from && p.created <= r.to)
      .map((p) => ({ id: entryId("videos", `${p.folder}/${p.file}`), lens: "seen", date: p.created.slice(0, 10), title: p.title, raw: { app: "videos", record: p, sub: `${p.group} · 글 만들어짐`, word: "영상 글" } satisfies LineRaw }));
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 보관함(흐름·전부에 섞지 않음 — 값은 렌즈 폴더 vault 가 잠금 지면으로) ─────────────────────────────
const vault: LensDef = {
  id: "vault",
  label: "보관함",
  grain: "--ink-3",
  order: 1000,
  hidden: true,
  load: async () => [],
  Line: DefaultLine,
};

export const BASE_LENSES: LensDef[] = [money, body, food, words, read, photo, place, seen, vault];

// ── 내가 만든 렌즈(직접 만드는 기록) ─────────────────────────────
export function customLens(app: CustomAppInfo, i: number): LensDef {
  let full: CustomAppFull | null = null;
  return {
    id: `custom-${app.id}`,
    label: app.name,
    grain: "--ink-3",
    order: 100 + i,
    async load(r) {
      full ??= (await customApi.get(app.id)).app;
      const spec = full.spec;
      const { rows } = await customApi.rows(app.id);
      return rows
        .filter((x) => x.date && x.date >= r.from && x.date <= r.to)
        .map((x) => {
          const row = rowOfCustom(spec, x);
          const time = timeOf(x.date!, x.createdAt, x.data["time"]);
          return { id: entryId(`custom-${app.id}`, x.id), lens: `custom-${app.id}`, date: x.date!, ...(time ? { time } : {}), title: rowText(spec, row) || app.name, raw: { app: `custom-${app.id}`, record: x, sub: /^\d\d:\d\d$/.test(rowSub(spec, row)) ? "" : rowSub(spec, row), word: app.name } satisfies LineRaw };
        });
    },
    Line: DefaultLine,
    dayValue: (es) => es.length,
  };
}
