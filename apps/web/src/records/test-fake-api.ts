// 시험용 가짜 API(U37a) — fetch 를 바꿔 끼워 /api/records/*·/api/custom-apps 를 가짜 자료로 답한다. 부른 요청은 calls 에 남긴다.
// 레지스트리 모양은 core records/registry.ts CORE_APPS·운동·영상 글을 줄인 것(시험 자료 — 실제 계정·이름 없음).
import { vi } from "vitest";
import type { CustomAppInfo, RecordAppInfo, RecordData } from "./records-api.ts";

export const REGISTRY: RecordAppInfo[] = [
  {
    app: "ledger",
    label: "가계부",
    icon: "wallet",
    table: "rec_ledger",
    dateField: "date",
    daily: true,
    titleField: "memo",
    fields: [
      { key: "date", type: "date", label: "날짜", required: true },
      { key: "kind", type: "select", label: "종류", required: true, options: [{ value: "expense", label: "지출" }, { value: "income", label: "수입" }, { value: "transfer", label: "이체" }], default: "expense" },
      { key: "amount", type: "number", label: "금액", required: true, unit: "원" },
      { key: "category", type: "text", label: "범주", suggestions: ["식비", "교통"] },
      { key: "method", type: "text", label: "결제 수단" },
      { key: "memo", type: "text", label: "내용" },
      { key: "note", type: "longtext", label: "메모" },
    ],
  },
  {
    app: "diary",
    label: "일기",
    icon: "book-open",
    table: "rec_diary",
    dateField: "date",
    daily: true,
    titleField: "title",
    fields: [
      { key: "date", type: "date", label: "날짜", required: true },
      { key: "title", type: "text", label: "제목" },
      { key: "mood", type: "select", label: "기분", options: [{ value: "🙂", label: "🙂" }, { value: "😐", label: "😐" }] },
      { key: "place", type: "text", label: "장소" },
      { key: "people", type: "list", label: "사람" },
      { key: "tags", type: "list", label: "태그" },
      { key: "bodyMd", type: "markdown", label: "본문" },
    ],
  },
  { app: "calendar", label: "캘린더", icon: "calendar", table: "rec_calendar", dateField: "date", titleField: "title", endDateField: "endDate", fields: [{ key: "title", type: "text", label: "일정", required: true }, { key: "date", type: "date", label: "시작일", required: true }, { key: "startTime", type: "time", label: "시작 시각" }, { key: "endDate", type: "date", label: "종료일" }, { key: "endTime", type: "time", label: "종료 시각" }, { key: "place", type: "text", label: "장소" }, { key: "repeat", type: "select", label: "반복", options: [{ value: "weekly", label: "매주" }, { value: "monthly", label: "매달" }, { value: "yearly", label: "매년" }] }] },
  {
    app: "meal",
    label: "식사",
    icon: "utensils",
    table: "rec_meal",
    dateField: "date",
    titleField: "food",
    fields: [
      { key: "date", type: "date", label: "날짜", required: true },
      { key: "slot", type: "select", label: "끼니", options: [{ value: "breakfast", label: "아침" }, { value: "lunch", label: "점심" }, { value: "dinner", label: "저녁" }, { value: "snack", label: "간식" }] },
      { key: "food", type: "text", label: "메뉴" },
      { key: "rating", type: "rating", label: "만족도" },
      { key: "ledgerId", type: "ref", label: "가계부", ref: "ledger" },
    ],
  },
  { app: "reading", label: "독서", icon: "book", table: "rec_reading", dateField: "started", titleField: "title", fields: [{ key: "title", type: "text", label: "제목", required: true }, { key: "started", type: "date", label: "시작일" }] },
  { app: "travel", label: "여행", icon: "plane", table: "rec_travel", dateField: "startDate", endDateField: "endDate", titleField: "title", fields: [{ key: "title", type: "text", label: "여행", required: true }, { key: "startDate", type: "date", label: "시작일", required: true }, { key: "endDate", type: "date", label: "종료일" }] },
  { app: "memo", label: "메모", icon: "sticky-note", table: "rec_memo", dateField: "date", titleField: "title", fields: [{ key: "title", type: "text", label: "제목" }, { key: "tags", type: "list", label: "라벨" }, { key: "color", type: "select", label: "색", options: [{ value: "yellow", label: "노랑" }] }, { key: "pinned", type: "bool", label: "고정", default: false }, { key: "date", type: "date", label: "날짜" }, { key: "bodyMd", type: "markdown", label: "내용" }] },
  { app: "workout", label: "운동", icon: "dumbbell", table: "rec_workout", dateField: "date", titleField: "title", fields: [{ key: "date", type: "date", label: "날짜", required: true }, { key: "title", type: "text", label: "이름" }, { key: "durationS", type: "duration", label: "시간" }] },
  { app: "videos", label: "영상 글", icon: "video", dateField: "created", titleField: "title", fields: [{ key: "title", type: "text", label: "제목" }, { key: "created", type: "date", label: "글 만든 날" }] },
];

export const CUSTOM: CustomAppInfo[] = [
  { id: 3, name: "물 마시기", spec: { hue: "sky", desc: "하루 물" }, archivedAt: null },
  { id: 4, name: "옛 앱", spec: {}, archivedAt: "2026-11-01T00:00:00.000Z" },
];

export interface Call {
  method: string;
  path: string;
  body: unknown;
}

export interface FakeApi {
  calls: Call[];
  records: Map<string, RecordData[]>;
  fetch: ReturnType<typeof vi.fn>;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** 가짜 API 를 fetch 로 건다. lineAnswer 로 한 줄 결과를 바꿀 수 있다 */
export function installFakeApi(o: { lineAnswer?: (text: string) => Response; gaps?: { app: string; label: string }[] } = {}): FakeApi {
  const calls: Call[] = [];
  const records = new Map<string, RecordData[]>();
  let nextId = 100;
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://otto.test");
    const method = (init?.method ?? "GET").toUpperCase();
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : (init?.body ?? null);
    calls.push({ method, path: url.pathname + url.search, body });
    const p = url.pathname;
    if (p === "/api/records/apps") return json(200, { apps: REGISTRY });
    if (p === "/api/custom-apps") return json(200, { apps: CUSTOM });
    if (p === "/api/records/gaps") return json(200, { date: url.searchParams.get("date"), gaps: o.gaps ?? [{ app: "ledger", label: "가계부" }, { app: "diary", label: "일기" }] });
    if (p === "/api/records/line" && method === "POST") {
      const text = (body as { text: string }).text;
      if (o.lineAnswer) return o.lineAnswer(text);
      return json(201, {
        line: { id: 7, text, via: "text", receivedAt: "2026-12-08T03:00:00.000Z", status: "applied" },
        made: [
          { app: "ledger", id: 11, text: "가계부(지출 12,000원 식비 김치찌개)" },
          { app: "meal", id: 12, text: "식사(점심 김치찌개)" },
        ],
        notice: "가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요",
        records: [],
      });
    }
    const undo = /^\/api\/records\/line\/(\d+)\/undo$/.exec(p);
    if (undo && method === "POST") return json(200, { line: { id: Number(undo[1]), text: "", via: "text", receivedAt: "", status: "undone" }, deleted: 2, notice: "되돌렸어요 — 기록 2개를 지웠어요" });
    const one = /^\/api\/records\/([a-z-]+)\/(\d+)$/.exec(p);
    if (one) {
      const list = records.get(one[1]!) ?? [];
      const at = list.findIndex((r) => r.id === Number(one[2]));
      if (at < 0) return json(404, { error: "not_found" });
      if (method === "DELETE") {
        list.splice(at, 1);
        return json(200, { ok: true });
      }
      if (method === "PATCH") {
        Object.assign(list[at]!, (body as { fields: object }).fields);
        return json(200, { record: list[at] });
      }
      return json(200, { record: list[at] });
    }
    const app = /^\/api\/records\/([a-z-]+)$/.exec(p);
    if (app) {
      const list = records.get(app[1]!) ?? [];
      records.set(app[1]!, list);
      if (method === "POST") {
        const r = { id: nextId++, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", ...(body as { fields: object }).fields } as RecordData;
        list.push(r);
        return json(201, { record: r });
      }
      return json(200, { records: list });
    }
    return json(404, { error: "not_found", message: `가짜 API 에 없는 길 ${p}` });
  });
  vi.stubGlobal("fetch", fn);
  return { calls, records, fetch: fn };
}
