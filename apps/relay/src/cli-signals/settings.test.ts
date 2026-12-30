import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { parse as toml } from "smol-toml";
import { parse as jsonc } from "jsonc-parser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installSignals, planSignals, removeSignals, SIGNAL_ADAPTERS, signalStatus, SignalSettingsError, type SettingsEnv } from "./index.ts";

let root: string;
let e: SettingsEnv;
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "otto-signals-"));
  mkdirSync(path.join(root, "home"));
  e = { home: path.join(root, "home"), env: {}, port: 18801, stateDir: path.join(root, "state"), now: () => new Date("2026-12-30T00:00:00Z") };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const A = SIGNAL_ADAPTERS;
const at = (rel: string) => path.join(e.home, rel);
const put = (rel: string, text: string) => {
  mkdirSync(path.dirname(at(rel)), { recursive: true });
  writeFileSync(at(rel), text);
};
const get = (rel: string) => readFileSync(at(rel), "utf8");
const tree = (dir: string): string[] => (existsSync(dir) ? (readdirSync(dir, { recursive: true }) as string[]).sort() : []);
/** 넣은 기록을 잃은 것처럼 — 우리 것만 골라 빼는 길을 시험한다 */
const lose = () => rmSync(e.stateDir, { recursive: true, force: true });
const code = (f: () => unknown) => {
  try {
    f();
  } catch (err) {
    if (err instanceof SignalSettingsError) return err.code;
    throw err;
  }
  return null;
};

const SHARED = [
  { cli: "gemini", file: ".gemini/settings.json" },
  { cli: "cursor", file: ".cursor/hooks.json" },
  { cli: "agy", file: ".gemini/config/hooks.json" },
  { cli: "codex", file: ".codex/hooks.json" },
] as const;

describe("없던 파일", () => {
  for (const [cli, a] of Object.entries(A)) {
    it(`${cli}: 만들고, 두 번 넣어도 그대로, 빼면 만든 파일과 폴더가 없어진다`, () => {
      expect(signalStatus(a, e).state).toBe("off");
      expect(planSignals(a, e, true)).toHaveLength(1);
      expect(tree(e.home)).toEqual([]);
      const [c] = installSignals(a, e);
      expect(c!.before).toBeNull();
      expect(signalStatus(a, e)).toEqual({ state: "on", files: [c!.file] });
      expect(statSync(c!.file).mode & 0o777).toBe(0o600);
      expect(installSignals(a, e)).toEqual([]);
      expect(readFileSync(c!.file, "utf8")).toBe(c!.after);
      removeSignals(a, e);
      expect(tree(e.home)).toEqual([]);
      expect(signalStatus(a, e).state).toBe("off");
      expect(removeSignals(a, e)).toEqual([]);
    });
  }
});

describe("사용자의 JSON", () => {
  const samples: Record<string, string> = {
    "빈 파일": "",
    "빈 객체": "{}",
    "빈칸만 있는 객체": "{ }\n",
    "한 줄": '{"theme":"dark","n":1}',
    "탭과 CRLF": '{\r\n\t"theme": "dark"\r\n}\r\n',
    "빈 hooks": '{\n  "hooks": {}\n}\n',
  };
  for (const { cli, file } of SHARED) {
    for (const [name, text] of Object.entries(samples)) {
      it(`${cli} ${name}: 넣었다 빼면 바이트가 같다`, () => {
        put(file, text);
        installSignals(A[cli], e);
        expect(signalStatus(A[cli], e).state).toBe("on");
        expect(jsonc(get(file))).toMatchObject(text.trim() ? (jsonc(text) as object) : {});
        removeSignals(A[cli], e);
        expect(get(file)).toBe(text);
      });
    }
  }

  const commented = `// 내 설정
{
  "theme": "dark", // 어두운 것
  /* 도구 */
  "hooks": {
    // 직접 만든 것
    "AfterTool": [
      { "matcher": "write_.*", "hooks": [{ "type": "command", "command": "mine.sh" }] }, // 끝 쉼표
    ],
  },
}
`;
  it("gemini 주석과 끝 쉼표, 사용자 hook: 나란히 넣고 기록이 없어도 바이트가 같게 뺀다", () => {
    put(".gemini/settings.json", commented);
    installSignals(A.gemini, e);
    const mid = get(".gemini/settings.json");
    for (const c of ["// 내 설정", "// 어두운 것", "/* 도구 */", "// 직접 만든 것", "// 끝 쉼표"]) expect(mid).toContain(c);
    const v = jsonc(mid) as { hooks: Record<string, { hooks: { command: string }[] }[]> };
    expect(v.hooks.AfterTool!.map((g) => g.hooks[0]!.command.slice(0, 7))).toEqual(["mine.sh", "if [ -n"]);
    lose();
    removeSignals(A.gemini, e);
    expect(get(".gemini/settings.json")).toBe(commented);
  });

  it("넣은 뒤 사용자가 고친 파일: 우리 것만 빼고 고친 것은 남는다", () => {
    put(".gemini/settings.json", commented);
    installSignals(A.gemini, e);
    writeFileSync(at(".gemini/settings.json"), get(".gemini/settings.json").replace('"dark"', '"light"'));
    removeSignals(A.gemini, e);
    expect(get(".gemini/settings.json")).toBe(commented.replace('"dark"', '"light"'));
  });

  it("원래 있던 빈 칸은 그사이 고쳐졌어도 남긴다", () => {
    put(".cursor/hooks.json", '{"version":1,"hooks":{"stop":[]}}');
    installSignals(A.cursor, e);
    writeFileSync(at(".cursor/hooks.json"), get(".cursor/hooks.json").replace('"version":1', '"version":1,"x":2'));
    removeSignals(A.cursor, e);
    expect(get(".cursor/hooks.json")).toBe('{"version":1,"x":2,"hooks":{"stop":[]}}');
  });

  it("우리 것 뒤에 사용자가 더한 hook 은 그대로 남는다", () => {
    installSignals(A.cursor, e);
    const v = JSON.parse(get(".cursor/hooks.json")) as { hooks: Record<string, unknown[]> };
    v.hooks.stop!.push({ command: "mine" });
    put(".cursor/hooks.json", JSON.stringify(v, null, 2));
    removeSignals(A.cursor, e);
    expect(JSON.parse(get(".cursor/hooks.json"))).toEqual({ version: 1, hooks: { stop: [{ command: "mine" }] } });
  });

  it("agy: 다른 이름의 묶음을 지킨다", () => {
    const user = '{\n "mine": {\n  "Stop": [\n   {\n    "type": "command",\n    "command": "x"\n   }\n  ]\n }\n}';
    put(".gemini/config/hooks.json", user);
    installSignals(A.agy, e);
    expect(Object.keys(JSON.parse(get(".gemini/config/hooks.json")) as object)).toEqual(["mine", "otto-signals"]);
    lose();
    removeSignals(A.agy, e);
    expect(get(".gemini/config/hooks.json")).toBe(user);
  });

  it("agy: 사용자가 고친 우리 묶음은 지우지도 덮지도 않는다", () => {
    put(".gemini/config/hooks.json", '{"otto-signals":{"enabled":false}}');
    expect(code(() => installSignals(A.agy, e))).toBe("conflict");
    expect(removeSignals(A.agy, e)).toEqual([]);
    expect(get(".gemini/config/hooks.json")).toBe('{"otto-signals":{"enabled":false}}');
  });

  it("깨진 파일·다른 모양은 거절하고 아무것도 쓰지 않는다", () => {
    const bad: [string, string][] = [
      ['{"hooks": {', "broken"],
      ["[]", "broken"],
      ['{"a":1,"a":2}', "conflict"],
      ['{"hooks":[]}', "conflict"],
      ['{"hooks":{"stop":{}}}', "conflict"],
    ];
    for (const [text, want] of bad) {
      put(".cursor/hooks.json", text);
      expect(code(() => planSignals(A.cursor, e, true)), text).toBe(want);
      expect(code(() => installSignals(A.cursor, e)), text).toBe(want);
      expect(get(".cursor/hooks.json")).toBe(text);
    }
    expect(existsSync(e.stateDir)).toBe(false);
    put(".cursor/hooks.json", "{");
    expect(signalStatus(A.cursor, e).state).toBe("broken");
    // codex 의 hooks.json 은 주석을 못 읽는다
    put(".codex/hooks.json", "{} // x");
    expect(code(() => installSignals(A.codex, e))).toBe("broken");
  });
});

describe("codex config.toml", () => {
  const user = `# 내 설정
model = "gpt-5" # 모델
since = 2026-01-02T03:04:05Z

[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = 'mine "x"' # 알림
`;
  it("[hooks] 를 쓰는 사람에게는 config.toml 에 넣고 hooks.json 을 만들지 않는다. 빼면 바이트가 같다", () => {
    for (const text of [user, user.trimEnd(), user.replaceAll("\n", "\r\n")]) {
      put(".codex/config.toml", text);
      installSignals(A.codex, e);
      expect(existsSync(at(".codex/hooks.json"))).toBe(false);
      expect(get(".codex/config.toml").startsWith(text)).toBe(true);
      const v = toml(get(".codex/config.toml")) as { hooks: { Stop: { hooks: { command: string }[] }[] } };
      expect(v.hooks.Stop.map((g) => g.hooks[0]!.command.slice(0, 4))).toEqual(["mine", "if ["]);
      expect(signalStatus(A.codex, e).state).toBe("on");
      expect(installSignals(A.codex, e)).toEqual([]);
      lose();
      removeSignals(A.codex, e);
      expect(get(".codex/config.toml")).toBe(text);
    }
  });

  it("Codex 가 허락 기록을 우리 표시 줄 사이에 끼워 넣어도 그것은 남긴다", () => {
    put(".codex/config.toml", user);
    installSignals(A.codex, e);
    const state = '[hooks.state."/x/config.toml:stop:0:0"]\ntrusted_hash = "sha256:abc"\n';
    writeFileSync(at(".codex/config.toml"), get(".codex/config.toml").replace("# <<< otto-signals\n", `\n${state}# <<< otto-signals\n`));
    removeSignals(A.codex, e);
    expect(get(".codex/config.toml")).toBe(`${user}\n${state}`);
  });

  it("[hooks.state] 만 있으면 hook 정의가 아니다 → hooks.json", () => {
    put(".codex/config.toml", '[hooks.state."a"]\nenabled = false\n');
    expect(installSignals(A.codex, e).map((c) => path.basename(c.file))).toEqual(["hooks.json"]);
  });

  it("hooks.json 에 넣은 뒤 사용자가 config.toml 에 hook 을 적어도 자리를 옮기지 않고, 뺄 때 찾아낸다", () => {
    installSignals(A.codex, e);
    put(".codex/config.toml", user);
    expect(installSignals(A.codex, e)).toEqual([]);
    removeSignals(A.codex, e);
    expect(tree(e.home)).toEqual([".codex", ".codex/config.toml"]);
    expect(get(".codex/config.toml")).toBe(user);
  });

  it("표를 더할 수 없는 모양은 거절, 깨진 TOML 은 건드리지 않는다", () => {
    put(".codex/config.toml", "hooks = { Stop = [] }\n");
    expect(code(() => installSignals(A.codex, e))).toBe("conflict");
    expect(get(".codex/config.toml")).toBe("hooks = { Stop = [] }\n");
    put(".codex/config.toml", "a = = 1\n");
    installSignals(A.codex, e);
    expect(get(".codex/config.toml")).toBe("a = = 1\n");
  });

  it("CODEX_HOME 을 따른다", () => {
    e = { ...e, env: { CODEX_HOME: path.join(root, "cx") } };
    expect(installSignals(A.codex, e)[0]!.file).toBe(path.join(root, "cx/hooks.json"));
  });
});

describe("통째로 우리 것인 파일", () => {
  it("사용자가 고쳤으면 덮지도 지우지도 않는다", () => {
    const f = ".grok/hooks/otto-signals.json";
    put(f, '{"hooks":{}}');
    expect(code(() => installSignals(A.grok, e))).toBe("changed");
    expect(code(() => removeSignals(A.grok, e))).toBe("changed");
    expect(get(f)).toBe('{"hooks":{}}');
    expect(signalStatus(A.grok, e).state).toBe("off");
  });

  it("옆의 사용자 파일과 폴더는 남긴다", () => {
    put(".copilot/hooks/mine.json", "{}");
    installSignals(A.copilot, e);
    removeSignals(A.copilot, e);
    expect(tree(e.home)).toEqual([".copilot", ".copilot/hooks", ".copilot/hooks/mine.json"]);
  });
});

describe("포트가 바뀜", () => {
  for (const [cli, a] of Object.entries(A)) {
    it(`${cli}: partial 로 보이고, 다시 넣으면 바뀌고, 겹치지 않고, 빼면 원래대로`, () => {
      const shared = SHARED.find((s) => s.cli === cli);
      const text = '{\n  "z": {"Stop": []}\n}\n';
      if (shared && cli !== "agy") put(shared.file, text);
      installSignals(a, e);
      const moved = { ...e, port: 18802 };
      expect(signalStatus(a, moved).state).toBe("partial");
      const [c] = installSignals(a, moved);
      expect(c!.after).not.toContain(":18801/");
      expect(c!.after).toContain(":18802/");
      expect(signalStatus(a, moved).state).toBe("on");
      removeSignals(a, moved);
      if (shared && cli !== "agy") expect(get(shared.file)).toBe(text);
      else expect(tree(e.home)).toEqual([]);
    });
  }
});

describe("쓰기", () => {
  it("심볼릭 링크를 두고 가리키는 파일을 고친다. 권한을 지키고 백업은 0600", () => {
    const real = path.join(root, "dot.json");
    writeFileSync(real, '{"a":1}', { mode: 0o640 });
    mkdirSync(at(".cursor"));
    symlinkSync(real, at(".cursor/hooks.json"));
    installSignals(A.cursor, e);
    expect(lstatSync(at(".cursor/hooks.json")).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf8")).toContain("/cli-hooks/cursor");
    expect(statSync(real).mode & 0o777).toBe(0o640);
    const dir = path.join(e.stateDir, "cli-signals/backup");
    const saved = readdirSync(dir);
    expect(saved.some((f) => f.includes("before"))).toBe(true);
    for (const f of saved) {
      expect(readFileSync(path.join(dir, f), "utf8")).toBe('{"a":1}');
      expect(statSync(path.join(dir, f)).mode & 0o777).toBe(0o600);
    }
    expect(readdirSync(root).filter((f) => f.includes(".otto-"))).toEqual([]);
  });
});
