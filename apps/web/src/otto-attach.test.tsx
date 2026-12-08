// OTTO 대화 첨부(2026-11-12): 종류 가르기·한도·보낸 글의 첨부 목록·입력칸 클립 단추·말풍선
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Message } from "./api.ts";
import { attachKind, planOttoAttach, sentAttachments, type AttachItem } from "./otto-attach.ts";
import { Composer, UserMessage } from "./otto-chat.tsx";

const f = (name: string, type: string, size = 100) => ({ name, type, size });
const have = (kind: "image" | "pdf" | "text"): Pick<AttachItem, "send"> => ({ send: kind === "image" ? { kind, name: "a.png", mime: "image/png", data: "" } : kind === "pdf" ? { kind, name: "a.pdf", data: "" } : { kind, name: "a.txt", text: "" } });

describe("첨부 종류", () => {
  it("사진 · PDF · 글 파일만(나머지는 null)", () => {
    expect(attachKind(f("a.heic", "image/heic"))).toBe("image");
    expect(attachKind(f("계약서.PDF", ""))).toBe("pdf");
    expect(attachKind(f("메모.md", ""))).toBe("text");
    expect(attachKind(f("data.json", "application/json"))).toBe("text");
    expect(attachKind(f("a.zip", "application/zip"))).toBeNull();
    expect(attachKind(f("a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"))).toBeNull();
  });
});

describe("첨부 한도(core 와 같게)", () => {
  it("사진 4장 · PDF 2개 · 글 파일 3개 · 모두 6개까지, 넘치는 것은 빼고 까닭 한 줄", () => {
    const five = planOttoAttach([1, 2, 3, 4, 5].map((i) => f(`${i}.png`, "image/png")), []);
    expect(five.take).toHaveLength(4);
    expect(five.error).toBe("사진은 한 번에 4장까지입니다");
    expect(planOttoAttach([f("c.pdf", "application/pdf")], [have("pdf"), have("pdf")])).toEqual({ take: [], error: "PDF 는 한 번에 2개까지입니다" });
    expect(planOttoAttach([f("d.txt", "text/plain")], [have("text"), have("text"), have("text")]).error).toBe("글 파일은 한 번에 3개까지입니다");
    const full = [have("image"), have("image"), have("image"), have("pdf"), have("text"), have("text")];
    expect(planOttoAttach([f("x.png", "image/png")], full)).toEqual({ take: [], error: "첨부는 한 번에 6개까지입니다" });
  });
  it("못 붙이는 종류 · 빈 파일 · 큰 PDF 는 뺀다", () => {
    expect(planOttoAttach([f("a.zip", "application/zip")], []).error).toBe("a.zip: 사진·PDF·글 파일만 붙일 수 있습니다");
    expect(planOttoAttach([f("a.txt", "text/plain", 0)], []).error).toBe("a.txt: 빈 파일입니다");
    expect(planOttoAttach([f("big.pdf", "application/pdf", 11 * 1024 * 1024)], []).error).toBe("big.pdf: PDF 가 너무 큽니다(10MB 까지)");
    expect(planOttoAttach([f("ok.pdf", "application/pdf", 1024)], [])).toEqual({ take: [f("ok.pdf", "application/pdf", 1024)], error: null });
  });
});

const msg = (meta: Message["meta"], content = "이것 좀 봐 줘"): Message => ({ id: "m1", threadId: "t 1", role: "user", content, status: "complete", model: null, meta, createdAt: "2026-11-12T06:00:00Z" });
const META = { attachments: { group: "g", items: [{ kind: "image", name: "화면.png", mime: "image/png", bytes: 2048 }, { kind: "pdf", name: "계약서.pdf", mime: "application/pdf", bytes: 3 * 1024 * 1024 }, { kind: "zip", name: "x.zip", bytes: 1 }] } };

describe("보낸 글의 첨부", () => {
  it("meta.attachments 목록 → 내려받는 주소(번호는 목록 자리 그대로), 모르는 종류는 뺀다", () => {
    expect(sentAttachments(msg(META))).toEqual([
      { kind: "image", name: "화면.png", bytes: 2048, href: "/api/threads/t%201/messages/m1/attachments/0" },
      { kind: "pdf", name: "계약서.pdf", bytes: 3 * 1024 * 1024, href: "/api/threads/t%201/messages/m1/attachments/1" },
    ]);
    expect(sentAttachments(msg(null))).toEqual([]);
    expect(sentAttachments(msg({ attachments: "x" }))).toEqual([]);
  });
  it("말풍선: 첨부가 없으면 예전 그대로 글만, 있으면 글 + 사진(작은 그림) + 파일 칩(내려받기)", () => {
    // 12-04 대화방 문법: 내 말풍선은 공통 부품(오른쪽 말풍선 + 보낸 시각)
    expect(renderToStaticMarkup(<UserMessage m={msg(null)} />)).toMatch(/^<div class="ccs-req msg-me"[^>]*>(<time class="ccs-req__time"[^>]*>[^<]+<\/time>)?<div class="ccs-req__bubble"><div class="ccs-req__text">이것 좀 봐 줘<\/div><\/div><\/div>$/);
    const h = renderToStaticMarkup(<UserMessage m={msg(META)} />);
    expect(h).toContain('<p class="msg__text">이것 좀 봐 줘</p>');
    expect(h).toContain('<img src="/api/threads/t%201/messages/m1/attachments/0" alt="화면.png"');
    expect(h).toMatch(/<a class="msg__att" href="\/api\/threads\/t%201\/messages\/m1\/attachments\/1" download="계약서.pdf"[^>]*><span class="composer__att-ext">PDF<\/span>/);
    expect(h).toContain("3MB");
    // 첨부만 보낸 글: 빈 글 줄을 그리지 않는다
    expect(renderToStaticMarkup(<UserMessage m={msg(META, "")} />)).not.toContain("msg__text");
  });
});

describe("입력칸 클립 단추", () => {
  const composer = (attach: boolean) =>
    renderToStaticMarkup(<Composer handle={{ current: null }} draftKey="t" disabled={false} suggest={false} onSend={() => {}} onStop={() => {}} onFocus={() => {}} attach={attach} />);
  it("attach 를 켠 입력칸에만 클립 단추와 파일 고르기가 있다", () => {
    const on = composer(true);
    expect(on).toContain('class="composer__clip"');
    expect(on).toContain('aria-label="파일 붙이기(사진, PDF, 글 파일)"');
    expect(on).toMatch(/<input type="file" multiple="" hidden=""/);
    const off = composer(false);
    expect(off).not.toContain("composer__clip");
    expect(off).not.toContain('type="file"');
  });
});
