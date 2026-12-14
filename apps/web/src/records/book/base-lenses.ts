// 기본 렌즈 — 렌즈 폴더(records/lenses/<id>/lens.tsx, D2-4·D2-5 몫)가 아직 없는 종류도 장부에 줄이 서도록 장부가 들고 있는 최소 렌즈.
// 같은 id 의 렌즈 폴더가 생기면 그 렌즈가 이긴다(lens-registry.ts). 여기는 core API 를 읽어 Entry 로 바꾸는 일과 기본 조판 정보(LineRaw)만 한다.
// Entry.id 는 「<core 앱 이름>:<기록 번호>」(entryId) — 갈라 넣기 결과(records.line 의 made {app,id})와 맞대어 방금 넣은 줄을 찾는다.
import { customApi, photoFileUrl, photosApi, type CustomAppFull } from "../extra-api.ts";
import { rowOfCustom, rowSub, rowText } from "../custom/custom-flow.ts";
import { recordsApi, type CustomAppInfo, type RecordData } from "../records-api.ts";
import type { DateRange, Entry, LensDef } from "../lens-types.ts";
import { localParts, rangeText } from "./dates.ts";
import { DefaultLine, won, type LineRaw } from "./line.tsx";
import { t } from "../../i18n.ts";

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
};

const LIMIT = 2000;
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 기록의 시각: 그 칸(startTime)이 있으면 그것, 아니면 만든 때가 같은 날이면 그 시각 */
export function timeOf(date: string, createdAt: string | null | undefined, own?: unknown): string | undefined {
  const ownTime = s(own);
  if (/^\d\d:\d\d/.test(ownTime)) return ownTime.slice(0, 5);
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
const KIND_WORD: Record<string, string> = {
  get income() {
    return t("records.kindIncome");
  },
  get transfer() {
    return t("records.kindTransfer");
  },
  get expense() {
    return t("records.bookSpend");
  },
};
export const isSpend = (e: Entry) => {
  const k = s((lineRaw(e).record as RecordData | undefined)?.kind);
  return e.lens === "money" && k !== "income" && k !== "transfer";
};
const lineRaw = (e: Entry): LineRaw => (e.raw && typeof e.raw === "object" ? (e.raw as LineRaw) : {});

const money: LensDef = {
  id: "money",
  get label() {
    return t("records.lensMoney");
  },
  grain: "--grain-money",
  order: 10,
  async load(r) {
    return (await list("ledger", r)).map((d) => {
      const kind = s(d.kind) || "expense";
      const amount = n(d.amount) ?? 0;
      const title = s(d.memo) || s(d.category) || KIND_WORD[kind] || t("records.bookSpend");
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
  get label() {
    return t("records.lensBody");
  },
  grain: "--grain-body",
  order: 20,
  async load(r) {
    return (await list("workout", r)).map((d) => {
      const kind = s(d.kind);
      const fromWatch = s(d.source) === "health" || s(d.extId).startsWith("health:");
      let title = s(d.title) || t("records.calSrcWorkout");
      let sub = "";
      let word = t("records.calSrcWorkout");
      if (kind === "run") {
        const km = n(d.distanceM) ? (n(d.distanceM)! / 1000).toFixed(1) : "";
        title = [t("records.wRun") + (km ? ` ${km}km` : ""), durText(n(d.durationS)), paceText(n(d.distanceM), n(d.durationS))].filter(Boolean).join(" · ");
        sub = s(d.title);
        word = t("records.wRun");
      } else if (kind === "weight") {
        title = `${t("records.calWeights")} · ${s(d.title) || t("records.wStrength")}`;
        sub = n(d.durationS) ? t("records.wMinutes", { m: Math.round(n(d.durationS)! / 60) }) : "";
        word = t("records.calWeights");
      } else if (kind === "body") {
        const w = n(d.weightKg);
        title = w ? t("records.calWeightKg", { kg: w.toFixed(1) }) : s(d.title) || t("records.calBody");
        const fat = n(d.fatPct);
        sub = fat ? t("records.wFat", { pct: fat.toFixed(1) }) : "";
        word = t("records.wWeight");
      }
      if (fromWatch) sub = [sub, t("records.wFromWatch")].filter(Boolean).join(" · ");
      return entryOf("workout", "body", d, s(d.date), title, { sub, word }, { time: d.startTime });
    });
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 먹은 것 ─────────────────────────────
const SLOT: Record<string, string> = {
  get breakfast() {
    return t("records.slotBreakfast");
  },
  get lunch() {
    return t("records.slotLunch");
  },
  get dinner() {
    return t("records.slotDinner");
  },
  get snack() {
    return t("records.slotSnack");
  },
};
const food: LensDef = {
  id: "food",
  get label() {
    return t("records.lensFood");
  },
  grain: "--grain-food",
  order: 30,
  async load(r) {
    return (await list("meal", r)).map((d) => {
      const sub = [s(d.place), n(d.kcal) ? `${n(d.kcal)}kcal` : ""].filter(Boolean).join(" · ");
      return entryOf("meal", "food", d, s(d.date), s(d.food) || t("records.lensFood"), { kicker: SLOT[s(d.slot)] ?? "", sub, word: SLOT[s(d.slot)] ?? SLOT.snack! });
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
  get label() {
    return t("records.lensWords");
  },
  grain: "--grain-words",
  order: 40,
  async load(r) {
    const [diary, memo] = await Promise.all([list("diary", r), list("memo", r)]);
    return [
      ...diary.map((d) => entryOf("diary", "words", d, s(d.date), s(d.title) || t("records.writingDiary"), { preview: plain(s(d.bodyMd)), serif: true, word: t("records.writingDiary"), sub: [s(d.mood), s(d.place)].filter(Boolean).join(" · ") })),
      ...memo.filter((d) => s(d.date)).map((d) => entryOf("memo", "words", d, s(d.date), s(d.title) || plain(s(d.bodyMd)).slice(0, 40) || t("records.writingMemo"), { sub: plain(s(d.bodyMd)).slice(0, 60), word: t("records.writingMemo") })),
    ];
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 읽은 것 ─────────────────────────────
const READ: Record<string, string> = {
  get reading() {
    return t("records.stReading");
  },
  get want() {
    return t("records.stWant");
  },
  get done() {
    return t("records.stDone");
  },
  get paused() {
    return t("records.stPaused");
  },
  get dropped() {
    return t("records.stDropped");
  },
};
const read: LensDef = {
  id: "read",
  get label() {
    return t("records.lensRead");
  },
  grain: "--grain-read",
  order: 50,
  async load(r) {
    return (await list("reading", r)).map((d) => entryOf("reading", "read", d, s(d.started) || s(d.finished), s(d.title) || t("records.calBook"), { serif: true, sub: [s(d.author), READ[s(d.status)] ?? ""].filter(Boolean).join(" · "), word: t("records.calSrcReading") }));
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 사진 ─────────────────────────────
const photo: LensDef = {
  id: "photo",
  get label() {
    return t("records.lensPhoto");
  },
  grain: "--grain-place",
  order: 60,
  async load(r) {
    const { photos } = await photosApi.list({ limit: 500 });
    const out: Entry[] = [];
    for (const p of photos) {
      const at = localParts(p.takenAt ?? p.createdAt);
      if (!at || at.date < r.from || at.date > r.to) continue;
      out.push({ id: entryId("photos", p.id), lens: "photo", date: at.date, time: at.time, title: p.caption || t("records.lensPhoto"), raw: { app: "photos", record: p, photos: [photoFileUrl(p.id)], word: t("records.lensPhoto") } satisfies LineRaw });
    }
    return out;
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 다닌 곳 ─────────────────────────────
const place: LensDef = {
  id: "place",
  get label() {
    return t("records.lensPlace");
  },
  grain: "--grain-place",
  order: 70,
  async load(r) {
    return (await list("travel", r)).map((d) => entryOf("travel", "place", d, s(d.startDate), s(d.title) || s(d.place) || t("records.lensPlace"), { sub: [rangeText(s(d.startDate), s(d.endDate) || null), s(d.place)].filter(Boolean).join(" · "), word: s(d.place) || t("records.calSrcTravel") }));
  },
  Line: DefaultLine,
  dayValue: (es) => es.length,
};

// ── 보관함(흐름·전부에 섞지 않음 — 값은 렌즈 폴더 vault 가 잠금 지면으로) ─────────────────────────────
const vault: LensDef = {
  id: "vault",
  get label() {
    return t("records.lensVault");
  },
  grain: "--ink-3",
  order: 1000,
  hidden: true,
  load: async () => [],
  Line: DefaultLine,
};

export const BASE_LENSES: LensDef[] = [money, body, food, words, read, photo, place, vault];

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
