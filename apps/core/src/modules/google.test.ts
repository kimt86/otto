// Google 모듈 시험(U05): 가짜 Google(fetch)로 OAuth 주소·승인 거쳐 쓰기·도구 등록을 본다. 실제 Google 은 부르지 않는다.
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SECRET_CLIENT, SECRET_GRANT } from "@otto/connector-google";
import { KEYCHAIN_NAMES } from "../config.ts";
import { buildCore, type Core } from "../core.ts";
import { GoogleConnector } from "../google/connector.ts";
import { MODULES } from "./index.ts";
import { createGoogleModule } from "./google.ts";

const OWNER = "owner@example.com";
const CLIENT_ID = "123-abc.apps.googleusercontent.com";
const idToken = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

let core: Core;
let requests: { method: string; url: string; body: string }[];

/** 가짜 Google: 토큰 엔드포인트 + 캘린더 일정 만들기 */
const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  const body = String(init?.body ?? "");
  requests.push({ method: init?.method ?? "GET", url: u, body });
  if (u.startsWith("https://oauth2.googleapis.com/token")) {
    const p = new URLSearchParams(body);
    const base = { access_token: "at", expires_in: 3600 };
    if (p.get("grant_type") === "authorization_code")
      return Response.json({ ...base, refresh_token: "rt", scope: "calendar", id_token: idToken({ email: OWNER }) });
    return Response.json(base);
  }
  if (u.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events") && init?.method === "POST") {
    const e = JSON.parse(body) as { summary: string };
    return Response.json({ id: "ev1", summary: e.summary, start: { dateTime: "2026-12-10T10:00:00+09:00" }, end: { dateTime: "2026-12-10T11:00:00+09:00" }, htmlLink: "https://calendar.example/ev1" });
  }
  // 일정 목록(G1-2 기록 캘린더 얹기) — 가짜 일정
  if (u.startsWith("https://www.googleapis.com/calendar/v3/calendars/primary/events") && (init?.method ?? "GET") === "GET") return Response.json({ items: listItems });
  return new Response("{}", { status: 404 });
}) as typeof fetch;
let listItems: unknown[] = [];

beforeEach(async () => {
  requests = [];
  listItems = [];
  const dir = mkdtempSync(path.join(tmpdir(), "otto-google-mod-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_OWNER_EMAIL: OWNER },
    modules: MODULES.map((m) => (m.name === "google" ? createGoogleModule({ fetch: fakeFetch }) : m)),
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const google = () => core.ctx.services.get("google") as GoogleConnector;
const agent = () => core.ctx.services.get("agent")!;
const post = (p: string, body?: unknown) =>
  core.web.request(`/api${p}`, { method: "POST", ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

async function connect() {
  await google().auth.setClient(CLIENT_ID, "sec");
  await core.ctx.secrets.set(KEYCHAIN_NAMES.googleOauthGrant, JSON.stringify({ refreshToken: "rt", email: OWNER, scopes: [], connectedAt: "2026-12-08T00:00:00.000Z" }));
}

describe("OAuth 연결", () => {
  it("Keychain 이름은 otto-google-oauth-* 이고 커넥터와 core 설정이 같다", () => {
    expect(SECRET_CLIENT).toBe("otto-google-oauth-client");
    expect(SECRET_GRANT).toBe("otto-google-oauth-grant");
    expect(KEYCHAIN_NAMES.googleOauthClient).toBe(SECRET_CLIENT);
    expect(KEYCHAIN_NAMES.googleOauthGrant).toBe(SECRET_GRANT);
  });

  it("동의 화면 주소의 리디렉트가 publicMachineUrl(https://otto-api.akadia.app)에서 만들어진다", async () => {
    await google().auth.setClient(CLIENT_ID, "sec");
    const r = await core.web.request("/api/google/connect");
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.get("location")!);
    expect(loc.origin).toBe("https://accounts.google.com");
    expect(loc.searchParams.get("redirect_uri")!.startsWith("https://otto-api.akadia.app")).toBe(true);
    expect(loc.searchParams.get("redirect_uri")).toBe("https://otto-api.akadia.app/google/callback");
  });

  it("콜백은 machine 리스너에만 있고(web 에는 없다), state 가 맞아야 코드를 바꾼다", async () => {
    await google().auth.setClient(CLIENT_ID, "sec");
    expect((await core.web.request("/api/google/callback?code=c&state=x")).status).toBe(404);
    // 모르는 state 는 코드 교환 없이 오류로 돌려보낸다
    const bad = await core.machine.request("/google/callback?code=c&state=nope");
    expect(bad.headers.get("location")).toContain("https://otto.akadia.app/#/settings?google=error");
    expect(requests).toEqual([]);

    const state = google().newState();
    const ok = await core.machine.request(`/google/callback?code=c&state=${state}`);
    expect(ok.headers.get("location")).toBe("https://otto.akadia.app/#/settings?google=connected");
    expect(requests.map((x) => x.url)).toEqual(["https://oauth2.googleapis.com/token"]);
    expect(core.ctx.repo.listAudit().map((e) => e.action)).toContain("google.connected");
    // state 는 한 번만
    expect((await core.machine.request(`/google/callback?code=c&state=${state}`)).headers.get("location")).toContain("google=error");
    expect((await (await core.web.request("/api/google/status")).json()) as object).toMatchObject({ connected: true });
  });
});

describe("승인 거쳐 캘린더 쓰기", () => {
  it("에이전트 도구 → 승인 카드(실행 안 됨) → 승인 API → 가짜 Google 에 일정 만들기 한 번", async () => {
    await connect();
    const r = await agent().tools.invoke("google", "calendar_create_event", { title: "치과", start: "2026-12-10T10:00" }, { threadId: core.ctx.repo.createThread("시험").id }, { approvals: core.ctx.approvals });
    expect(r.content[0]!.text).toContain("승인 요청");
    expect(r.isError).toBeUndefined();
    expect(r.content[0]!.text).toContain("승인 요청을 올렸어요");
    expect(requests).toEqual([]); // 승인 전에는 Google 을 부르지 않는다
    const pending = core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ action: "google.calendar_create_event", summary: "일정 만들기: 치과" });

    const ap = await post(`/approvals/${pending[0]!.id}/approve`);
    expect(await ap.json()).toMatchObject({ status: "approved", execStatus: "succeeded", execResult: { text: expect.stringContaining("일정을 만들었습니다: 치과") } });
    const create = requests.filter((x) => x.method === "POST" && x.url.includes("/calendar/v3/calendars/primary/events"));
    expect(create).toHaveLength(1);
    expect(JSON.parse(create[0]!.body)).toMatchObject({ summary: "치과" });
    expect(core.ctx.repo.listAudit().map((e) => e.action)).toEqual(expect.arrayContaining(["approval.proposed", "approval.approved", "action.executed"]));
  });

  it("거절하면 Google 을 부르지 않는다", async () => {
    await connect();
    await agent().tools.invoke("google", "calendar_create_event", { title: "치과", start: "2026-12-10" }, { threadId: core.ctx.repo.createThread("시험").id }, { approvals: core.ctx.approvals });
    const id = core.ctx.repo.listApprovals({ status: "pending", limit: 10 })[0]!.id;
    expect(await (await post(`/approvals/${id}/deny`)).json()).toMatchObject({ status: "denied" });
    expect(requests).toEqual([]);
  });

  it("google.approvals 입구(GoogleApprovalPort)가 실제 커넥터로 이어져 있다", async () => {
    await connect();
    const port = core.ctx.services.get("google.approvals")!;
    expect(port).toBe(google());
    expect(await port.status!()).toMatchObject({ connected: true });
    await expect(port.execute("google.nope", {})).rejects.toThrow("Google 쓰기 행동이 없음");
    const settings = (await (await core.web.request("/api/settings")).json()) as { google: { connected: boolean } };
    expect(settings.google.connected).toBe(true);
  });
});

describe("일정 읽기 GET /api/calendar/events(G1-2 — 기록 캘린더에 얹기)", () => {
  const get = async (q: string) => {
    const r = await core.web.request(`/api/calendar/events${q}`);
    return { status: r.status, body: (await r.json()) as { connected?: boolean; events?: unknown[]; truncated?: boolean; error?: string } };
  };
  it("연결 전이면 Google 을 부르지 않고 connected:false·빈 목록(200)", async () => {
    expect(await get("?from=2026-11-29&to=2027-01-09")).toEqual({ status: 200, body: { connected: false, events: [], truncated: false } });
    expect(requests).toEqual([]);
  });
  it("연결되면 기본 캘린더를 한국 0시 범위·넉넉한 개수(2500)로 읽어 달력 모양으로(취소 뺌, 종일 끝 당김)", async () => {
    await connect();
    listItems = [
      { id: "g1", summary: "가짜 회의", start: { dateTime: "2026-12-08T15:00:00+09:00" }, end: { dateTime: "2026-12-08T16:00:00+09:00" }, htmlLink: "https://calendar.example/g1" },
      { id: "g2", summary: "휴가", start: { date: "2026-12-20" }, end: { date: "2026-12-23" } },
      { id: "g3", summary: "취소됨", status: "cancelled", start: { date: "2026-12-09" } },
    ];
    const r = await get("?from=2026-11-29&to=2027-01-09");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      connected: true,
      truncated: false,
      events: [
        { id: "g1", title: "가짜 회의", start: "2026-12-08", end: "2026-12-08", time: "15:00", endTime: "16:00", href: "https://calendar.example/g1" },
        { id: "g2", title: "휴가", start: "2026-12-20", end: "2026-12-22" },
      ],
    });
    const list = requests.filter((x) => x.method === "GET" && x.url.includes("/calendars/primary/events"));
    expect(list).toHaveLength(1);
    const u = new URL(list[0]!.url);
    expect(u.searchParams.get("maxResults")).toBe("2500");
    expect(u.searchParams.get("timeMin")).toBe("2026-11-28T15:00:00.000Z");
    expect(u.searchParams.get("timeMax")).toBe("2027-01-09T15:00:00.000Z");
    expect(requests.filter((x) => x.method !== "GET" && !x.url.startsWith("https://oauth2"))).toEqual([]); // 쓰기 없음
  });
  it("범위가 잘못이면 400", async () => {
    expect((await get("?from=2026-12-01")).status).toBe(400);
    expect((await get("?from=2026-12-01&to=2027-03-01")).status).toBe(400);
  });
});

describe("도구 등록", () => {
  it("google 묶음이 레지스트리에 있고 읽기·쓰기가 나뉘며 안내가 지시에 들어간다", () => {
    expect(agent().tools.names()).toContain("google");
    const kinds = new Map(agent().tools.tools("google").map((t) => [t.name, t.kind]));
    for (const n of ["calendar_list_events", "gmail_search", "gmail_read_thread", "drive_search", "docs_read", "sheets_read_range", "tasks_list_tasks"]) expect(kinds.get(n)).toBe("read");
    for (const n of ["calendar_create_event", "gmail_send", "drive_create_file", "sheets_append_rows", "docs_create"]) expect(kinds.get(n)).toBe("write");
    expect(agent().tools.find("mcp__google__gmail_search")?.tool.kind).toBe("read");
    expect(agent().tools.guides().map((g) => g.name)).toContain("google");
  });

  it("연결 전 읽기 도구는 「다시 연결 필요」로 알려 준다", async () => {
    const r = await agent().tools.invoke("google", "calendar_list_events", { start: "2026-12-10", end: "2026-12-11" }, { threadId: "t" });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain("Google 다시 연결 필요");
  });
});

describe("나날로그 대리 없음(O-15)", () => {
  it("/api/nanalog-google 경로가 없다", async () => {
    expect((await core.web.request("/api/nanalog-google/status")).status).toBe(404);
    expect((await core.web.request("/api/nanalog/google/status")).status).toBe(404);
  });

  it("소스에 나날로그 Google 대리 경로·파일이 없다", () => {
    const needle = ["nanalog", "google"].join("-");
    const root = path.resolve(import.meta.dirname, "../../../..");
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        if (n === "node_modules" || n === ".git" || n === "dist") continue;
        const f = path.join(d, n);
        if (statSync(f).isDirectory()) walk(f);
        else if (/\.(ts|tsx|mjs)$/.test(n) && !f.endsWith("modules/google.test.ts") && readFileSync(f, "utf8").includes(needle)) hits.push(f);
        if (/^nanalog/.test(n) && f.includes("google")) hits.push(f);
      }
    };
    for (const d of ["apps", "connectors", "packages"]) walk(path.join(root, d));
    expect(hits).toEqual([]);
  });
});
