// 작업실 자리 영어판(O-51 ②-2b): 한국어는 옮기기 전 글 그대로(바이트 같음), 주인 언어가 en 이면 영어.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import type { Approval } from "../api.ts";
import { collapsedLine, decidedWord, remainingShort } from "../approvals.tsx";
import { sessionNameError } from "../cc.ts";
import { ctxText, STATE } from "../sessions.tsx";
import { resetClock, untilText, usageBar } from "../usage.ts";
import { AskRow } from "./ask-row.tsx";
import { sendSentence } from "./dispatch-model.ts";
import { BANDS, projectSub, roomBands } from "./room-model.ts";
import { agoWord, projectMeta } from "./workshop-list.tsx";
import type { ProjectView } from "./projects-api.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");
const now = Date.parse("2026-10-20T05:00:00.000Z"); // 서울 14:00
const card = (o: Partial<Approval>): Approval => ({ id: "a1", source: "cc", action: "claude_code.permission", summary: "s", detail: "", status: "pending", execStatus: null, createdAt: "2026-10-20T04:58:00.000Z", expiresAt: "2026-10-21T05:00:00.000Z", ...o }) as Approval;
const proj = { approvals: 2, doing: null, summary: null, lastAt: now - 3 * 86_400_000, sessions: [{ state: "working" }], counts: { working: 1 } } as unknown as ProjectView;

describe("한국어는 옮기기 전 글 그대로", () => {
  it("사용량·세션·승인", () => {
    expect(untilText("2026-10-21T09:30:00.000Z", now)).toBe("1일 4시간");
    expect(resetClock("2026-10-21T00:00:00.000Z", now)).toBe("내일 오전 9:00");
    expect(usageBar(null, { now, failed: true }).windows[0]!.title).toBe("5시간 사용량 확인 안 됨 — core 에서 못 읽음");
    expect(STATE.waiting_input.label).toBe("입력 대기");
    expect(ctxText({ percent: 47.2, tokens: 466171, window: 1_000_000, at: "2026-10-20T05:00:00.000Z" })).toBe("컨텍스트 47%, 466k/1M");
    expect(sessionNameError("가".repeat(61))).toBe("이름은 60자 이내여야 합니다(지금 61자)");
    expect(remainingShort("2026-10-21T05:00:00.000Z", now)).toBe("1일 남음");
    expect(decidedWord(card({ status: "approved", execStatus: "succeeded" }))).toEqual({ what: "허락함", fail: false });
    expect(collapsedLine(card({ payload: { toolName: "Bash" } }))).toMatchObject({ title: "Bash 허락을 기다려요" });
  });
  it("방·목록·시키기", () => {
    expect(BANDS.map((b) => b.label)).toEqual(["세션", "맡긴 일", "회의록", "문서", "할 일"]);
    expect(roomBands({ sessions: [], now }).find((b) => b.key === "aside")!.note).toBe("읽는 중");
    expect(projectSub(proj, now)).toBe("승인 기다림 2");
    expect(projectSub({ ...proj, approvals: 0 }, now)).toBe("3일 조용");
    expect(projectMeta(proj, now)).toBe("세션 1 · 승인 기다림 2 · 도는 중 1 · 3일 전");
    expect(agoWord(now - 30_000, now)).toBe("방금");
    expect(sendSentence({ target: "cc", session: null, newSession: { cwd: "/Users/x/Projects/otto" } } as never)).toBe("새 세션(otto)으로 보냅니다");
    const html = renderToStaticMarkup(<AskRow face={{ href: "#/x", title: "main", more: 2 }} />);
    expect(html).toContain('aria-label="승인 기다림 — main 외 2개 세션 열기"');
    expect(text(html)).toContain("승인 기다림main 외 2");
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 함수·표가 영어로", () => {
    setLanguage("en");
    expect(untilText("2026-10-21T09:30:00.000Z", now)).toBe("1d 4h");
    expect(resetClock("2026-10-21T00:00:00.000Z", now)).toBe("tomorrow 9:00 AM");
    expect(usageBar(null, { now, failed: true }).windows[0]!.title).toBe("5h usage unknown — couldn't read from core");
    expect(STATE.waiting_input.label).toBe("Waiting for input");
    expect(sessionNameError("")).toBe("Enter a name");
    expect(decidedWord(card({ status: "approved", execStatus: "succeeded" })).what).toBe("Allowed");
    expect(BANDS.map((b) => b.label)).toEqual(["Sessions", "Delegated", "Meeting notes", "Docs", "To-dos"]);
    expect(projectMeta(proj, now)).toBe("1 session · 2 awaiting approval · 1 running · 3d ago");
    const html = renderToStaticMarkup(<AskRow face={{ href: "#/x", title: "main", more: 2 }} />);
    expect(html).toContain('aria-label="Awaiting approval — open session main +2 more"');
  });
});
