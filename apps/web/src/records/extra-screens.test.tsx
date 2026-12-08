// 기록 탭 4(U39): 비밀 보관함·사진·직접 만드는 앱 화면 시험(모모 vault.test.tsx·custom-app.test.tsx 를 OTTO API 꼴로 다시 씀).
// apps/web 시험에는 DOM 이 없어 단추 일은 화면이 쓰는 흐름 함수(vault-flow·photos-flow·custom-flow)를 바로 부르고, 몸은 정적 그림으로 본다(NOTES 함정).
// 모모 시험 중 구글 가짜 대리(FakeGoogle)·시트 만들기·드라이브 사진·차트(views) 시험은 그 기능이 OTTO 에 없어 뺐다(open-items U39).
// 시험 자료의 비밀 값은 가짜다.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { customIcon, ICON_OF } from "./custom/icons.ts";
import { ColsEditor } from "./custom/custom-app.tsx";
import { blankDraft, buildSpec, colsOfSpec, createCustomApp, draftOf, initialCustom, rowOfCustom, rowText, saveCustomRow, saveCustomSpec, type ColDraft } from "./custom/custom-flow.ts";
import type { CustomAppFull, CustomRowData, CustomSpecInfo, PhotoInfo, VaultMeta } from "./extra-api.ts";
import { PhotoGrid } from "./photos/photos-app.tsx";
import { attachableApps, attachedText, attachPhoto, detachPhoto, recordChoice, uploadNotice, uploadPhotos } from "./photos/photos-flow.ts";
import { SecretList, VaultUnavailableNotice } from "./vault/vault-app.tsx";
import { changedFields, fieldsOf, filterItems, loadVault, MASK, revealSecret, saveSecret, validateSecret } from "./vault/vault-flow.ts";
import { REGISTRY } from "./test-fake-api.ts";
import { colsOf, rowOf } from "./model.ts";
import { MediaView, posterSrc } from "./media.tsx";
import { Viewer } from "./viewer.tsx";
import { textBlock } from "./doc-blocks.ts";

interface Call {
  method: string;
  path: string;
  body: unknown;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** 부른 요청을 모으고 answer(method, path, body)가 준 응답을 돌려주는 가짜 fetch */
function fake(answer: (method: string, path: string, body: unknown) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), "http://otto.test");
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : (init?.body ?? null);
      calls.push({ method, path: url.pathname + url.search, body });
      return answer(method, url.pathname, body);
    }),
  );
  return calls;
}
afterEach(() => vi.unstubAllGlobals());
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

// ── 비밀 보관함 ─────────────────────────────
const SECRET = "FAKE-pw-7Qx!z";
const metas: VaultMeta[] = [
  { id: 1, title: "가짜 은행", kind: "bank", tags: ["금융"], date: "2026-12-01", updatedAt: "" },
  { id: 2, title: "가짜 와이파이", kind: "password", tags: ["집"], date: null, updatedAt: "" },
];
const secret1 = { ...metas[0]!, value: SECRET, account: "tester", note: "시험용" };
const listProps = { items: metas, tags: ["금융", "집"], q: "", tag: null, onQuery: () => {}, onTag: () => {}, onShow: () => {}, onHide: () => {}, onCopy: () => {}, onEdit: () => {} };

describe("비밀 보관함", () => {
  it("목록: 값은 기본으로 가려져 있고(••••••••) 이름·종류·태그만 보인다, 값 API 는 안 불린다", async () => {
    const calls = fake((m, p) => (p === "/api/vault" ? json(200, { items: metas }) : json(404, {})));
    const load = await loadVault();
    expect(load.phase).toBe("ready");
    const h = renderToStaticMarkup(<SecretList {...listProps} items={load.phase === "ready" ? load.items : []} revealed={{}} />);
    expect(text(h)).toContain("가짜 은행");
    expect(text(h)).toContain("계좌");
    expect(h.split(MASK).length - 1).toBe(2); // 두 줄 모두 가림
    expect(h).toContain("보기");
    expect(h).not.toContain(SECRET);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /api/vault"]); // reveal 없음
  });

  it("「보기」를 누르면 값 API(POST /api/vault/:id/reveal)를 부르고 그 줄만 값이 보인다", async () => {
    const calls = fake((m, p) => (p === "/api/vault/1/reveal" && m === "POST" ? json(200, { item: secret1 }) : json(404, {})));
    const it = await revealSecret(1);
    expect(calls).toEqual([{ method: "POST", path: "/api/vault/1/reveal", body: null }]);
    expect(it.value).toBe(SECRET);
    const h = renderToStaticMarkup(<SecretList {...listProps} revealed={{ 1: it }} />);
    expect(h).toContain(SECRET);
    expect(h.split(MASK).length - 1).toBe(1); // 다른 한 줄은 그대로 가림
    expect(text(h)).toContain("tester");
    expect(h).toContain("가리기");
  });

  it("열쇠 없음(503 vault_unavailable)이면 오류가 아니라 안내 글(까닭 + 할 일)", async () => {
    fake(() => json(503, { error: "vault_unavailable", reason: "no_key", message: "보관함 열쇠가 없어요." }));
    const load = await loadVault();
    expect(load).toMatchObject({ phase: "unavailable", reason: "no_key" });
    if (load.phase !== "unavailable") throw new Error("unreachable");
    const t = text(renderToStaticMarkup(<VaultUnavailableNotice load={load} />));
    expect(t).toContain("보관함 열쇠가 없어서 열 수 없어요");
    expect(t).toContain("보관함 열쇠가 없어요.");
    expect(t).toContain("node scripts/vault-key.mjs");
  });

  it("값 읽기가 503 이면 VaultUnavailableError(화면이 목록을 다시 읽어 안내로 바뀐다), 그 밖 오류는 그대로", async () => {
    fake(() => json(503, { error: "vault_unavailable", reason: "wrong_key", message: "다른 열쇠예요" }));
    await expect(revealSecret(1)).rejects.toMatchObject({ reason: "wrong_key", message: "다른 열쇠예요" });
    fake(() => json(500, { message: "고장" }));
    await expect(loadVault()).rejects.toThrow("고장 (500)");
  });

  it("찾기는 이름·태그만(값은 목록에 오지 않는다), 태그 거르기, 이름순", () => {
    expect(filterItems(metas, "은행", null).map((i) => i.id)).toEqual([1]);
    expect(filterItems(metas, "집", null).map((i) => i.id)).toEqual([2]);
    expect(filterItems(metas, SECRET, null)).toEqual([]);
    expect(filterItems(metas, "", "금융").map((i) => i.id)).toEqual([1]);
    expect(filterItems(metas, "", null).map((i) => i.id)).toEqual([2, 1]);
  });

  it("저장: 새 비밀은 POST 한 번, 있던 비밀은 바뀐 칸만 PATCH, 바뀐 게 없으면 서버에 안 간다", async () => {
    const calls = fake((m) => (m === "POST" ? json(201, { item: metas[0] }) : json(200, { item: metas[0] })));
    const f = { ...fieldsOf(null, "2026-12-08"), title: " 가짜 카드 ", kind: "card" as const, value: SECRET, tags: ["금융"] };
    expect(await saveSecret(null, f)).toBeNull();
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/vault" });
    expect(calls[0]!.body).toMatchObject({ title: "가짜 카드", kind: "card", value: SECRET, date: "2026-12-08" });
    calls.length = 0;
    const before = fieldsOf(secret1, "");
    expect(await saveSecret(secret1, { ...before })).toBeNull();
    expect(calls).toEqual([]);
    expect(await saveSecret(secret1, { ...before, note: "고침" })).toBeNull();
    expect(calls).toEqual([{ method: "PATCH", path: "/api/vault/1", body: { note: "고침" } }]);
    expect(changedFields(before, { ...before, date: "" })).toEqual({ date: null });
  });

  it("검사: 이름·새 비밀의 값이 비면 까닭 글, 서버에 안 간다", async () => {
    const calls = fake(() => json(201, {}));
    expect(validateSecret(fieldsOf(null, "2026-12-08"), true)).toEqual(["이름(서비스)을 적어 주세요", "값을 적어 주세요"]);
    expect(await saveSecret(null, fieldsOf(null, "2026-12-08"))).toHaveLength(2);
    expect(calls).toEqual([]);
  });
});

// ── 사진 ─────────────────────────────
const photo = (id: number, o: Partial<PhotoInfo> = {}): PhotoInfo => ({ id, path: `2026/12/${id}.jpg`, ext: "jpg", mime: "image/jpeg", bytes: 10, takenAt: null, width: null, height: null, caption: "", recordKind: null, recordId: null, createdAt: "", ...o });

describe("사진", () => {
  it("사진을 고르면 장마다 업로드 API(POST /api/photos multipart)를 부른다, 한 장이 실패해도 나머지는 계속", async () => {
    const calls = fake((_m, _p, body) => {
      const name = (body as FormData).get("file") instanceof File ? ((body as FormData).get("file") as File).name : "";
      return name === "bad.jpg" ? json(400, { message: "사진 형식이 아니에요" }) : json(201, { photo: photo(name === "a.jpg" ? 1 : 2), created: true });
    });
    const files = ["a.jpg", "bad.jpg", "b.jpg"].map((n) => new File(["x"], n, { type: "image/jpeg" }));
    const r = await uploadPhotos(files);
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["POST /api/photos", "POST /api/photos", "POST /api/photos"]);
    expect(calls[0]!.body).toBeInstanceOf(FormData);
    expect(r.added.map((p) => p.id)).toEqual([1, 2]);
    expect(r.failed).toEqual([{ name: "bad.jpg", message: "사진 형식이 아니에요 (400)" }]);
    expect(uploadNotice(r)).toBe("2장 올렸어요, 1장은 못 올렸어요");
  });

  it("같은 사진을 다시 올리면(200) 「이미 있었어요」", async () => {
    fake(() => json(200, { photo: photo(1), created: false }));
    const r = await uploadPhotos([new File(["x"], "a.jpg")]);
    expect(r.same).toHaveLength(1);
    expect(uploadNotice(r)).toBe("1장은 이미 있었어요");
  });

  it("썸네일 격자: 사진 주소는 같은 출처 /api/photos/:id/file, 붙은 기록 표지, HEIC 는 형식 이름 자리", () => {
    const photos = [photo(1, { caption: "점심", recordKind: "meal", recordId: 12 }), photo(2, { ext: "heic", path: "2026/12/2.heic" })];
    const h = renderToStaticMarkup(<PhotoGrid photos={photos} onOpen={() => {}} attached={(p) => attachedText(p, REGISTRY)} />);
    expect(h).toContain('src="/api/photos/1/file"');
    expect(h).not.toContain("/api/photos/2/file");
    expect(text(h)).toContain("식사 #12");
    expect(text(h)).toContain("HEIC");
  });

  it("기록에 붙이기·떼기는 PATCH(recordKind·recordId, 떼기는 null), 붙일 수 있는 앱은 표가 있는 레지스트리 앱", async () => {
    const calls = fake(() => json(200, { photo: photo(1) }));
    await attachPhoto(1, "ledger", 11);
    await detachPhoto(1);
    expect(calls).toEqual([
      { method: "PATCH", path: "/api/photos/1", body: { recordKind: "ledger", recordId: 11 } },
      { method: "PATCH", path: "/api/photos/1", body: { recordKind: null, recordId: null } },
    ]);
    expect(attachableApps(REGISTRY).map((a) => a.app)).not.toContain("videos");
    expect(attachableApps(REGISTRY).map((a) => a.app)).toContain("ledger");
  });

  it("기록 고르기 줄 이름은 날짜 · 제목", () => {
    const ledger = REGISTRY.find((a) => a.app === "ledger")!;
    expect(recordChoice(ledger, { id: 11, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-12-08", kind: "expense", amount: 12000, memo: "김치찌개" })).toEqual({ id: 11, label: "2026년 12월 8일 화요일 · 김치찌개" });
  });
});

// ── 직접 만드는 앱 ─────────────────────────────
const spec2: CustomSpecInfo = { format: 1, cols: [{ key: "c1", header: "물 마신 양", kind: "number", unit: "ml", required: true }, { key: "c2", header: "때", kind: "select", options: ["아침", "점심"] }], date: undefined as never, icon: "GlassWater", hue: "sky", views: [{ type: "bar" }] };
delete (spec2 as { date?: unknown }).date;
const app2: CustomAppFull = { id: 3, name: "물 마시기", spec: spec2, archivedAt: null };
const drafts2 = (): ColDraft[] => [
  { ...blankDraft(), header: "물 마신 양", kind: "number", unit: "ml", required: true },
  { ...blankDraft(), header: "때", kind: "select", optionsText: "아침, 점심" },
];

describe("직접 만드는 앱", () => {
  it("칸 두 개를 정의해 앱을 만든다(POST /api/custom-apps, key c1·c2), 이어서 줄을 넣는다(POST rows)", async () => {
    const calls = fake((m, p, body) => {
      if (p === "/api/custom-apps" && m === "POST") return json(201, { app: { ...app2, spec: (body as { spec: CustomSpecInfo }).spec } });
      if (p === "/api/custom-apps/3/rows" && m === "POST") return json(201, { row: { id: 1, appId: 3, date: null, data: (body as { data: object }).data, createdAt: "", updatedAt: "" } });
      return json(404, {});
    });
    const r = await createCustomApp(" 물 마시기 ", drafts2());
    expect(r.errors).toEqual([]);
    expect(calls[0]).toMatchObject({ method: "POST", path: "/api/custom-apps" });
    expect(calls[0]!.body).toEqual({
      name: "물 마시기",
      spec: { format: 1, cols: [{ key: "c1", header: "물 마신 양", kind: "number", unit: "ml", required: true }, { key: "c2", header: "때", kind: "select", options: ["아침", "점심"] }] },
    });
    const spec = r.app!.spec;
    const why = await saveCustomRow(3, spec, null, { c1: 250, c2: "아침" });
    expect(why).toBeNull();
    expect(calls[1]).toEqual({ method: "POST", path: "/api/custom-apps/3/rows", body: { data: { c1: 250, c2: "아침" } } });
  });

  it("줄 입력: 꼭 채울 칸이 비면 까닭 글(서버에 안 감), 빈 칸은 보내지 않는다", async () => {
    const calls = fake(() => json(201, { row: {} }));
    expect(await saveCustomRow(3, spec2, null, { c1: null, c2: "점심" })).toBe("물 마신 양을(를) 채워 주세요");
    expect(calls).toEqual([]);
    await saveCustomRow(3, spec2, null, { c1: 100, c2: "" });
    expect(calls[0]!.body).toEqual({ data: { c1: 100 } });
  });

  it("줄을 고치면 바뀐 칸만 PATCH, 안 바뀌면 안 부른다", async () => {
    const calls = fake(() => json(200, { row: {} }));
    const raw: CustomRowData = { id: 5, appId: 3, date: null, data: { c1: 250, c2: "아침" }, createdAt: "", updatedAt: "" };
    const row = rowOfCustom(spec2, raw);
    expect(await saveCustomRow(3, spec2, row, { ...row.values })).toBeNull();
    expect(calls).toEqual([]);
    await saveCustomRow(3, spec2, row, { ...row.values, c1: 300 });
    expect(calls).toEqual([{ method: "PATCH", path: "/api/custom-apps/3/rows/5", body: { data: { c1: 300 } } }]);
  });

  it("정의 검사: 이름 빈 칸·고를 값 없는 고르기·모두 숨김·이름 겹침은 까닭 글, 칸이 없으면 만들지 않는다", async () => {
    const calls = fake(() => json(201, {}));
    expect(buildSpec(null, [{ ...blankDraft(), header: "" }]).errors).toContain("칸 1: 이름을 적어 주세요");
    expect(buildSpec(null, [{ ...blankDraft(), header: "때", kind: "select" }]).errors[0]).toContain("고를 값");
    expect(buildSpec(null, [{ ...blankDraft(), header: "a", hidden: true }]).errors).toContain("보이는 칸이 하나는 있어야 해요");
    expect(buildSpec(null, [{ ...blankDraft(), header: "a" }, { ...blankDraft(), header: "a" }]).errors).toContain("이름 「a」 이 겹쳐요");
    expect((await createCustomApp("", [])).errors).toEqual(["앱 이름을 적어 주세요", "칸이 하나는 있어야 해요"]);
    expect(calls).toEqual([]);
  });

  it("칸 정의 고치기: 그 밖 열쇠(icon·hue·views)는 그대로, 새 칸 key 는 안 겹친다, 뺀 칸은 hidden 으로 남고 이름이 같으면 name 을 안 보낸다", async () => {
    const calls = fake((_m, _p, body) => json(200, { app: { ...app2, spec: (body as { spec: CustomSpecInfo }).spec } }));
    const drafts = [draftOf(spec2.cols[0]!), { ...blankDraft(), header: "메모" }];
    const r = await saveCustomSpec(app2, "물 마시기", drafts);
    expect(r.errors).toEqual([]);
    const sent = calls[0]!.body as { name?: string; spec: CustomSpecInfo };
    expect(sent.name).toBeUndefined();
    expect(sent.spec).toMatchObject({ icon: "GlassWater", hue: "sky", views: [{ type: "bar" }] });
    expect(sent.spec.cols.map((c) => [c.key, !!c.hidden])).toEqual([["c1", false], ["c3", false], ["c2", true]]);
    expect(sent.spec.cols.find((c) => c.key === "c2")).toMatchObject({ header: "때", kind: "select", options: ["아침", "점심"] });
  });

  it("줄 제목은 record 모양({칸})대로, 없으면 보이는 칸 앞쪽 값(단위 붙여)", () => {
    const row = rowOfCustom(spec2, { id: 1, appId: 3, date: null, data: { c1: 250, c2: "아침" }, createdAt: "", updatedAt: "" });
    expect(rowText(spec2, row)).toBe("250ml · 아침");
    expect(rowText({ ...spec2, record: { title: "{c2} {c1}" } }, row)).toBe("아침 250ml");
    expect(colsOfSpec(spec2)[1]).toMatchObject({ kind: "select", options: ["아침", "점심"] });
    expect(initialCustom({ ...spec2, date: "c3" }, "2026-12-08")).toEqual({ c3: "2026-12-08" });
  });

  it("칸 정의 편집 목록: 두 칸이 보이고, 있던 칸은 종류를 못 바꾼다(비활성)·숨기기, 새 칸은 빼기", () => {
    const h = renderToStaticMarkup(<ColsEditor drafts={[draftOf(spec2.cols[0]!), blankDraft()]} onChange={() => {}} />);
    expect(h).toContain("칸 1");
    expect(h).toContain("칸 2");
    expect(h).toContain("숨기기");
    expect(h).toContain("이 칸 빼기");
    expect(h).toMatch(/<select[^>]*disabled=""[^>]*aria-label="칸 1 종류"/);
    expect(h).toContain("칸 추가");
  });

  it("앱 아이콘: 정의서 icon 이름 → 웹 아이콘, 모르는 이름은 격자", () => {
    expect(customIcon("GlassWater")).toBe(ICON_OF.GlassWater);
    expect(customIcon("Nope")).toBe("grid");
  });

  it("레지스트리 칸 모양이 아니라 직접 만든 정의라서 기록 칸 변환과 섞이지 않는다", () => {
    const ledger = REGISTRY.find((a) => a.app === "ledger")!;
    expect(colsOf(ledger).length).toBeGreaterThan(0);
    expect(rowOf(ledger, { id: 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "" }).id).toBe("1");
  });
});

describe("본문 속 첨부 동영상·녹음", () => {
  it("동영상 카드: 첫 장면 기억을 살피기 전엔 동영상을 받지 않는다(재생 단추만), 녹음도 마찬가지", () => {
    const v = renderToStaticMarkup(<MediaView m={{ kind: "video", src: "/api/photos/file/2026/12/ab.mp4", name: "IMG_9.mov" }} />);
    expect(posterSrc("/api/x")).toBe("/api/x#t=0.1");
    expect(v).not.toContain("<video");
    expect(v).toContain("IMG_9.mov 재생");
    expect(renderToStaticMarkup(<MediaView m={{ kind: "audio", src: "/api/x/a.m4a", name: "녹음.m4a" }} />)).not.toContain("<video");
  });
  it("본문 보기는 첨부 줄을 이 카드로 그린다", () => {
    const h = renderToStaticMarkup(<Viewer blocks={[textBlock("[IMG_9.mov](/api/photos/file/2026/12/ab.mp4)")]} />);
    expect(h).toContain("IMG_9.mov 재생");
  });
});
