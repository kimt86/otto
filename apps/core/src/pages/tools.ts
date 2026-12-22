// 주제 쪽·기록 셈 도구(O-72): 비서 도구 묶음 pages(읽기 + OTTO 자신의 쓰기 direct)와 MCP 읽기 도구.
// i18n-ignore-file — 도구 설명·결과(모델이 읽는 글) — 지시문 정책대로 한국어(MCP 설명은 영어)
import { z } from "zod";
import { fail, text, ottoTool, type OttoTool } from "../agent/registry.ts";
import { ToolError, type Json, type McpExtraTool } from "../mcp/server.ts";
import { KIND_LABEL, type SourceKind } from "../sources/store.ts";
import { footnoted } from "./body.ts";
import { lintText } from "./lint.ts";
import { MergeError } from "./merge.ts";
import { metricsText } from "./metrics.ts";
import { recordStats, STATS_GROUPS, statsText, type RecordPanel, type StatsQuery } from "./records.ts";
import type { PagesService } from "./service.ts";
import { PAGE_KINDS, type Page } from "./store.ts";

export const PAGES_GROUP = "pages";
export const PAGES_GUIDE =
  "주제 쪽(pages) — OTTO 가 사람·프로젝트·주제·곳마다 정리해 둔 쪽. 「X 에 대해 아는 것」, 사람·프로젝트·일의 지난 이야기를 물으면 먼저 pages_search → page_read 로 쪽을 읽고, 모자라면 sources_search 로 조각을 더 본다. 쪽의 [n] 근거를 답에 인용한다(근거 없는 줄은 OTTO 의 추론이라고 말한다). " +
  "기록 숫자(식비 추이·운동 볼륨·몸무게 등)는 records_stats 로 실제로 센다 — 숫자를 어림하지 않는다. " +
  "대화에 「받았어 — ○○에 붙였어」·「밤에 쪽 n개를 고쳤어」 같은 줄이 있다. 사용자가 「그건 다른 주제야」·「○○ 쪽이야」라고 하면 pages_recent 로 무엇을 가리키는지 찾고 page_move_source 로 옮긴다. 「만들어」·「합쳐」·「아니」는 pages_recent 의 제안 번호로 page_proposal_decide(합치기를 받으면 실제로 합친다). 「합친 거 되돌려」·「그 둘은 다른 거야」는 pages_recent 의 합치기 번호로 page_merge_undo. 정리 상태·겹친 쪽을 물으면 pages_health. " +
  "사용자가 쪽 내용을 바로잡아 주면 page_note 로 그 말을 사용자 줄로 남긴다(밤 다시 쓰기가 그대로 둔다). 새 쪽을 스스로 만들지 않는다.";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function pageOf(svc: PagesService, ref: string | number): Page | null {
  if (typeof ref === "number" || /^\d+$/.test(String(ref))) return svc.pages.resolve(Number(ref));
  return svc.pages.byName(String(ref)) ?? (svc.search(String(ref), 1)[0] ? svc.pages.get(svc.search(String(ref), 1)[0]!.id) : null);
}

export function panelText(r: RecordPanel): string {
  const unit = (v: number | null) => (v === null ? "" : r.unit === "won" ? ` · ${Math.round(v).toLocaleString("en-US")}원` : r.unit === "km" ? ` · ${v}km` : "");
  return `${r.label}${Object.keys(r.filter).length ? ` ${JSON.stringify(r.filter)}` : ""}: 지난 30일 ${r.last30.count}줄${unit(r.last30.sum)} (그 앞 30일 ${r.prev30.count}줄${unit(r.prev30.sum)}), 전체 ${r.total}줄. 최근: ${r.recent.map((x) => `${x.date} ${x.line}`).join(" / ") || "없음"}`;
}

/** 쪽 → 모델이 읽는 글(근거는 각주) */
export function pageText(svc: PagesService, p: Page): string {
  const v = svc.view(p.id)!;
  const byMarker = new Map(v.cites.map((c) => [c.marker, c]));
  const { text: body, notes } = footnoted(p.body, (t, id) => {
    const c = byMarker.get(`${t}:${id}`);
    if (!c) return "(근거 없음)";
    if (c.kind === "fact") return `기억 · ${c.at} · ${c.title}`;
    return `${KIND_LABEL[c.kind as SourceKind] ?? c.kind} · ${c.at.slice(0, 10)} · ${c.title.slice(0, 80)}${c.url ? ` · ${c.url}` : ""} (자료 ${c.id})`;
  });
  return [
    `# ${p.title} (${p.kind}, 쪽 ${p.id})`,
    p.aliases.length > 1 ? `다른 이름: ${p.aliases.filter((a) => a !== p.title).join(", ")}` : "",
    p.summary,
    body || "(아직 정리 전 — 붙은 자료는 sources_search 로)",
    p.userLines.length ? `사용자가 쓴 줄: ${p.userLines.length}개` : "",
    v.records.length ? `## 기록(코드가 셈)\n${v.records.map(panelText).join("\n")}` : "",
    v.links.length ? `이어진 쪽: ${v.links.map((l) => `${l.title}(${l.id})${l.relation ? ` — ${l.relation}` : ""}`).join(", ")}` : "",
    `붙은 자료 ${v.page.sourceCount}개${v.page.pendingCount ? `(아직 반영 전 ${v.page.pendingCount}개)` : ""}`,
    notes.length ? `근거:\n${notes.map((n, i) => `[${i + 1}] ${n}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const statsInput = {
  app: z.string().min(1).describe("ledger(가계부) workout(운동) meal(식사) travel reading diary memo custom:<앱 id>"),
  field: z.string().optional().describe("셀 칸: count(기본) · ledger amount · workout distance_km duration_min volume_kg reps set_weight_kg weight_kg fat_pct muscle_kg hr · meal kcal protein_g"),
  op: z.enum(["sum", "avg", "count", "max", "min"]).optional().describe("기본: field 가 있으면 sum, 없으면 count"),
  group: z.enum(STATS_GROUPS).optional().describe("묶음: none day week month(기본) year category method kind exercise slot place"),
  from: z.string().regex(DAY).optional().describe("이 날부터(YYYY-MM-DD)"),
  to: z.string().regex(DAY).optional().describe("이 날까지(그날 포함)"),
  kind: z.string().optional().describe("ledger: expense(가계부 amount 기본) income transfer · workout: run weight body other. 여럿이면 쉼표(run,weight)"),
  category: z.string().optional().describe("가계부 갈래(식비·교통 …)"),
  slot: z.enum(["breakfast", "lunch", "dinner", "snack"]).optional().describe("식사 끼니"),
  terms: z.array(z.string()).optional().describe("메모·글에 든 낱말(OR)"),
  limit: z.number().int().min(1).max(400).optional(),
};

export function pageTools(svc: PagesService): OttoTool[] {
  return [
    ottoTool({
      kind: "read",
      name: "pages_search",
      description: "주제 쪽(사람·프로젝트·주제·곳) 찾기. 이름·별칭·요약·본문으로. 결과의 번호로 page_read.",
      input: { query: z.string().min(1).max(200) },
      run: async ({ query }) => {
        const hits = svc.search(query, 8);
        return text(hits.length ? hits.map((h) => `[${h.id}] ${h.title} (${h.kind}, 자료 ${h.sourceCount}) — ${h.summary}`).join("\n") : "(맞는 쪽 없음 — sources_search 로 찾는다)");
      },
    }),
    ottoTool({
      kind: "read",
      name: "page_read",
      description: "주제 쪽 하나 읽기(요약·본문·근거 각주·기록 칸 숫자·이어진 쪽). page 는 번호나 이름.",
      input: { page: z.union([z.number().int(), z.string().min(1)]) },
      run: async ({ page }) => {
        const p = pageOf(svc, page);
        return p ? text(pageText(svc, p)) : fail("그런 쪽이 없다 — pages_search 로 찾는다");
      },
    }),
    ottoTool({
      kind: "read",
      name: "records_stats",
      description: "기록 앱 숫자를 실제로 센다(읽기만, 보관함은 못 셈): 기간·갈래·운동 종목별 합·평균·개수. 예: 지난달 식비 추이 = app ledger, field amount, category 식비, group week. 올해 운동 볼륨 = app workout, field volume_kg, from 2026-01-01, group month.",
      input: statsInput,
      run: async (a) => {
        try {
          return text(statsText(recordStats(svc.pages.db, a as StatsQuery)));
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
      },
    }),
    ottoTool({
      kind: "read",
      name: "pages_recent",
      description: "최근에 쪽에 붙인 자료(자료 번호·붙은 쪽)와 사용자에게 물을 제안(새 쪽·합치기, 제안 번호). 「그건 다른 주제야」·「만들어」를 받을 때 무엇을 가리키는지 찾는다.",
      input: {},
      run: async () => {
        const att = svc.recentAttachments(10).map((a) => `자료 ${a.sourceId} · ${a.kind} · ${a.at.slice(0, 16)} · ${a.title.slice(0, 60)} → ${a.pages.map((p) => `${p.title}(${p.id})`).join(", ")}`);
        const props = svc.proposals().map((p) => `제안 ${p.id} · ${p.kind === "new" ? `새 쪽 「${p.title}」(${p.pageKind})` : `합치기 「${p.pageTitle}」 ← 「${p.otherTitle}」`} — ${p.reason}`);
        const ms = svc.merges(5).map((m) => `합치기 ${m.id} · ${m.createdAt.slice(0, 16)} · 「${m.keep.title}」 ← 「${m.gone.title}」${m.undoneAt ? " (되돌림)" : m.undoable ? "" : " (되돌릴 수 없음)"}`);
        return text([`최근 붙임:\n${att.join("\n") || "(없음)"}`, `열린 제안:\n${props.join("\n") || "(없음)"}`, `최근 합치기:\n${ms.join("\n") || "(없음)"}`].join("\n\n"));
      },
    }),
    ottoTool({
      kind: "direct",
      name: "page_move_source",
      description: "사용자가 「그건 다른 주제야」라고 한 자료를 옮긴다: from 쪽에서 떼고 to 쪽(번호나 이름, 없으면 떼기만)에 붙인다. 고친 것은 다음 붙이기 판단의 예시가 된다. 두 쪽은 밤에 다시 쓴다.",
      input: {
        source_id: z.number().int(),
        from_page: z.union([z.number().int(), z.string()]).optional(),
        to_page: z.union([z.number().int(), z.string()]).optional(),
        note: z.string().max(200).optional().describe("사용자가 한 말"),
      },
      run: async ({ source_id, from_page, to_page, note }) => {
        const to = to_page !== undefined ? pageOf(svc, to_page) : null;
        if (to_page !== undefined && !to) return fail(`「${to_page}」 쪽이 없다 — 새 쪽은 만들지 않는다. 사용자에게 어느 쪽인지 다시 묻는다.`);
        const froms = from_page !== undefined ? [pageOf(svc, from_page)].filter((p): p is Page => !!p) : svc.pages.pagesOfSource(source_id).filter((p) => p.id !== to?.id);
        if (!froms.length && !to) return fail("옮길 붙임이 없다");
        for (const f of froms) svc.pages.move(source_id, f.id, null, note ?? "");
        if (to) svc.pages.move(source_id, null, to.id, note ?? "");
        return text(`자료 ${source_id}: ${froms.map((f) => f.title).join(", ") || "-"} 에서 뗌${to ? ` → ${to.title} 에 붙임` : ""}. 밤에 다시 쓴다.`);
      },
    }),
    ottoTool({
      kind: "direct",
      name: "page_note",
      description: "사용자가 바로잡거나 알려 준 내용을 쪽에 사용자 줄로 남긴다(밤 다시 쓰기가 지우지 않는다). 사용자 말을 짧은 한 줄로.",
      input: { page: z.union([z.number().int(), z.string().min(1)]), line: z.string().min(2).max(300) },
      run: async ({ page, line }) => {
        const p = pageOf(svc, page);
        if (!p) return fail("그런 쪽이 없다");
        const head = "## 내가 알려 준 것";
        const l = `- ${line.replace(/\[(c|f):\d+\]/g, "").trim()}`;
        const body = p.body.includes(head) ? p.body.replace(head, `${head}\n${l}`) : `${p.body.trim()}\n\n${head}\n${l}`.trim();
        svc.edit(p.id, body);
        return text(`${p.title} 쪽에 남김: ${l}`);
      },
    }),
    ottoTool({
      kind: "direct",
      name: "page_proposal_decide",
      description: "사용자가 답한 제안(새 쪽·합치기)을 받거나 버린다. 제안 번호는 pages_recent.",
      input: { proposal_id: z.number().int(), accept: z.boolean() },
      run: async ({ proposal_id, accept }) => {
        const id = svc.decide(proposal_id, accept);
        return text(accept ? (id ? `받음 — 쪽 ${id}. 밤에 다시 쓴다.` : "그 제안이 없거나 이미 정했다") : "버림");
      },
    }),
    ottoTool({
      kind: "direct",
      name: "page_merge_undo",
      description: "받았던 합치기를 되돌린다(사용자가 「그 둘은 다른 거야」·「합친 거 되돌려」라고 할 때). 합치기 번호는 pages_recent. 붙임·다른 이름·기록 묶음·잇기가 원래 쪽으로 돌아가고, 같은 합치기는 다시 묻지 않는다.",
      input: { merge_id: z.number().int(), note: z.string().max(200).optional().describe("사용자가 한 말") },
      run: async ({ merge_id, note }) => {
        try {
          const id = svc.undoMerge(merge_id, note ?? "");
          return text(`되돌림 — 「${svc.pages.get(id)?.title ?? id}」 쪽이 다시 따로 있다. 밤에 두 쪽을 다시 쓴다.`);
        } catch (e) {
          return fail(e instanceof MergeError ? `되돌릴 수 없다: ${e.message}` : String(e));
        }
      },
    }),
    ottoTool({
      kind: "read",
      name: "pages_health",
      description: "주제 쪽 정리 상태: 겹쳐 보이는 쪽·빈 쪽·오래된 쪽 같은 밤 점검 결과와 품질 지표(겹침 비율·잘못 합친 비율·고침 수·안 쓰인 자료·붙이기 결과). 숫자는 코드가 센 것.",
      input: {},
      run: async () => {
        const lint = svc.linter.list().slice(0, 15).map((r) => `- ${lintText(svc.pages, r)}`);
        return text([metricsText(svc.metrics()), `점검(열림):\n${lint.join("\n") || "(없음)"}`].join("\n\n"));
      },
    }),
    ottoTool({
      kind: "direct",
      name: "page_bind_records",
      description: "쪽에 기록 묶음을 단다(쪽의 「기록」 칸에 코드가 센 숫자가 보인다). 예: 「테니스」 쪽 ← ledger {terms:[\"테니스\"]}, 여행 곳 쪽 ← ledger {from,to}.",
      input: {
        page: z.union([z.number().int(), z.string().min(1)]),
        app: z.string().min(1),
        filter: z.object({ kind: z.string().optional(), category: z.string().optional(), terms: z.array(z.string()).optional(), from: z.string().regex(DAY).optional(), to: z.string().regex(DAY).optional() }).optional(),
      },
      run: async ({ page, app, filter }) => {
        const p = pageOf(svc, page);
        if (!p) return fail("그런 쪽이 없다");
        svc.pages.bindRecords(p.id, app, filter ?? {}, "otto");
        const panel = svc.records(p).find((r) => r.app === app);
        return panel ? text(`묶음: ${panelText(panel)}`) : fail(`모르는 앱: ${app}`);
      },
    }),
  ];
}

const pageKinds = [...PAGE_KINDS];

/** MCP 읽기 도구 셋 */
export function pagesMcpTools(svc: PagesService): McpExtraTool[] {
  return [
    {
      def: {
        name: "pages_search",
        description: "Search OTTO's wiki pages (people, projects, topics, places the owner's assistant maintains from their material). Returns page ids, titles, summaries. Read-only.",
        inputSchema: { type: "object", properties: { query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 20, default: 8 } }, required: ["query"], additionalProperties: false },
        annotations: { title: "Search pages", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      run(a) {
        const q = typeof a.query === "string" ? a.query.trim() : "";
        if (!q) throw new ToolError("query is required");
        const hits = svc.search(q, typeof a.limit === "number" ? Math.min(20, Math.max(1, a.limit)) : 8);
        return { data: { hits: hits as unknown as Json }, count: hits.length };
      },
    },
    {
      def: {
        name: "page_read",
        description: `Read one OTTO wiki page by id or title: summary, body with footnoted evidence (source kind, date, title), live record stats computed from the records apps, linked pages. Kinds: ${pageKinds.join(", ")}. Read-only.`,
        inputSchema: { type: "object", properties: { page: { type: ["integer", "string"] } }, required: ["page"], additionalProperties: false },
        annotations: { title: "Read page", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      run(a) {
        const ref = typeof a.page === "number" || typeof a.page === "string" ? a.page : "";
        const p = ref === "" ? null : pageOf(svc, ref);
        if (!p) throw new ToolError("page not found");
        return { data: { id: p.id, kind: p.kind, title: p.title, text: pageText(svc, p) }, count: 1 };
      },
    },
    {
      def: {
        name: "records_stats",
        description:
          "Aggregate the owner's record apps in OTTO (read-only; the vault is never included): ledger (amount), workout (distance_km, duration_min, volume_kg, reps, weight_kg, fat_pct, muscle_kg, hr), meal (kcal, protein_g), travel, reading, diary, memo, custom:<id>. Group by day/week/month/year/category/method/kind/exercise/slot/place, filter by dates, kind, category, terms.",
        inputSchema: {
          type: "object",
          properties: {
            app: { type: "string" },
            field: { type: "string" },
            op: { type: "string", enum: ["sum", "avg", "count", "max", "min"] },
            group: { type: "string", enum: [...STATS_GROUPS] },
            from: { type: "string" },
            to: { type: "string" },
            kind: { type: "string" },
            category: { type: "string" },
            terms: { type: "array", items: { type: "string" } },
            limit: { type: "integer", minimum: 1, maximum: 400 },
          },
          required: ["app"],
          additionalProperties: false,
        },
        annotations: { title: "Record stats", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      run(a) {
        for (const k of ["from", "to"] as const) if (a[k] !== undefined && !(typeof a[k] === "string" && DAY.test(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`);
        try {
          const r = recordStats(svc.pages.db, a as unknown as StatsQuery);
          return { data: r as unknown as Json, count: r.rows.length };
        } catch (e) {
          throw new ToolError(e instanceof Error ? e.message : String(e));
        }
      },
    },
  ];
}
