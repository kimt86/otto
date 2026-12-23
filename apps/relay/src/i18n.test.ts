// relay 영어판(O-51 ②-2b): 한국어 글은 옮기기 전과 바이트가 같고, core 가 welcome 에 실은 주인 언어를 따른다.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { CoreToRelay } from "@otto/shared";
import { EventBuffer } from "./buffer.ts";
import { CoreLink } from "./core-link.ts";
import { bootLanguage, language, setLanguage, t, tIn } from "./i18n.ts";
import { trustWaitMessage } from "./new-session.ts";

const dirs: string[] = [];
afterEach(() => {
  setLanguage("ko");
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("relay 글 묶음", () => {
  it("한국어 글은 옮기기 전 글 그대로(바이트)", () => {
    expect(tIn("ko", "relay.cwdMissing")).toBe("세션 폴더를 찾지 못했습니다");
    expect(tIn("ko", "relay.exitStuck", { why: "모르는 창이 떴습니다" })).toBe("닫기 멈춤 — 터미널에서 확인하세요. /exit 때 뜬 창에 답하지 못했습니다(모르는 창이 떴습니다). 아무것도 고르지 않았습니다.");
    expect(tIn("ko", "relay.memoBadNewName")).toBe("새 이름이 맞지 않습니다(.md 로 끝나고 / \\ : 없이)");
    expect(tIn("ko", "relay.shellMax", { max: 8 })).toBe("셸은 한 번에 8개까지 열 수 있습니다. 안 쓰는 셸을 끝내 주세요.");
    expect(tIn("ko", "relay.cliTokenPrompt")).toBe("웹앱 설정 화면에서 받은 호스트 토큰을 붙여 넣고 Enter (화면에 보이지 않음): ");
    expect(trustWaitMessage()).toBe(
      "처음 여는 폴더라 Claude Code 신뢰 질문이 떴습니다. OTTO 세션 목록 맨 위의 신뢰 카드에서 답해 주세요(카드가 안 보이면 core 가 옛 버전입니다 — 맥의 herdr 탭에서 직접 답할 수 있고, 10분 안에 답이 없으면 탭을 닫습니다).",
    );
  });

  it("「이름」「첫 요청」 늦은 쪽지 — 옛 todo.join(\"과 \") 글과 같다", () => {
    expect(tIn("ko", "relay.lateNameAndPrompt")).toBe(`세션은 띄웠지만 화면이 늦게 떠서 ${["이름", "첫 요청"].join("과 ")}은 보내지 않았습니다. 세션 화면에서 보내 주세요.`);
    expect(tIn("ko", "relay.lateName")).toBe("세션은 띄웠지만 화면이 늦게 떠서 이름은 보내지 않았습니다. 세션 화면에서 보내 주세요.");
    expect(tIn("ko", "relay.latePrompt")).toBe("세션은 띄웠지만 화면이 늦게 떠서 첫 요청은 보내지 않았습니다. 세션 화면에서 보내 주세요.");
  });

  it("영어", () => {
    setLanguage("en");
    expect(t("relay.cwdMissing")).toBe("Couldn't find the session folder");
    expect(trustWaitMessage()).toMatch(/^This folder is opened for the first time/);
  });

  it("처음 언어: OTTO_LANGUAGE(모르는 값이면 ko 그대로)", () => {
    bootLanguage({ OTTO_LANGUAGE: "ja" });
    expect(language()).toBe("ko");
    bootLanguage({ OTTO_LANGUAGE: " EN " });
    expect(language()).toBe("en");
    bootLanguage({});
    expect(language()).toBe("en"); // 없으면 바꾸지 않는다
  });
});

describe("welcome 의 lang(주인 언어)", () => {
  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: unknown[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(JSON.parse(s));
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }
  const noop = () => {};
  const link = () => {
    const d = mkdtempSync(path.join(os.tmpdir(), "otto-relay-i18n-"));
    dirs.push(d);
    let ready = 0;
    const l = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0.1.0",
      buffer: new EventBuffer(d),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: { onReady: () => ready++, onDown: noop, onDecision: noop, onPrompt: noop, onInterrupt: noop, onWorktreeRemove: noop, onSessionExit: noop, onTranscript: noop, onShell: noop, onSession: noop, onTrust: noop, onStatusDoc: noop, onRefresh: noop, onLive: noop, onCommands: noop, onDocs: noop },
    });
    return { l, ready: () => ready };
  };

  it("새 core 가 lang 을 실으면 그 언어로, 옛 core(lang 없음)는 지금 언어 그대로, 모르는 언어는 무시하되 welcome 은 받는다", async () => {
    const a = link();
    a.l.start();
    await new Promise((r) => setTimeout(r, 0));
    FakeWS.last.receive({ t: "welcome", lastSeq: 0, lang: "en" });
    expect(a.ready()).toBe(1);
    expect(language()).toBe("en");
    a.l.stop();

    const b = link();
    b.l.start();
    await new Promise((r) => setTimeout(r, 0));
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    expect(b.ready()).toBe(1);
    expect(language()).toBe("en");
    b.l.stop();

    const c = link();
    c.l.start();
    await new Promise((r) => setTimeout(r, 0));
    FakeWS.last.receive({ t: "welcome", lastSeq: 0, lang: "ja" });
    expect(c.ready()).toBe(1);
    expect(language()).toBe("en");
    c.l.stop();
  });

  it("옛 relay 의 welcome 스키마(lang 모름)는 칸만 버리고 받는다", () => {
    // 옛 relay 의 welcome 꼴 그대로(lang 칸 없음) — zod 는 모르는 칸을 버린다
    const OldWelcome = z.object({ t: z.literal("welcome"), lastSeq: z.number().int().nonnegative(), caps: z.array(z.string().max(40)).max(20).optional() });
    expect(OldWelcome.parse({ t: "welcome", lastSeq: 3, caps: ["hooks.subagent"], lang: "en" })).toEqual({ t: "welcome", lastSeq: 3, caps: ["hooks.subagent"] });
    // 새 스키마: 모르는 언어 이름도 welcome 을 거절하지 않는다
    expect(CoreToRelay.parse({ t: "welcome", lastSeq: 3, lang: "ja" })).toMatchObject({ t: "welcome", lang: "ja" });
  });
});
