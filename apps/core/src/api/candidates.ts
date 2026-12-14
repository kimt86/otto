// 후보함·들은 것 개편 API(U27) — web 리스너 /api 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 감사 로그(actor me).
// 모모 api/talks 의 카드 경로(들은 대화 카드 → 승인 카드)를 대신한다.
//   GET  /candidates?status=pending|accepted|dropped|all&talk=<묶음 번호>&limit=   대기 목록(기본 pending) {candidates, pending}
//   POST /candidates                 {kind, text, dueDate?, dueTime?, projectId?}  손으로 넣기(201)
//   POST /candidates/:id/accept      넣기 → {candidate, todo, recordLineId}(record 는 한 줄 갈라 넣기가 없으면 503)
//   POST /candidates/:id/drop        버리기 → {candidate}
//   POST /candidates/bulk            {ids:[번호…], action:"accept"|"drop"} 고른 후보만 한꺼번에(U31 저녁 정리) → {results:[{id, ok, candidate?, todo?, recordLineId?, error?}], pending}
//   GET  /talks/:id/candidates       그 대화 묶음에서 나온 후보(모든 상태)
//   POST /talks/:id/project          {projectId|null} 대화 묶음에 프로젝트 고르기(회의록·후보가 물려받음)
//   GET  /heard/mode                 {mode: daily|meeting, liveNotes, meetings(진행 중 권함)}
//   GET  /heard/meetings?active=1    회의 권함 목록
//   POST /heard/meetings/:id/accept  「회의록 쓸까요?」 켬(한 번)
//   POST /heard/meetings/:id/dismiss 권함 거절
//   GET  /heard/projects/:id/notes   프로젝트 방 「회의록」 띠(U42b) {notes: ProjectNote[]} — 새것 먼저(기다리는 후보 수 pending)
import { Hono, type Context } from "hono";
import { CANDIDATE_KINDS, CandidateError, type CandidateKind, type CandidateStatus, type CandidateStore } from "../candidates/store.ts";
import { MeetingError, type MeetingWatcher } from "../heard/meeting.ts";
import { t } from "../i18n.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const STATUSES = ["pending", "accepted", "dropped", "all"] as const;

function fail(c: Context, e: unknown) {
  if (e instanceof CandidateError || e instanceof MeetingError) {
    const status = e.code === "not_found" ? 404 : e.code === "invalid" ? 400 : e.code === "conflict" ? 409 : 503;
    return c.json({ error: e.code, message: e.message }, status);
  }
  throw e;
}

const idOf = (c: Context): number | null => {
  const n = Number(c.req.param("id"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

export function candidateRoutes(store: CandidateStore, meetings: MeetingWatcher): Hono {
  const app = new Hono();

  const withId = (f: (id: number, c: Context) => Response | Promise<Response>) => async (c: Context) => {
    const id = idOf(c);
    if (!id) return c.json({ error: "not_found" }, 404);
    try {
      return await f(id, c);
    } catch (e) {
      return fail(c, e);
    }
  };

  app.get("/candidates", (c) => {
    const q = c.req.query();
    const status = (q.status ?? "pending") as CandidateStatus | "all";
    if (!STATUSES.includes(status)) return c.json({ error: "invalid", message: t("coreApi.fieldIsNeun", { field: "status", values: "pending·accepted·dropped·all" }) }, 400);
    const talk = q.talk ? Number(q.talk) : undefined;
    if (talk !== undefined && !(Number.isInteger(talk) && talk > 0)) return c.json({ error: "invalid", message: t("coreApi.talkIsGroupNo") }, 400);
    const limit = q.limit ? Number(q.limit) || undefined : undefined;
    return c.json({ candidates: store.list({ status, ...(talk ? { talk } : {}), ...(limit ? { limit } : {}) }), pending: store.pendingCount() });
  });

  app.post("/candidates", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    if (!CANDIDATE_KINDS.includes(b.kind as CandidateKind)) return c.json({ error: "invalid", message: t("coreApi.fieldIsNeun", { field: "kind", values: CANDIDATE_KINDS.join("·") }) }, 400);
    const str = (v: unknown) => (typeof v === "string" ? v : v === null ? null : undefined);
    try {
      const r = store.add(
        { kind: b.kind as CandidateKind, text: typeof b.text === "string" ? b.text : "", dueDate: str(b.dueDate), dueTime: str(b.dueTime), projectId: str(b.projectId) },
        "me",
      );
      return c.json({ candidate: r.candidate }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  // 일괄 넣기·버리기(U31): 고른 것만, 하나씩(하나가 실패해도 나머지는 함). 여러 줄을 한 트랜잭션으로 묶지 않는다(NOTES — 기록 후보 sink 가 BEGIN)
  app.post("/candidates/bulk", async (c) => {
    const b = await c.req.json().catch(() => null);
    const ids: unknown[] | null = isObj(b) && Array.isArray(b.ids) ? (b.ids as unknown[]) : null;
    const action = isObj(b) ? b.action : null;
    if (!ids || !ids.length || ids.length > 100 || !ids.every((x) => Number.isInteger(x) && (x as number) > 0) || (action !== "accept" && action !== "drop"))
      // i18n-ignore — API 꼴 안내(개발자 글)
      return c.json({ error: "invalid", message: "{ids: 후보 번호 1~100개, action: accept|drop} 이 필요해요" }, 400);
    const results: { id: number; ok: boolean; candidate?: unknown; todo?: unknown; recordLineId?: number | null; error?: string; message?: string }[] = [];
    for (const id of [...new Set(ids as number[])]) {
      try {
        if (action === "accept") {
          const r = await store.accept(id, "me");
          results.push({ id, ok: true, candidate: r.candidate, todo: r.todo, recordLineId: r.recordLineId });
        } else results.push({ id, ok: true, candidate: store.drop(id, "me") });
      } catch (e) {
        if (!(e instanceof CandidateError)) throw e;
        results.push({ id, ok: false, error: e.code, message: e.message });
      }
    }
    return c.json({ results, pending: store.pendingCount() });
  });

  app.post("/candidates/:id/accept", withId(async (id, c) => c.json(await store.accept(id, "me"))));
  app.post("/candidates/:id/drop", withId((id, c) => c.json({ candidate: store.drop(id, "me") })));

  app.get("/talks/:id/candidates", withId((id, c) => c.json({ candidates: store.list({ status: "all", talk: id }) })));
  app.post(
    "/talks/:id/project",
    withId(async (id, c) => {
      const b = await c.req.json().catch(() => null);
      // i18n-ignore — API 꼴 안내(개발자 글)
      if (!isObj(b) || !(b.projectId === null || typeof b.projectId === "string")) return c.json({ error: "invalid", message: "{projectId: 문자열|null} 이 필요해요" }, 400);
      return c.json(meetings.setProject(id, b.projectId as string | null, "me"));
    }),
  );

  app.get("/heard/mode", (c) => c.json({ ...meetings.mode(), meetings: meetings.list({ active: true }) }));
  app.get("/heard/meetings", (c) => c.json({ meetings: meetings.list({ active: c.req.query("active") === "1" }) }));
  app.get("/heard/projects/:id/notes", (c) => c.json({ notes: meetings.projectNotes(c.req.param("id")) }));
  app.post("/heard/meetings/:id/accept", withId((id, c) => c.json({ meeting: meetings.accept(id, "me") })));
  app.post("/heard/meetings/:id/dismiss", withId((id, c) => c.json({ meeting: meetings.dismiss(id, "me") })));

  return app;
}
