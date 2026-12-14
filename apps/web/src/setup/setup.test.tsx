// 로그인·첫 실행 마법사(O-51 ②-1) 시험 — DOM 없이: 문 고르기, 칸 검사, API 오류 글, 서버 렌더(비밀 값 자리 없음).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SetupRowPanel, setupRowValue } from "./account-panel.tsx";
import { doorFor } from "./door.ts";
import { LoginScreen } from "./login.tsx";
import { isSetupHash, ownerFormProblem, setupApi, stepsFor, waitWord, type AuthState, type SetupStatus } from "./setup-api.ts";
import { SetupWizard } from "./wizard.tsx";

afterEach(() => vi.unstubAllGlobals());

const base: AuthState = { mode: "builtin", owner: true, loggedIn: true, setupCodeNeeded: false, timeZone: "Asia/Seoul", language: "ko", setupDone: true };

const STATUS: SetupStatus = {
  auth: { mode: "builtin" },
  owner: { name: "가짜민준", language: "ko", timeZone: "Asia/Seoul", setupDoneAt: null, from: { name: "settings", timeZone: "default" } },
  brain: { chat: true, light: false },
  secrets: { soniox: { set: true, fromEnv: false }, claude: { set: false, fromEnv: true } },
  restartNeeded: true,
  relayCommand: "pnpm relay:install <호스트 이름> --load",
};

describe("문 고르기", () => {
  it("Access 운영(또는 상태를 못 읽음)은 늘 앱 — #/setup 만 마법사(닫을 수 있음)", () => {
    expect(doorFor(null, false)).toEqual({ kind: "app" });
    const access: AuthState = { ...base, mode: "access" };
    expect(doorFor(access, false)).toEqual({ kind: "app" });
    expect(doorFor(access, true)).toMatchObject({ kind: "setup", first: false });
  });
  it("자체 로그인: 주인 없음 → 마법사, 로그인 전 → 로그인, 마법사 안 마침 → 마법사, 다 됐으면 앱", () => {
    expect(doorFor({ ...base, owner: false, loggedIn: false }, false)).toMatchObject({ kind: "setup", first: true });
    expect(doorFor({ ...base, loggedIn: false }, false)).toMatchObject({ kind: "login" });
    expect(doorFor({ ...base, setupDone: false }, false)).toMatchObject({ kind: "setup", first: true });
    expect(doorFor(base, false)).toEqual({ kind: "app" });
    expect(doorFor(base, true)).toMatchObject({ kind: "setup", first: false });
  });
  it("#/setup 주소", () => {
    expect(isSetupHash("#/setup")).toBe(true);
    expect(isSetupHash("#/settings")).toBe(false);
  });
});

describe("칸 검사", () => {
  const f = { name: "가짜민준", password: "correct horse", again: "correct horse", passkeyOnly: false, code: "", codeNeeded: false };
  it("이름·코드·비밀번호 길이·두 번 같음", () => {
    expect(ownerFormProblem(f)).toBeNull();
    expect(ownerFormProblem({ ...f, name: " " })).toMatch(/이름/);
    expect(ownerFormProblem({ ...f, codeNeeded: true })).toMatch(/설정 코드/);
    expect(ownerFormProblem({ ...f, password: "short", again: "short" })).toMatch(/10자/);
    expect(ownerFormProblem({ ...f, again: "different one" })).toMatch(/달라요/);
    expect(ownerFormProblem({ ...f, password: "", again: "", passkeyOnly: true })).toBeNull();
  });
  it("걸음: 주인이 있으면 「주인」을 뺀다", () => {
    expect(stepsFor(true)).toEqual(["owner", "me", "brain", "google", "speech", "relay"]);
    expect(stepsFor(false)[0]).toBe("me");
  });
  it("기다릴 시간 글", () => {
    expect(waitWord(30_000)).toBe("30초");
    expect(waitWord(125_000)).toBe("3분");
  });
});

describe("API 오류 글", () => {
  it("401 의 글·429 의 기다릴 시간을 그대로 돌려준다(던지지 않음)", async () => {
    const fake = vi.fn(async (_u: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { password?: string };
      if (body.password === "locked") return new Response(JSON.stringify({ error: "too_many_attempts", message: "너무 많이 틀렸어요.", retryAfterMs: 30_000 }), { status: 429 });
      return new Response(JSON.stringify({ error: "wrong_password", message: "비밀번호가 맞지 않아요" }), { status: 401 });
    });
    vi.stubGlobal("fetch", fake);
    expect(await setupApi.login("nope")).toMatchObject({ ok: false, status: 401, message: "비밀번호가 맞지 않아요" });
    expect(await setupApi.login("locked")).toMatchObject({ ok: false, status: 429, retryAfterMs: 30_000 });
    expect(fake.mock.calls[0]![1]).toMatchObject({ method: "POST", credentials: "same-origin" });
  });
});

describe("화면(서버 렌더)", () => {
  it("로그인: 비밀번호 칸·들어가기·잊음 안내, 패스키 낱말은 쓸 수 있을 때만", () => {
    const html = renderToStaticMarkup(<LoginScreen state={{ ...base, loggedIn: false, passkeyReady: false }} onIn={() => {}} />);
    expect(html).toContain('type="password"');
    expect(html).toContain("들어가기");
    expect(html).toContain("pnpm otto:reset-password");
    expect(html).not.toContain("패스키로");
  });
  it("마법사 첫 걸음(주인 없음): 이름·비밀번호 두 칸·만들기, 바깥 주소면 설정 코드 칸", () => {
    const html = renderToStaticMarkup(<SetupWizard state={{ ...base, owner: false, loggedIn: false, setupCodeNeeded: true }} onDone={() => {}} />);
    expect(html).toContain("이 OTTO 의 주인을 만들어요.");
    expect(html).toContain("설정 코드");
    expect((html.match(/type="password"/g) ?? []).length).toBe(2);
    expect(html).toContain("1 / 6");
    expect(html).not.toContain("닫기"); // 첫 설정은 닫을 수 없다
  });
  it("마법사(설정에서 다시): 「주인」 걸음 없이 다섯, 닫기 있음", () => {
    const html = renderToStaticMarkup(<SetupWizard state={base} onDone={() => {}} onClose={() => {}} />);
    expect(html).toContain("1 / 5");
    expect(html).toContain("닫기");
    expect(html).toContain("어떻게 부르고, 어느 시간에 맞출까요?");
  });
  it("나·처음 설정 줄: 이름·시간대 값, 다시 켜기 알림, 로그인 고치기 — 열쇠 값 자리는 없다", () => {
    expect(setupRowValue(STATUS)).toBe("가짜민준 · Asia/Seoul");
    const html = renderToStaticMarkup(<SetupRowPanel status={STATUS} reload={() => {}} />);
    expect(html).toContain("OTTO 로그인(비밀번호·패스키)");
    expect(html).toContain("다시 켜기");
    expect(html).toContain("#/setup");
    expect(html).toContain("모든 기기에서 로그아웃");
    const access = renderToStaticMarkup(<SetupRowPanel status={{ ...STATUS, auth: { mode: "access" }, restartNeeded: false }} reload={() => {}} />);
    expect(access).toContain("Cloudflare Access");
    expect(access).not.toContain("로그아웃");
  });
});
