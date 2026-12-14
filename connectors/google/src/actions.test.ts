import { describe, expect, it } from "vitest";
import { z } from "zod";
import { setLanguage } from "@otto/shared/i18n";
import { googleActions, type GoogleAction, type WriteAction } from "./actions.ts";
import type { GoogleApi } from "./http.ts";

interface Call {
  method: string;
  url: string;
  opts: { query?: Record<string, unknown>; json?: unknown; body?: unknown; headers?: Record<string, string> };
}

/** URL 패턴으로 응답을 고르는 가짜 GoogleApi */
function fakeApi(routes: [RegExp, unknown][]) {
  const calls: Call[] = [];
  const request = async (method: string, url: string, opts: Call["opts"] = {}) => {
    calls.push({ method, url, opts });
    const hit = routes.find(([re]) => re.test(`${method} ${url}`));
    if (!hit) throw new Error(`라우트 없음: ${method} ${url}`);
    return hit[1];
  };
  const api = { request, get: (url: string, opts?: Call["opts"]) => request("GET", url, opts) } as unknown as GoogleApi;
  return { api, calls };
}

const find = (actions: GoogleAction[], name: string) => actions.find((a) => a.name === name)!;
const write = (actions: GoogleAction[], name: string) => find(actions, name) as WriteAction;

describe("google 행동 선언", () => {
  it("이름이 겹치지 않고, 쓰기 행동은 모두 prepare/execute 를 가진다", () => {
    const actions = googleActions(fakeApi([]).api);
    expect(new Set(actions.map((a) => a.name)).size).toBe(actions.length);
    const writes = actions.filter((a) => a.kind === "write").map((a) => a.name);
    expect(writes).toEqual([
      "calendar_create_event",
      "calendar_update_event",
      "calendar_delete_event",
      "tasks_create_task",
      "tasks_update_task",
      "tasks_complete_task",
      "tasks_delete_task",
      "gmail_create_draft",
      "gmail_send",
      "gmail_send_draft",
      "drive_create_file",
      "drive_update_file",
      "drive_share_file",
      "drive_unshare",
      "docs_create",
      "docs_add_tab",
      "docs_write_tab",
      "docs_rename_tab",
      "docs_delete_tab",
      "sheets_append_rows",
      "sheets_update_range",
    ]);
  });

  it("prepare 는 Google 에 쓰지 않는다(GET 만)", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/events\/ev1$/, { id: "ev1", summary: "치과", start: { dateTime: "2026-10-20T15:00:00+09:00" }, end: { dateTime: "2026-10-20T16:00:00+09:00" } }],
      [/^GET .*\/tasks\/t1$/, { id: "t1", title: "보고서" }],
      [/^GET .*\/messages\/m1$/, { id: "m1", threadId: "th1", payload: { headers: [] } }],
      [/^GET .*\/files\/f1$/, { id: "f1", name: "메모", mimeType: "application/vnd.google-apps.document" }],
      [/^GET .*\/files\/d1$/, { id: "d1", name: "회의록", mimeType: "application/vnd.google-apps.folder" }],
    ]);
    const actions = googleActions(api);
    await write(actions, "calendar_create_event").prepare({ title: "a", start: "2026-10-20T10:00" });
    await write(actions, "calendar_update_event").prepare({ event_id: "ev1", title: "b" });
    await write(actions, "calendar_delete_event").prepare({ event_id: "ev1" });
    await write(actions, "tasks_create_task").prepare({ title: "x" });
    await write(actions, "tasks_complete_task").prepare({ task_id: "t1" });
    await write(actions, "gmail_send").prepare({ to: "a@b.com", subject: "s", body: "b" });
    await write(actions, "drive_update_file").prepare({ file_id: "f1", content: "x" });
    await write(actions, "drive_create_file").prepare({ name: "a", content: "x", folder_id: "d1" });
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("늘 승인 카드(alwaysAsk)는 Drive·Docs·Sheets 쓰기", () => {
    const actions = googleActions(fakeApi([]).api);
    expect(actions.filter((a) => a.kind === "write" && a.alwaysAsk).map((a) => a.name)).toEqual([
      "drive_create_file",
      "drive_update_file",
      "drive_share_file",
      "drive_unshare",
      "docs_create",
      "docs_add_tab",
      "docs_write_tab",
      "docs_rename_tab",
      "docs_delete_tab",
      "sheets_append_rows",
      "sheets_update_range",
    ]);
  });
});

describe("일정 만들기", () => {
  it("끝 시각이 없으면 1시간, KST 로 저장하고 카드에 시간을 보여 준다", async () => {
    const { api, calls } = fakeApi([[/^POST .*\/calendars\/primary\/events$/, { id: "e", summary: "치과", htmlLink: "https://cal/e" }]]);
    const a = write(googleActions(api), "calendar_create_event");
    const p = await a.prepare({ title: "치과", start: "2026-10-20T23:30", location: "강남" });
    expect(p.summary).toBe("일정 만들기: 치과");
    expect(p.detail).toContain("10월 20일 (화) 23:30 ~ 10월 21일 (수) 00:30");
    expect(p.detail).toContain("장소: 강남");
    expect(p.payload).toEqual({
      calendarId: "primary",
      body: {
        summary: "치과",
        start: { dateTime: "2026-10-20T23:30:00+09:00", timeZone: "Asia/Seoul" },
        end: { dateTime: "2026-10-21T00:30:00+09:00", timeZone: "Asia/Seoul" },
        location: "강남",
      },
    });
    // payload 는 DB 를 거쳐도 그대로 실행 가능해야 한다
    const r = await a.execute(JSON.parse(JSON.stringify(p.payload)));
    expect(r.link).toBe("https://cal/e");
    expect(calls[0]!.opts.query).toMatchObject({ sendUpdates: "none" });
  });

  it("종일 일정: 끝 날짜는 포함으로 받고 API 에는 다음 날(배타적)로 보낸다", async () => {
    const a = write(googleActions(fakeApi([]).api), "calendar_create_event");
    const p = await a.prepare({ title: "휴가", start: "2026-10-20", end: "2026-10-22" });
    expect((p.payload as { body: unknown }).body).toMatchObject({ start: { date: "2026-10-20" }, end: { date: "2026-10-23" } });
    expect(p.detail).toContain("2026년 10월 20일 (화) ~ 2026년 10월 22일 (목) 종일");
  });

  it("참석자가 있으면 카드에 초대 메일이 간다고 쓰고 sendUpdates=all", async () => {
    const { api, calls } = fakeApi([[/^POST /, { id: "e" }]]);
    const a = write(googleActions(api), "calendar_create_event");
    const p = await a.prepare({ title: "회의", start: "2026-10-20T10:00", attendees: ["kim@x.co"] });
    expect(p.detail).toContain("초대 메일이 갑니다");
    await a.execute(p.payload);
    expect(calls[0]!.opts.query).toMatchObject({ sendUpdates: "all" });
  });
});

describe("메일", () => {
  it("답장: 원래 메일의 스레드·Message-ID 로 이어 붙이고 제목은 Re:", async () => {
    const { api, calls } = fakeApi([
      [
        /^GET .*\/messages\/m1$/,
        {
          id: "m1",
          threadId: "th1",
          payload: {
            headers: [
              { name: "Subject", value: "견적 문의" },
              { name: "From", value: "Kim <kim@x.co>" },
              { name: "Message-ID", value: "<abc@x.co>" },
            ],
          },
        },
      ],
      [/^POST .*\/messages\/send$/, { id: "s1", threadId: "th1" }],
    ]);
    const a = write(googleActions(api), "gmail_send");
    const p = await a.prepare({ to: "kim@x.co", body: "확인했습니다.", reply_to_message_id: "m1" });
    expect(p.summary).toBe("메일 보내기: Re: 견적 문의");
    expect(p.detail).toContain("받는 사람: kim@x.co");
    expect(p.detail).toContain("확인했습니다.");
    const payload = p.payload as { raw: string; threadId: string };
    expect(payload.threadId).toBe("th1");
    const mime = Buffer.from(payload.raw, "base64url").toString("utf8");
    expect(mime).toContain("In-Reply-To: <abc@x.co>");
    expect(mime).toContain("References: <abc@x.co>");

    const r = await a.execute(payload);
    expect(calls.at(-1)!.opts.json).toEqual({ raw: payload.raw, threadId: "th1" });
    expect(r.text).toContain("보냈습니다");
  });

  it("제목 없는 새 메일은 거부", async () => {
    const a = write(googleActions(fakeApi([]).api), "gmail_create_draft");
    await expect(a.prepare({ to: "a@b.com", body: "x" })).rejects.toThrow(/제목/);
  });
});

describe("Drive", () => {
  it("파일 만들기 결과: 카드 문구에는 파일 ID 를 넣지 않고 ref 로 따로 준다", async () => {
    const { api } = fakeApi([[/^POST /, { id: "f9", name: "메모", webViewLink: "https://docs/f9" }]]);
    const a = write(googleActions(api), "drive_create_file");
    const p = await a.prepare({ name: "메모", content: "첫 줄" });
    const r = await a.execute(p.payload);
    expect(r).toEqual({ text: "파일을 만들었습니다: 메모", ref: "fileId: f9", link: "https://docs/f9" });
  });

  it("폴더에 만들기: 카드에 폴더 이름, 폴더가 아니면 거절", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/files\/d1$/, { id: "d1", name: "회의록", mimeType: "application/vnd.google-apps.folder" }],
      [/^GET .*\/files\/x1$/, { id: "x1", name: "보고서", mimeType: "application/vnd.google-apps.document" }],
      [/^POST /, { id: "f9", name: "메모" }],
    ]);
    const a = write(googleActions(api), "drive_create_file");
    const p = await a.prepare({ name: "메모", content: "첫 줄", folder_id: "d1" });
    expect(p.detail).toContain("폴더: 회의록");
    await a.execute(p.payload);
    expect(calls.at(-1)!.opts.body).toContain('"parents":["d1"]');
    await expect(a.prepare({ name: "메모", content: "첫 줄", folder_id: "x1" })).rejects.toThrow(/폴더가 아님/);
  });

  it("검색: drive.file 제한 없이 전체 — 공유 드라이브까지, 휴지통만 뺀다", async () => {
    const { api, calls } = fakeApi([[/^GET .*\/files$/, { files: [{ id: "f1", name: "사용자 계획서", mimeType: "application/vnd.google-apps.document" }] }]]);
    const out = await (find(googleActions(api), "drive_search") as { run(a: unknown): Promise<string> }).run({ text: "계획" });
    expect(out).toContain("사용자 계획서");
    expect(calls[0]!.opts.query).toMatchObject({ q: "trashed = false and (name contains '계획' or fullText contains '계획')", includeItemsFromAllDrives: true, supportsAllDrives: true });
  });

  const doc = {
    id: "f1",
    name: "사용자 계획서",
    mimeType: "application/vnd.google-apps.document",
    modifiedTime: "2026-10-21T01:00:00.000Z",
    owners: [{ displayName: "김가나", emailAddress: "me@gmail.com" }],
    shared: true,
    capabilities: { canEdit: true },
  };

  it("사용자이 만든 Google 문서 고치기: 카드에 서식·소유자·공유·지금 판, 실행은 같은 판일 때만 text/plain 으로 덮는다", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/files\/f1$/, doc],
      [/^PATCH .*\/upload\/drive\/v3\/files\/f1$/, { id: "f1", name: "사용자 계획서", webViewLink: "https://docs/f1" }],
    ]);
    const a = write(googleActions(api), "drive_update_file");
    const p = await a.prepare({ file_id: "f1", content: "새 내용" });
    expect(p.summary).toBe("Drive 파일 고치기: 사용자 계획서");
    expect(p.detail).toContain("서식(글꼴·표·이미지 등)은 사라지고");
    expect(p.detail).toContain("소유자: 김가나");
    expect(p.detail).toContain("공유된 파일");
    expect(p.detail).toContain("10월 21일 (수) 10:00 수정");
    expect(p.detail).toContain("새 내용");
    expect(calls.every((c) => c.method === "GET")).toBe(true);

    const r = await a.execute(JSON.parse(JSON.stringify(p.payload)));
    expect(r).toEqual({ text: "파일을 고쳤습니다: 사용자 계획서", link: "https://docs/f1" });
    expect(calls.map((c) => c.method)).toEqual(["GET", "GET", "PATCH"]);
    const patch = calls.at(-1)!;
    expect(patch.opts.headers).toEqual({ "content-type": "text/plain; charset=UTF-8" });
    expect(patch.opts.body).toBe("새 내용");
    expect(patch.opts.query).toMatchObject({ uploadType: "media", supportsAllDrives: true });
  });

  it("텍스트 파일은 원래 형식 그대로 올린다(마크다운이 text/plain 으로 바뀌지 않게)", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/files\/m1$/, { id: "m1", name: "메모.md", mimeType: "text/markdown", modifiedTime: "2026-10-21T01:00:00.000Z" }],
      [/^PATCH /, { id: "m1", name: "메모.md" }],
    ]);
    const a = write(googleActions(api), "drive_update_file");
    const p = await a.prepare({ file_id: "m1", content: "# 제목" });
    expect(p.detail).not.toContain("서식");
    await a.execute(p.payload);
    expect(calls.at(-1)!.opts.headers).toEqual({ "content-type": "text/markdown; charset=UTF-8" });
  });

  it("카드를 만든 뒤 파일이 바뀌었으면 덮어쓰지 않는다", async () => {
    const file = { ...doc };
    const { api, calls } = fakeApi([[/^GET .*\/files\/f1$/, file]]);
    const a = write(googleActions(api), "drive_update_file");
    const p = await a.prepare({ file_id: "f1", content: "새 내용" });
    file.modifiedTime = "2026-10-21T02:30:00.000Z"; // 사용자이 그 사이 문서를 고침
    await expect(a.execute(p.payload)).rejects.toThrow(/파일이 바뀌어 덮어쓰지 않았습니다/);
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
  });

  it("예전 카드(판·형식 없음, 모모가 만든 파일)는 그대로 text/plain 으로 실행", async () => {
    const { api, calls } = fakeApi([[/^PATCH /, { id: "f1", name: "메모" }]]);
    const r = await write(googleActions(api), "drive_update_file").execute({ fileId: "f1", content: "x", name: "메모" });
    expect(r.text).toBe("파일을 고쳤습니다: 메모");
    expect(calls.map((c) => c.method)).toEqual(["PATCH"]);
    expect(calls[0]!.opts.headers).toEqual({ "content-type": "text/plain; charset=UTF-8" });
  });

  it.each([
    [{ mimeType: "application/vnd.google-apps.spreadsheet" }, /Sheets API/],
    [{ mimeType: "application/vnd.google-apps.presentation" }, /덮어쓸 수 없음/],
    [{ mimeType: "application/pdf" }, /덮어쓸 수 없음/],
    [{ mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }, /덮어쓸 수 없음/],
    [{ mimeType: "application/vnd.google-apps.folder" }, /덮어쓸 수 없음/],
    [{ capabilities: { canEdit: false } }, /보기\(또는 댓글\) 권한만/],
  ])("글로 덮으면 망가지거나 권한이 없는 파일은 카드를 만들지 않는다 %#", async (patch, msg) => {
    const { api, calls } = fakeApi([[/^GET /, { ...doc, ...patch }]]);
    await expect(write(googleActions(api), "drive_update_file").prepare({ file_id: "f1", content: "x" })).rejects.toThrow(msg);
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });
});

describe("할 일", () => {
  it("완료 표시는 status=completed PATCH", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/lists\/%40default\/tasks\/t1$/, { id: "t1", title: "보고서", due: "2026-10-20T00:00:00.000Z" }],
      [/^PATCH .*\/tasks\/t1$/, { id: "t1" }],
    ]);
    const a = write(googleActions(api), "tasks_complete_task");
    const p = await a.prepare({ task_id: "t1" });
    expect(p.detail).toBe("마감: 2026년 10월 20일 (화)");
    await a.execute(p.payload);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", opts: { json: { status: "completed" } } });
  });
});

describe("Drive 공유(11-10)", () => {
  const FILE = { id: "f1", name: "회의록 11-10", mimeType: "application/vnd.google-apps.document", webViewLink: "https://docs/f1", owners: [{ emailAddress: "owner@x.co" }] };
  const FOLDER = { id: "d1", name: "회의록", mimeType: "application/vnd.google-apps.folder" };
  const OWNER = { id: "p0", type: "user", role: "owner", emailAddress: "owner@x.co" };
  const routes = (perms: unknown[], extra: [RegExp, unknown][] = []): [RegExp, unknown][] => [
    [/^GET .*\/files\/f1\/permissions$/, { permissions: perms }],
    [/^GET .*\/files\/d1\/permissions$/, { permissions: perms }],
    [/^GET .*\/files\/f1$/, FILE],
    [/^GET .*\/files\/d1$/, FOLDER],
    ...extra,
  ];

  it("공유 목록 보기: 소유자·사람·링크 공개·이어받은 것", async () => {
    const { api } = fakeApi(
      routes([
        OWNER,
        { id: "p1", type: "user", role: "writer", emailAddress: "a@x.com", displayName: "에이" },
        { id: "p2", type: "anyone", role: "reader" },
        { id: "p3", type: "user", role: "reader", emailAddress: "b@x.com", permissionDetails: [{ inherited: true }] },
      ]),
    );
    const out = await (find(googleActions(api), "drive_list_permissions") as { run(a: unknown): Promise<string> }).run({ file_id: "f1" });
    expect(out).toContain("owner@x.co — 소유자");
    expect(out).toContain("a@x.com (에이) — 편집");
    expect(out).toContain("링크가 있는 모든 사용자 — 보기");
    expect(out).toContain("b@x.com — 보기 · 상위 폴더·공유 드라이브에서 이어받음");
  });

  it("새로 공유: 카드에 파일·받는 사람·권한·알림 안 함, 실행은 type user 한 명 + 알림 끔", async () => {
    const { api, calls } = fakeApi(routes([OWNER], [[/^POST .*\/files\/f1\/permissions$/, { id: "p9" }]]));
    const a = write(googleActions(api), "drive_share_file");
    const p = await a.prepare({ file_id: "f1", email: "guest@x.co" });
    expect(p.summary).toBe("Drive 공유: 회의록 11-10 → guest@x.co (보기)");
    expect(p.detail).toContain("받는 사람: guest@x.co 한 명");
    expect(p.detail).toContain("알림 메일: 보내지 않음");
    expect(p.detail).toContain("지금 다른 사람에게는 공유되지 않음");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    const r = await a.execute(JSON.parse(JSON.stringify(p.payload)));
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.opts.json).toEqual({ type: "user", role: "reader", emailAddress: "guest@x.co" });
    expect(post.opts.query).toMatchObject({ sendNotificationEmail: false, supportsAllDrives: true });
    expect(post.opts.query).not.toHaveProperty("emailMessage");
    expect(post.opts.query).not.toHaveProperty("transferOwnership");
    expect(r.text).toBe("공유했습니다: 회의록 11-10 → guest@x.co (보기)");
    expect(r.link).toBe("https://docs/f1");
  });

  it("알림 메일을 고르면 그 글과 함께 보낸다, 폴더면 이어받는다고 카드에 적는다", async () => {
    const { api, calls } = fakeApi(routes([OWNER], [[/^POST .*\/files\/d1\/permissions$/, { id: "p9" }]]));
    const a = write(googleActions(api), "drive_share_file");
    const p = await a.prepare({ file_id: "d1", email: "a@x.com", role: "writer", notify: true, message: "회의록 폴더입니다" });
    expect(p.detail).toContain("폴더라서 안의 파일·하위 폴더도 같은 권한으로 이어받습니다.");
    expect(p.detail).toContain("알림 메일: 보냄(Google)");
    await a.execute(p.payload);
    expect(calls.find((c) => c.method === "POST")!.opts.query).toMatchObject({ sendNotificationEmail: true, emailMessage: "회의록 폴더입니다" });
  });

  it("이미 같은 권한이면 카드 없이 「이미 공유됨」, 다른 권한이면 권한만 바꾼다(대소문자 무시)", async () => {
    const perms = [OWNER, { id: "p1", type: "user", role: "reader", emailAddress: "GUEST@x.co" }];
    const same = googleActions(fakeApi(routes(perms)).api);
    await expect(write(same, "drive_share_file").prepare({ file_id: "f1", email: "guest@x.co" })).rejects.toThrow(/이미 공유됨/);
    await expect(write(same, "drive_share_file").prepare({ file_id: "f1", email: "owner@x.co" })).rejects.toThrow(/소유자/);
    const { api, calls } = fakeApi(routes(perms, [[/^PATCH .*\/permissions\/p1$/, { id: "p1" }]]));
    const a = write(googleActions(api), "drive_share_file");
    const p = await a.prepare({ file_id: "f1", email: "guest@x.co", role: "writer" });
    expect(p.detail).toContain("권한 바꾸기: 보기 → 편집");
    const r = await a.execute(p.payload);
    expect(calls.find((c) => c.method === "PATCH")!.opts.json).toEqual({ role: "writer" });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    expect(r.text).toContain("권한을 바꿨습니다");
  });

  it("링크 공개·도메인·소유권 넘기기는 입력으로 받지 않는다(role 은 reader·commenter·writer 만, 이메일 한 명)", () => {
    const a = write(googleActions(fakeApi([]).api), "drive_share_file");
    expect(Object.keys(a.input).sort()).toEqual(["email", "file_id", "message", "notify", "role"]);
    const shape = z.object(a.input);
    expect(shape.safeParse({ file_id: "f1", email: "a@x.com", role: "owner" }).success).toBe(false);
    expect(shape.safeParse({ file_id: "f1", email: "a@x.com", role: "writer" }).success).toBe(true);
    expect(shape.safeParse({ file_id: "f1", email: "not-an-email" }).success).toBe(false);
  });

  it("구글 계정이 아닌 주소를 알림 없이 공유하다 거절되면 notify=true 로 다시 하라고 알린다", async () => {
    const { api } = fakeApi(routes([OWNER]));
    (api as unknown as { request: unknown }).request = async (method: string, url: string) => {
      if (method === "GET" && /permissions$/.test(url)) return { permissions: [OWNER] };
      throw new Error("Google API 400: Bad Request. User message: \"You are trying to invite x@y.com. Since there is no Google account associated with this email address, you must check the 'Notify people' box to invite this recipient.\"");
    };
    const a = write(googleActions(api), "drive_share_file");
    await expect(a.execute({ fileId: "f1", name: "회의록", email: "x@y.com", role: "reader", notify: false })).rejects.toThrow(/notify=true/);
  });

  it("공유 빼기: 그 사람 권한만 지운다, 없는 사람·소유자·이어받은 권한은 카드 없이 거절", async () => {
    const perms = [OWNER, { id: "p1", type: "user", role: "reader", emailAddress: "a@x.com" }, { id: "p3", type: "user", role: "reader", emailAddress: "b@x.com", permissionDetails: [{ inherited: true }] }];
    const { api, calls } = fakeApi(routes(perms, [[/^DELETE .*\/files\/f1\/permissions\/p1$/, undefined]]));
    const a = write(googleActions(api), "drive_unshare");
    await expect(a.prepare({ file_id: "f1", email: "c@x.com" })).rejects.toThrow(/공유되어 있지 않습니다/);
    await expect(a.prepare({ file_id: "f1", email: "owner@x.co" })).rejects.toThrow(/소유자/);
    await expect(a.prepare({ file_id: "f1", email: "b@x.com" })).rejects.toThrow(/이어받은/);
    const p = await a.prepare({ file_id: "f1", email: "a@x.com" });
    expect(p.summary).toBe("Drive 공유 빼기: 회의록 11-10 ✕ a@x.com");
    const r = await a.execute(p.payload);
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual(["https://www.googleapis.com/drive/v3/files/f1/permissions/p1"]);
    expect(r.text).toBe("공유를 뺐습니다: 회의록 11-10 ✕ a@x.com");
  });
});

describe("되돌리기 선언(G1-5, O-14)", () => {
  const reversibleOf = (a: WriteAction, p: unknown) => (typeof a.reversible === "function" ? a.reversible(p) : !!a.reversible) && !!a.undo;

  it("일정 바꾸기: 참석자 없으면 되돌릴 수 있고 undo 는 바꾼 칸의 앞 값으로 PATCH(알림 없음), 참석자 있으면 되돌릴 수 없음", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/events\/ev1$/, { id: "ev1", summary: "가짜 치과", start: { date: "2026-12-09" }, end: { date: "2026-12-10" } }],
      [/^GET .*\/events\/ev2$/, { id: "ev2", summary: "가짜 회의", start: { dateTime: "2026-12-10T10:00:00+09:00" }, end: { dateTime: "2026-12-10T11:00:00+09:00" }, attendees: [{ email: "kim@example.com" }] }],
      [/^PATCH .*\/events\/ev1$/, { id: "ev1", summary: "가짜 치과", start: { date: "2026-12-09" }, end: { date: "2026-12-10" } }],
    ]);
    const a = write(googleActions(api), "calendar_update_event");
    const p = await a.prepare({ event_id: "ev1", start: "2026-12-09T17:00", location: "가짜 의원" });
    expect((p.payload as { before: unknown }).before).toEqual({ location: "", start: { date: "2026-12-09", dateTime: null, timeZone: null }, end: { date: "2026-12-10", dateTime: null, timeZone: null } });
    expect(reversibleOf(a, p.payload)).toBe(true);
    const said = await a.undo!(p.payload, { text: "" });
    expect(said).toMatch(/^일정을 되돌렸습니다: 가짜 치과/);
    const patch = calls.find((c) => c.method === "PATCH")!;
    expect(patch.opts.query).toMatchObject({ sendUpdates: "none" });
    expect(patch.opts.json).toEqual((p.payload as { before: unknown }).before);

    const g = await a.prepare({ event_id: "ev2", title: "가짜 바뀐 회의" });
    expect(reversibleOf(a, g.payload)).toBe(false);
    // 앞 값이 없는 옛 payload 도 되돌릴 수 없음
    expect(reversibleOf(a, { calendarId: "primary", eventId: "ev1", patch: { summary: "x" }, notify: false })).toBe(false);
  });

  it("Google 할 일 완료·바꾸기: 완료는 열려 있던 것만 되돌림(needsAction 으로), 바꾸기는 앞 값으로", async () => {
    const { api, calls } = fakeApi([
      [/^GET .*\/tasks\/t1$/, { id: "t1", title: "가짜 장보기", status: "needsAction" }],
      [/^GET .*\/tasks\/t2$/, { id: "t2", title: "가짜 끝낸 일", status: "completed" }],
      [/^PATCH .*\/tasks\/t1$/, { id: "t1", title: "가짜 장보기" }],
    ]);
    const done = write(googleActions(api), "tasks_complete_task");
    const p1 = await done.prepare({ task_id: "t1" });
    expect(reversibleOf(done, p1.payload)).toBe(true);
    expect(reversibleOf(done, (await done.prepare({ task_id: "t2" })).payload)).toBe(false);
    await done.undo!(p1.payload, { text: "" });
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.opts.json).toEqual({ status: "needsAction", completed: null });

    const upd = write(googleActions(api), "tasks_update_task");
    const p2 = await upd.prepare({ task_id: "t1", title: "가짜 큰 장보기", due: "2026-12-12" });
    expect((p2.payload as { before: unknown }).before).toEqual({ title: "가짜 장보기", due: null });
    expect(reversibleOf(upd, p2.payload)).toBe(true);
    await upd.undo!(p2.payload, { text: "" });
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.opts.json).toEqual({ title: "가짜 장보기", due: null });
  });

  it("되돌릴 수 없는 쓰기(메일·공유·지우기·Docs·Sheets)는 선언이 없다", () => {
    const actions = googleActions(fakeApi([]).api);
    const declared = actions.filter((a): a is WriteAction => a.kind === "write" && !!a.reversible && !!a.undo).map((a) => a.name);
    expect(declared).toEqual(["calendar_create_event", "calendar_update_event", "tasks_create_task", "tasks_update_task", "tasks_complete_task"]);
  });
});

describe("영어판(O-51 ②-2b) — 사람이 보는 카드·결과 글만 주인 언어로", () => {
  it("en: 카드 제목·본문·날짜·실행 결과가 영어, 도구 설명(모델 글)은 한국어 그대로", async () => {
    setLanguage("en");
    try {
      const { api } = fakeApi([[/^POST .*\/calendars\/primary\/events$/, { id: "e", summary: "Dentist", start: { dateTime: "2026-10-20T23:30:00+09:00" }, end: { dateTime: "2026-10-21T00:30:00+09:00" } }]]);
      const a = write(googleActions(api), "calendar_create_event");
      const p = await a.prepare({ title: "Dentist", start: "2026-10-20T23:30", location: "Gangnam" });
      expect(p.summary).toBe("Create event: Dentist");
      expect(p.detail).toBe("Time: Tue, Oct 20 23:30 ~ Wed, Oct 21 00:30\nLocation: Gangnam");
      const r = await a.execute(JSON.parse(JSON.stringify(p.payload)));
      expect(r.text).toBe("Created the event: Dentist (Tue, Oct 20 23:30 ~ Wed, Oct 21 00:30)");
      expect(a.description).toBe("일정을 만든다(사용자 승인 후 실행). 참석자를 넣으면 초대 메일이 간다.");
      const t = write(googleActions(fakeApi([]).api), "tasks_create_task");
      expect((await t.prepare({ title: "Pay rent", due: "2026-10-20" })).detail).toBe("Due: Tue, Oct 20, 2026");
      expect((await t.prepare({ title: "Pay rent" })).detail).toBe("No due date");
    } finally {
      setLanguage("ko");
    }
  });

  it("ko: 같은 카드가 옮기기 전 글 그대로(바이트)", async () => {
    const t = write(googleActions(fakeApi([]).api), "tasks_create_task");
    expect((await t.prepare({ title: "월세", due: "2026-10-20", notes: "자동이체" })).detail).toBe("마감: 2026년 10월 20일 (화)\n메모: 자동이체");
    expect((await t.prepare({ title: "월세" })).detail).toBe("마감 없음");
  });
});
