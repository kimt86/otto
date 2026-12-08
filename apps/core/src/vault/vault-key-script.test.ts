// scripts/vault-key.mjs 시험(U24): 가짜 security 실행기로만 돈다(호출을 기록하는 메모리 키체인).
// node:child_process 를 가짜로 바꿔 두고 spawn·execFile 이 한 번도 불리지 않는 것을 확인한다 — 실제 Keychain 은 건드리지 않는다.
import { beforeEach, describe, expect, it, vi } from "vitest";

const cp = vi.hoisted(() => ({
  spawn: vi.fn(() => {
    throw new Error("시험에서 실제 security 를 부르면 안 됨");
  }),
  execFile: vi.fn(() => {
    throw new Error("시험에서 실제 security 를 부르면 안 됨");
  }),
  execFileSync: vi.fn(() => {
    throw new Error("시험에서 실제 security 를 부르면 안 됨");
  }),
}));
vi.mock("node:child_process", () => cp);

// @ts-expect-error — .mjs 스크립트(타입 없음)
import { ACCOUNT, EXPORT_MARK, runVaultKey } from "../../../../scripts/vault-key.mjs";
import { formatKey, fromRecoveryPhrase, generateKey, VAULT_KEY_NAME } from "./crypto.ts";

interface Call {
  args: string[];
  stdin: string | undefined;
}

/** 가짜 security: find-generic-password(-w)·`-i` 표준입력의 add-generic-password 만 흉내. 값은 keychain.ts 처럼 base64 */
function fakeSecurity(o: { failAdd?: boolean } = {}) {
  const store = new Map<string, string>(); // 서비스 이름 → base64 값
  const calls: Call[] = [];
  const runner = async (args: string[], stdin?: string) => {
    calls.push({ args: [...args], stdin });
    if (args[0] === "find-generic-password") {
      const name = args[args.indexOf("-s") + 1]!;
      expect(args[args.indexOf("-a") + 1]).toBe("otto");
      const v = store.get(name);
      if (v === undefined) return { code: 44, stdout: "", stderr: "The specified item could not be found in the keychain." };
      return { code: 0, stdout: args.includes("-w") ? `${v}\n` : `keychain: "login"\nattributes: svce="${name}"\n`, stderr: "" };
    }
    if (args[0] === "-i") {
      const m = /^add-generic-password -s (\S+) -a (\S+) -l (\S+) -w (\S+)\n$/.exec(stdin ?? "");
      if (!m || o.failAdd) return { code: 0, stdout: "", stderr: "" }; // security -i 는 실패해도 0
      if (!store.has(m[1]!)) store.set(m[1]!, m[4]!);
      return { code: 0, stdout: "", stderr: "" };
    }
    return { code: 1, stdout: "", stderr: "unknown" };
  };
  return { store, calls, runner };
}

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, deps: { out: (s: string) => out.push(s), err: (s: string) => err.push(s) } };
}

/** 열쇠 값이 어떤 꼴로도 들어 있지 않나 */
function leaks(text: string, keyValue: string): boolean {
  const raw = keyValue.slice(3); // base64 32바이트
  const bytes = Buffer.from(raw, "base64");
  const forms = [keyValue, raw, Buffer.from(keyValue).toString("base64"), bytes.toString("hex"), bytes.toString("base64url")];
  return forms.some((f) => text.includes(f));
}

beforeEach(() => {
  cp.spawn.mockClear();
  cp.execFile.mockClear();
  cp.execFileSync.mockClear();
});

describe("vault-key.mjs", () => {
  it("실행기 없이는 돌지 않는다(주입 필수)", async () => {
    await expect(runVaultKey([], {})).rejects.toThrow("실행기");
  });

  it("만들기: security 를 서비스 otto-vault-key·계정 otto 로 부르고, 출력·호출 인자에 열쇠 값이 없다", async () => {
    const sec = fakeSecurity();
    const o = io();
    expect(await runVaultKey([], { runner: sec.runner, ...o.deps })).toBe(0);
    const stored = Buffer.from(sec.store.get(VAULT_KEY_NAME)!, "base64").toString("utf8");
    expect(stored).toMatch(/^v1:[A-Za-z0-9+/]{43}=$/);
    // 호출 기록: 있나 보기 → 표준입력 쓰기 → 읽어 맞춰 보기
    expect(sec.calls.map((c) => c.args)).toEqual([
      ["find-generic-password", "-s", "otto-vault-key", "-a", ACCOUNT],
      ["-i"],
      ["find-generic-password", "-s", "otto-vault-key", "-a", ACCOUNT, "-w"],
    ]);
    // 값은 프로세스 인자가 아니라 표준입력으로만(덮어쓰기 -U 없음)
    expect(sec.calls[1]!.stdin).toMatch(/^add-generic-password -s otto-vault-key -a otto -l otto-vault-key -w \S+\n$/);
    expect(sec.calls[1]!.stdin).not.toContain(" -U");
    expect(leaks(JSON.stringify(sec.calls.map((c) => c.args)), stored)).toBe(false);
    expect(leaks([...o.out, ...o.err].join("\n"), stored)).toBe(false);
    expect(o.out.join("\n")).toContain("otto-vault-key");
    // 실제 security(child_process)는 한 번도 안 불림
    expect(cp.spawn).not.toHaveBeenCalled();
    expect(cp.execFile).not.toHaveBeenCalled();
    expect(cp.execFileSync).not.toHaveBeenCalled();
  });

  it("이미 있으면 그대로 둔다(덮어쓰지 않음)", async () => {
    const sec = fakeSecurity();
    sec.store.set(VAULT_KEY_NAME, Buffer.from(formatKey(generateKey())).toString("base64"));
    const before = sec.store.get(VAULT_KEY_NAME);
    expect(await runVaultKey(["--create"], { runner: sec.runner, ...io().deps })).toBe(0);
    expect(sec.store.get(VAULT_KEY_NAME)).toBe(before);
    expect(sec.calls.some((c) => c.args[0] === "-i")).toBe(false);
  });

  it("Keychain 쓰기가 조용히 실패하면(security -i 가 0 으로 끝나도) 실패로 알린다", async () => {
    const sec = fakeSecurity({ failAdd: true });
    const o = io();
    expect(await runVaultKey([], { runner: sec.runner, ...o.deps })).toBe(1);
    expect(o.err.join("")).toContain("넣지 못했어요");
  });

  it("--export-once: 복구 문구를 한 번만 보여 주고 표지를 남긴다, 두 번째는 거절 — 열쇠 값 자체는 출력에 없다", async () => {
    const sec = fakeSecurity();
    await runVaultKey([], { runner: sec.runner, ...io().deps });
    const stored = Buffer.from(sec.store.get(VAULT_KEY_NAME)!, "base64").toString("utf8");
    const first = io();
    expect(await runVaultKey(["--export-once"], { runner: sec.runner, ...first.deps, now: () => new Date("2026-12-08T00:00:00Z") })).toBe(0);
    const phraseLine = first.out.find((l) => /OTTO1-/.test(l))!.trim();
    expect(fromRecoveryPhrase(phraseLine).key.equals(Buffer.from(stored.slice(3), "base64"))).toBe(true);
    expect(leaks(first.out.join("\n"), stored)).toBe(false);
    expect(sec.store.has(EXPORT_MARK)).toBe(true);
    const second = io();
    expect(await runVaultKey(["--export-once"], { runner: sec.runner, ...second.deps })).toBe(1);
    expect(second.out.join("\n")).not.toMatch(/OTTO1-/);
    expect(second.err.join("\n")).toContain("이미 한 번");
    expect(leaks(JSON.stringify(sec.calls.map((c) => c.args)), stored)).toBe(false);
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("--import: 표준입력의 복구 문구로 되살린다, 열쇠가 있으면 거절, 틀린 문구는 거절", async () => {
    const k = generateKey();
    const { toRecoveryPhrase } = await import("./crypto.ts");
    const phrase = toRecoveryPhrase(k);
    const sec = fakeSecurity();
    const o = io();
    expect(await runVaultKey(["--import"], { runner: sec.runner, ...o.deps, readStdin: async () => `${phrase}\n` })).toBe(0);
    expect(Buffer.from(sec.store.get(VAULT_KEY_NAME)!, "base64").toString("utf8")).toBe(formatKey(k));
    expect(leaks([...o.out, ...o.err].join("\n"), formatKey(k))).toBe(false);
    // 문구는 인자로 넘기지 않는다
    expect(JSON.stringify(sec.calls.map((c) => c.args))).not.toContain(phrase);
    const again = io();
    expect(await runVaultKey(["--import"], { runner: sec.runner, ...again.deps, readStdin: async () => phrase })).toBe(1);
    const fresh = fakeSecurity();
    expect(await runVaultKey(["--import"], { runner: fresh.runner, ...io().deps, readStdin: async () => "OTTO1-AAAAA" })).toBe(1);
    expect(fresh.store.size).toBe(0);
  });

  it("--status 는 값을 읽지 않는다(-w 없음)", async () => {
    const sec = fakeSecurity();
    const o = io();
    expect(await runVaultKey(["--status"], { runner: sec.runner, ...o.deps })).toBe(1);
    expect(o.out.join("")).toContain("열쇠 없음");
    expect(sec.calls.every((c) => !c.args.includes("-w"))).toBe(true);
  });
});
