// 자리 coreApi 영어판(O-51 ②-2b) — 한국어 글은 바이트 그대로, 영어는 주인 언어가 en 일 때만.
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { setLanguage, t } from "../i18n.ts";
import { PROVIDERS } from "../brain/presets.ts";
import { promptIssueMessage } from "./cc.ts";
import { draftRoutes } from "./drafts.ts";

afterEach(() => {
  setLanguage("ko");
});

describe("coreApi 글 묶음", () => {
  it("한국어 글은 옮기기 전과 바이트가 같다", () => {
    expect(t("coreApi.needJsonBody")).toBe("JSON 몸이 필요해요");
    expect(t("coreApi.ccTextMax", { max: "20,000" })).toBe("글은 한 번에 20,000자까지 보낼 수 있습니다");
    expect(t("coreApi.badMemoName")).toBe("새 이름은 .md 로 끝나고 / \\ : 없이 100자까지입니다");
    expect(t("coreApi.fieldIsNeun", { field: "kind", values: "morning·evening" })).toBe("kind 는 morning·evening");
    expect(t("coreApi.acctResetsAt", { when: "11/4(수) 23:00" })).toBe("(11/4(수) 23:00 에 풀림)");
  });

  it("en 이면 영어", () => {
    setLanguage("en");
    expect(t("coreApi.needJsonBody")).toBe("A JSON body is required");
    expect(t("coreApi.fieldIsNeun", { field: "kind", values: "morning·evening" })).toBe("kind must be morning·evening");
    expect(PROVIDERS.find((p) => p.id === "cli")?.label).toBe("Installed CLI agent");
  });

  it("모듈 머리 표·오류 몸은 부를 때의 언어를 따른다", async () => {
    const app = draftRoutes({} as never);
    const ko = await (await app.request("/drafts/..%2Fx")).json();
    expect(ko).toEqual({ error: "bad_path", message: "자료 경로 모양이 틀렸어요" });
    setLanguage("en");
    const en = await (await app.request("/drafts/..%2Fx")).json();
    expect(en).toEqual({ error: "bad_path", message: "Invalid library path" });
    expect(PROVIDERS[0]!.supports.streaming).toBe("Character by character");
  });

  it("zod 까닭 글({ error: () => t() })도 검사할 때의 언어", () => {
    const S = z.object({ text: z.string({ error: () => t("coreApi.ccNoText") }).min(1, { error: () => t("coreApi.ccNoText") }) });
    expect(S.safeParse({ text: "" }).error?.issues[0]?.message).toBe("보낼 글이 없습니다");
    setLanguage("en");
    expect(S.safeParse({}).error?.issues[0]?.message).toBe("Nothing to send");
  });

  it("영어판에서도 이 파일이 단 까닭 글을 고른다(한글 검사만으로는 못 가림)", () => {
    setLanguage("en");
    const msg = t("coreApi.ccNothing");
    expect(promptIssueMessage([{ path: ["x"], message: "Too small" }, { path: [], message: msg }])).toBe(msg);
    expect(promptIssueMessage([{ path: ["images"], message: "Invalid input" }])).toBe("Invalid photo format");
  });
});
