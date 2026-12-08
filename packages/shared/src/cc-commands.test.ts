// 슬래시 명령 목록(2차 B)의 순수 규칙: 내장 7개(이름·순서), frontmatter 읽기(원문 4.3절), 이름 규칙(4.2절), 글 다듬기, 합치기·상한, 프로토콜.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_COMMANDS,
  cleanText,
  commandMeta,
  commandName,
  MAX_CMD_ITEMS,
  mergeCommands,
  parseFrontmatter,
  utf8CutEnd,
} from "./cc-commands.ts";
import type { CmdItem } from "./cc-commands.ts";
import { CAP_COMMANDS, CmdItemSchema, CoreToRelay, RELAY_CAPS, RelayToCore } from "./relay.ts";

describe("내장 명령(원문 4.1 표)", () => {
  it("7개, 이 이름·이 순서 — 선택 창이 열리는 명령은 없다", () => {
    expect(BUILTIN_COMMANDS.map((c) => c.name)).toEqual(["/compact", "/clear", "/init", "/context", "/model", "/effort", "/security-review"]);
    for (const no of ["/config", "/login", "/agents", "/permissions", "/resume", "/usage", "/review"]) expect(BUILTIN_COMMANDS.some((c) => c.name === no)).toBe(false);
    expect(BUILTIN_COMMANDS.every((c) => c.source === "builtin" && c.kind === "command" && CmdItemSchema.safeParse(c).success)).toBe(true);
    expect(Object.fromEntries(BUILTIN_COMMANDS.filter((c) => c.argumentHint).map((c) => [c.name, c.argumentHint]))).toEqual({
      "/compact": "[요약할 때 지킬 지시]",
      "/model": "<모델 이름>",
      "/effort": "<수준>",
    });
  });

  it("mergeCommands: 내장이 앞, 겹치면 앞의 것, 모양이 틀린 줄은 버림, 전체 300개까지", () => {
    const dev: CmdItem[] = [
      { name: "/clear", description: "가짜", argumentHint: null, source: "user", kind: "command" },
      { name: "/a", description: null, argumentHint: null, source: "user", kind: "skill" },
      { name: "/a", description: "두 번째", argumentHint: null, source: "project", kind: "skill" },
      { name: "/b c", description: null, argumentHint: null, source: "user", kind: "command" } as CmdItem,
    ];
    const out = mergeCommands(dev);
    expect(out.map((c) => c.name)).toEqual([...BUILTIN_COMMANDS.map((c) => c.name), "/a"]);
    expect(out.find((c) => c.name === "/clear")!.source).toBe("builtin");
    expect(out.find((c) => c.name === "/a")!.description).toBeNull();
    const many = Array.from({ length: 400 }, (_, i): CmdItem => ({ name: `/x${i}`, description: null, argumentHint: null, source: "project", kind: "command" }));
    expect(mergeCommands(many)).toHaveLength(MAX_CMD_ITEMS);
  });
});

describe("web 번들", () => {
  it("cc-commands.ts 는 zod 를 쓰지 않는다(web 이 내장 목록을 가져가도 zod 의 eval 시험이 CSP 위반을 남기지 않게)", () => {
    expect(readFileSync(new URL("./cc-commands.ts", import.meta.url), "utf8")).not.toMatch(/from "zod"|require\("zod"\)/);
  });
});

describe("이름 규칙(원문 4.2절)", () => {
  it("조각마다 [글자 숫자 _ . -] 1~64자, `:` 로 잇는다", () => {
    expect(commandName(["a", "b", "c"])).toBe("/a:b:c");
    expect(commandName(["skill-creator"])).toBe("/skill-creator");
    expect(commandName(["한글_명령.v2"])).toBe("/한글_명령.v2");
    expect(commandName(["a".repeat(64)])).toBe(`/${"a".repeat(64)}`);
    expect(commandName(["a".repeat(65)])).toBeNull();
    expect(commandName(["빈 칸"])).toBeNull();
    expect(commandName(["a", ""])).toBeNull();
    expect(commandName(["a:b"])).toBeNull();
    expect(commandName(["a/b"])).toBeNull();
    expect(commandName([])).toBeNull();
  });
});

describe("frontmatter(원문 4.3절)", () => {
  it("맨 앞 --- 와 다음 --- 사이 최상위 키: 값만", () => {
    expect(parseFrontmatter("---\nname: build\ndescription: Set up a workspace\ndisable-model-invocation: true\n---\n본문 description: 아님\n")).toEqual({
      name: "build",
      description: "Set up a workspace",
      "disable-model-invocation": "true",
    });
  });

  it("닫는 --- 가 없으면 frontmatter 가 없다, 맨 앞이 --- 가 아니어도 없다", () => {
    expect(parseFrontmatter("---\nname: a\ndescription: b\n")).toEqual({});
    expect(parseFrontmatter("\n---\nname: a\n---\n")).toEqual({});
    expect(parseFrontmatter("# 제목\nname: a\n")).toEqual({});
  });

  it("따옴표 글(큰·작은), 여러 줄 | 와 >, 들여 쓴 이어지는 줄, CRLF·BOM", () => {
    const fm = parseFrontmatter(
      [
        "﻿---",
        'a: "큰 \\"따옴표\\" 글: 콜론도"',
        "b: '작은 ''따옴표'' # 주석 아님'",
        "c: |",
        "  첫 줄",
        "  둘째 줄",
        "d: >-",
        "  접는",
        "  글",
        "e: 이어지는",
        "  다음 줄 # 주석",
        "f: 값 # 꼬리 주석",
        '"g": 따옴표 키는 안 읽음',
        "---",
      ].join("\r\n"),
    );
    expect(fm).toEqual({ a: '큰 "따옴표" 글: 콜론도', b: "작은 '따옴표' # 주석 아님", c: "첫 줄\n둘째 줄", d: "접는 글", e: "이어지는 다음 줄", f: "값" });
  });

  it("목록·객체 값은 버린다(들여 쓴 키는 최상위가 아니다)", () => {
    const fm = parseFrontmatter(["---", "tools:", "  - Read", "  - Bash", "meta:", "  name: 안쪽", "flow: [a, b]", "one: [글]", "obj: {name: x}", "two: [a] [b]", "description: 남음", "---"].join("\n"));
    expect(fm).toEqual({ description: "남음", two: "[a] [b]" });
  });

  it("commandMeta: 셋만 쓰고 user-invocable: false 면 부를 수 없음, 설명 300자·인자 안내 100자", () => {
    const m = commandMeta(`---\nname: x\ndescription: ${"가".repeat(400)}\nargument-hint: ${"<a> ".repeat(60)}\nuser-invocable: false\nallowed-tools: Bash\n---\n`);
    expect(m.name).toBe("x");
    expect([...m.description!].length).toBe(300);
    expect(m.argumentHint!.length).toBeLessThanOrEqual(100);
    expect(m.invocable).toBe(false);
    expect(commandMeta("---\nuser-invocable: False\n---\n").invocable).toBe(false);
    expect(commandMeta("---\nuser-invocable: true\n---\n").invocable).toBe(true);
    expect(commandMeta("본문만").invocable).toBe(true);
    expect(commandMeta("본문만")).toEqual({ name: null, description: null, argumentHint: null, invocable: true });
  });

  it("cleanText: 제어 문자·글 방향 글자를 빼고 공백을 하나로, 비면 null", () => {
    expect(cleanText("a\u0000b\u0007c ‮evil‬ ⁦x⁩\t\n  끝", 300)).toBe("abc evil x 끝");
    expect(cleanText("‏  \u0001 ", 300)).toBeNull();
    expect(cleanText(undefined, 300)).toBeNull();
    expect(cleanText("가나다라", 2)).toBe("가나");
  });

  it("utf8CutEnd: 잘린 끝의 갈린 글자를 뺀다", () => {
    const b = Buffer.from("가나", "utf8"); // 6바이트
    expect(utf8CutEnd(b, 6)).toBe(6);
    expect(utf8CutEnd(b, 5)).toBe(3);
    expect(utf8CutEnd(b, 4)).toBe(3);
    expect(utf8CutEnd(b, 3)).toBe(3);
    expect(utf8CutEnd(Buffer.from("ab"), 2)).toBe(2);
  });
});

describe("프로토콜(caps cc.commands)", () => {
  it("relay hello caps 에 cc.commands, commands·commands.result 모양", () => {
    expect(CAP_COMMANDS).toBe("cc.commands");
    expect(RELAY_CAPS).toContain("cc.commands");
    expect(CoreToRelay.safeParse({ t: "commands", cmdId: "c1", cwd: "/p/momo" }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "commands", cmdId: "c1", cwd: "상대/경로" }).success).toBe(false);
    const ok = { t: "commands.result", cmdId: "c1", ok: true, items: [{ name: "/a:b", description: null, argumentHint: "<x>", source: "project", kind: "command" }] };
    expect(RelayToCore.safeParse(ok).success).toBe(true);
    expect(RelayToCore.safeParse({ t: "commands.result", cmdId: "c1", ok: false, error: "x" }).success).toBe(true);
    // 큰 설명(본문 같은 것)·빈칸 이름·모르는 출처는 받지 않는다
    for (const bad of [{ description: "x".repeat(301) }, { name: "/a b" }, { name: "a" }, { source: "plugin" }, { argumentHint: "x".repeat(101) }]) {
      expect(RelayToCore.safeParse({ ...ok, items: [{ ...ok.items[0], ...bad }] }).success).toBe(false);
    }
    expect(RelayToCore.safeParse({ ...ok, items: Array.from({ length: MAX_CMD_ITEMS + 1 }, (_, i) => ({ ...ok.items[0], name: `/c${i}` })) }).success).toBe(false);
  });
});
