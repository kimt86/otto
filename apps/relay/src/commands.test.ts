// 장비 명령·스킬 훑기(2차 B, commands.ts): 이름 규칙(원문 4.2절)과 읽기 규칙의 거부 경로(4.3절)를 임시 폴더로 시험한다.
// 사용자의 실제 ~/.claude 는 쓰지 않는다(claudeDir 를 임시 폴더로).
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { BUILTIN_COMMANDS, MAX_CMD_DIR_ENTRIES, MAX_CMD_ITEMS, mergeCommands, RelayToCore, type CmdItem } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CoreLink } from "./core-link.ts";
import { EventBuffer } from "./buffer.ts";
import { listCommands } from "./commands.ts";

const SECRET = "본문-비밀-SECRET-7f3a";
let tmp: string;
let home: string;
let repo: string;

const put = (p: string, body: string | Buffer) => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
};
const fm = (o: Record<string, string>, body = `\n${SECRET}\n`) => `---\n${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${body}`;
const names = (xs: CmdItem[]) => xs.map((x) => x.name);
const run = async (cwd: string, limit?: number) => {
  const r = await listCommands(cwd, { claudeDir: home, ...(limit ? { limit } : {}) });
  if (!r.ok) throw new Error(r.error);
  return r.items;
};

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "otto-cmds-")));
  home = path.join(tmp, "home", ".claude");
  repo = path.join(tmp, "repo");
  mkdirSync(home, { recursive: true });
  mkdirSync(path.join(repo, ".git"), { recursive: true });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("읽는 곳·이름 규칙·순서(원문 4.2절)", () => {
  it("사용자 스킬 → 동기화 스킬 → 프로젝트 스킬 → 사용자 명령 → 프로젝트 명령, 겹치면 앞의 것", async () => {
    // 사용자 스킬
    put(path.join(home, "skills/build/SKILL.md"), fm({ name: "build", description: "Set up an isolated workspace", "disable-model-invocation": "true" }));
    put(path.join(home, "skills/renamed/SKILL.md"), fm({ name: "other-name", description: "frontmatter 이름" }));
    put(path.join(home, "skills/badfm/SKILL.md"), fm({ name: "has space", description: "부를 수 없는 name 이면 폴더 이름" }));
    put(path.join(home, "skills/bad name/SKILL.md"), fm({ description: "폴더 이름에 빈칸 — 뺀다" }));
    put(path.join(home, "skills/hidden/SKILL.md"), fm({ description: "숨김", "user-invocable": "false" }));
    put(path.join(home, "skills/nofile/README.md"), "SKILL.md 없음");
    // 동기화 스킬: manifest 의 skillId → name, 없으면 폴더 이름
    const b1 = path.join(home, "skills/synced/bundle-1");
    put(path.join(b1, "manifest.json"), JSON.stringify({ lastUpdated: "x", skills: [{ skillId: "docx", name: "docx" }, { skillId: "skill_01ABC", name: "exam-prep-book" }, { skillId: "badname", name: "빈 칸" }] }));
    put(path.join(b1, "docx/SKILL.md"), fm({ name: "무시됨", description: "Word 문서" }));
    put(path.join(b1, "skill_01ABC/SKILL.md"), fm({ description: "교재" }));
    put(path.join(b1, "nomanifest/SKILL.md"), fm({ description: "manifest 에 없음" }));
    put(path.join(b1, "badname/SKILL.md"), fm({ description: "manifest 이름이 틀리면 폴더 이름" }));
    put(path.join(b1, "off/SKILL.md"), fm({ "user-invocable": "false" }));
    // 깨진 manifest · 256KB 넘는 manifest → 폴더 이름
    put(path.join(home, "skills/synced/bundle-2/manifest.json"), "{ 깨짐");
    put(path.join(home, "skills/synced/bundle-2/skill_02/SKILL.md"), fm({ description: "깨진 manifest" }));
    put(path.join(home, "skills/synced/bundle-3/manifest.json"), JSON.stringify({ skills: [{ skillId: "skill_03", name: "big-name" }], pad: "x".repeat(300 * 1024) }));
    put(path.join(home, "skills/synced/bundle-3/skill_03/SKILL.md"), fm({ description: "큰 manifest" }));
    // 프로젝트 스킬: 가까운 폴더부터, 레포 뿌리까지
    const cwd = path.join(repo, "sub/deep");
    put(path.join(cwd, ".claude/skills/near/SKILL.md"), fm({ description: "가까운 것" }));
    put(path.join(repo, ".claude/skills/near/SKILL.md"), fm({ description: "먼 것(겹쳐서 빠짐)" }));
    put(path.join(repo, ".claude/skills/far/SKILL.md"), fm({ description: "레포 뿌리", "argument-hint": "<대상>" }));
    put(path.join(repo, ".claude/skills/build/SKILL.md"), fm({ description: "사용자 스킬과 겹침" }));
    put(path.join(tmp, ".claude/skills/above/SKILL.md"), fm({ description: "레포 밖(위)" }));
    // 사용자 명령
    put(path.join(home, "commands/top.md"), fm({ description: "맨 위 명령", "argument-hint": '"[글]"', name: "쓰지 않음" }));
    put(path.join(home, "commands/a/b/c.md"), fm({ description: "하위 폴더" }));
    put(path.join(home, "commands/sk/SKILL.md"), fm({ description: "SKILL.md 폴더" }));
    put(path.join(home, "commands/sk/other.md"), fm({ description: "SKILL.md 옆 — 빠짐" }));
    put(path.join(home, "commands/sk/inner/x.md"), fm({ description: "SKILL.md 아래 — 빠짐" }));
    put(path.join(home, "commands/compact.md"), fm({ description: "내장과 겹침" }));
    put(path.join(home, "commands/nofm.md"), "frontmatter 없는 명령\n");
    put(path.join(home, "commands/off.md"), fm({ "user-invocable": "false" }));
    put(path.join(home, "commands/space name.md"), fm({ description: "빈칸" }));
    put(path.join(home, "commands/.hidden.md"), fm({ description: "점 이름" }));
    put(path.join(home, "commands/node_modules/pkg.md"), fm({ description: "node_modules" }));
    put(path.join(home, "commands/notes.txt"), "md 아님");
    // 프로젝트 명령
    put(path.join(repo, ".claude/commands/deploy.md"), fm({ description: "프로젝트 명령" }));
    put(path.join(repo, ".claude/commands/top.md"), fm({ description: "사용자 명령과 겹침" }));
    put(path.join(cwd, ".claude/commands/here.md"), fm({ description: "세션 폴더 명령" }));

    const items = await run(cwd);
    expect(names(items)).toEqual([
      "/badfm",
      "/build",
      "/other-name",
      "/anthropic-skills:badname",
      "/anthropic-skills:docx",
      "/anthropic-skills:nomanifest",
      "/anthropic-skills:exam-prep-book",
      "/anthropic-skills:skill_02",
      "/anthropic-skills:skill_03",
      "/near",
      "/far",
      "/nofm",
      "/top",
      "/a:b:c",
      "/sk",
      "/here",
      "/deploy",
    ]);
    const by = Object.fromEntries(items.map((x) => [x.name, x]));
    expect(by["/build"]).toEqual({ name: "/build", description: "Set up an isolated workspace", argumentHint: null, source: "user", kind: "skill" });
    expect(by["/anthropic-skills:docx"]).toMatchObject({ description: "Word 문서", source: "user", kind: "skill" });
    expect(by["/near"]).toMatchObject({ description: "가까운 것", source: "project", kind: "skill" });
    expect(by["/far"]).toMatchObject({ argumentHint: "<대상>", source: "project" });
    expect(by["/top"]).toEqual({ name: "/top", description: "맨 위 명령", argumentHint: "[글]", source: "user", kind: "command" });
    expect(by["/sk"]).toMatchObject({ description: "SKILL.md 폴더", kind: "skill", source: "user" });
    expect(by["/nofm"]).toMatchObject({ description: null, argumentHint: null });
    expect(by["/deploy"]).toMatchObject({ source: "project", kind: "command" });
    // 본문은 어디에도 없다
    expect(JSON.stringify(items)).not.toContain(SECRET);
    // core 가 내장 앞에 붙여도 겹침이 없다
    expect(names(mergeCommands(items)).slice(0, 7)).toEqual(names([...BUILTIN_COMMANDS]));
  });

  it("commands 하위 폴더는 5단계까지, 프로젝트는 세션 폴더에서 20단계까지만 올라간다", async () => {
    put(path.join(home, "commands/d1/d2/d3/d4/d5/ok.md"), fm({ description: "5단계" }));
    put(path.join(home, "commands/d1/d2/d3/d4/d5/d6/no.md"), fm({ description: "6단계" }));
    const parts = Array.from({ length: 25 }, (_, i) => `l${i + 1}`);
    const cwd = path.join(repo, ...parts);
    for (let i = 0; i <= parts.length; i++) put(path.join(repo, ...parts.slice(0, i), ".claude/commands", `lv${i}.md`), fm({ description: `${i}단계` }));
    const items = await run(cwd);
    expect(names(items)).toContain("/d1:d2:d3:d4:d5:ok");
    expect(names(items)).not.toContain("/d1:d2:d3:d4:d5:d6:no");
    const lv = names(items).filter((n) => n.startsWith("/lv"));
    // 가까운 폴더(l25 = lv25)부터 20개 — 레포 뿌리(lv0)까지는 못 간다
    expect(lv).toEqual(Array.from({ length: 20 }, (_, i) => `/lv${25 - i}`));
  });

  it("git 레포가 아니면 세션 폴더만 본다(위 폴더의 .claude 는 안 봄)", async () => {
    const plain = path.join(tmp, "plain/work");
    put(path.join(plain, ".claude/commands/mine.md"), fm({ description: "여기" }));
    put(path.join(tmp, "plain/.claude/commands/up.md"), fm({ description: "위" }));
    expect(names(await run(plain))).toEqual(["/mine"]);
  });

  it("세션 폴더가 절대 경로가 아니거나 없으면 실패, ~/.claude 가 없으면 프로젝트 것만", async () => {
    expect(await listCommands("상대/경로", { claudeDir: home })).toEqual({ ok: false, error: "세션 폴더가 절대 경로가 아닙니다" });
    expect(await listCommands(path.join(tmp, "없음"), { claudeDir: home })).toEqual({ ok: false, error: "세션 폴더를 찾지 못했습니다" });
    put(path.join(repo, ".claude/commands/p.md"), fm({}));
    expect(await listCommands(repo, { claudeDir: path.join(tmp, "없는-claude") })).toMatchObject({ ok: true, items: [{ name: "/p" }] });
  });
});

describe("읽기 규칙의 거부 경로(원문 4.3절)", () => {
  it("링크를 따라간 실제 경로가 뿌리 밖·commands 폴더 밖이면 뺀다, 안이면 쓴다, 폴더 링크는 따라가지 않는다", async () => {
    put(path.join(home, "commands/real.md"), fm({ description: "진짜" }));
    put(path.join(home, "commands/a/b.md"), fm({ description: "하위" }));
    put(path.join(tmp, "secret.md"), fm({ description: "뿌리 밖" }));
    put(path.join(home, "settings-like.md"), fm({ description: "뿌리 안·commands 밖" }));
    symlinkSync(path.join(tmp, "secret.md"), path.join(home, "commands/evil.md"));
    symlinkSync(path.join(home, "settings-like.md"), path.join(home, "commands/inroot.md"));
    symlinkSync(path.join(home, "commands/real.md"), path.join(home, "commands/alias.md"));
    symlinkSync(path.join(home, "commands/a"), path.join(home, "commands/linkdir"));
    symlinkSync(path.join(tmp), path.join(home, "commands/up"));
    // 스킬 폴더 링크·SKILL.md 가 밖을 가리킴
    put(path.join(tmp, "outside-skill/SKILL.md"), fm({ description: "밖 스킬" }));
    mkdirSync(path.join(home, "skills"), { recursive: true });
    symlinkSync(path.join(tmp, "outside-skill"), path.join(home, "skills/linked"));
    put(path.join(home, "skills/out-file/x"), "");
    symlinkSync(path.join(tmp, "outside-skill/SKILL.md"), path.join(home, "skills/out-file/SKILL.md"));
    // 프로젝트 skills 폴더 자체가 레포 밖을 가리킴
    put(path.join(tmp, "outside-skills/far/SKILL.md"), fm({ description: "레포 밖 skills 폴더" }));
    mkdirSync(path.join(repo, ".claude"), { recursive: true });
    symlinkSync(path.join(tmp, "outside-skills"), path.join(repo, ".claude/skills"));
    // 프로젝트 commands 폴더가 레포 안의 다른 곳을 가리키면 그 안이므로 쓴다
    put(path.join(repo, "docs/cmds/inrepo.md"), fm({ description: "레포 안 링크 폴더" }));
    symlinkSync(path.join(repo, "docs/cmds"), path.join(repo, ".claude/commands"));

    const items = await run(repo);
    expect(names(items)).toEqual(["/alias", "/real", "/a:b", "/inrepo"]);
    expect(items.find((x) => x.name === "/alias")!.description).toBe("진짜");
  });

  it("FIFO 에서 멈추지 않고(직접·링크·SKILL.md), 비UTF-8·NUL 파일은 건너뛴다", async () => {
    mkdirSync(path.join(home, "commands"), { recursive: true });
    mkdirSync(path.join(home, "skills/fifoskill"), { recursive: true });
    execFileSync("mkfifo", [path.join(home, "commands/fifo.md")]);
    execFileSync("mkfifo", [path.join(home, "commands/target.fifo")]);
    symlinkSync(path.join(home, "commands/target.fifo"), path.join(home, "commands/viafifo.md"));
    execFileSync("mkfifo", [path.join(home, "skills/fifoskill/SKILL.md")]);
    put(path.join(home, "commands/latin.md"), Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0xfe, 0x0a, 0x2d, 0x2d, 0x2d, 0x0a]));
    put(path.join(home, "commands/nul.md"), `---\ndescription: 널\n---\n\u0000`);
    put(path.join(home, "commands/fine.md"), fm({ description: "멀쩡" }));
    const t0 = Date.now();
    const items = await run(repo);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(names(items)).toEqual(["/fine"]);
  }, 10_000);

  it("앞 64KB 만 읽는다: frontmatter 가 64KB 안이면 쓰고, 닫는 --- 가 64KB 뒤면 frontmatter 없음, 본문은 보내지 않는다", async () => {
    put(path.join(home, "commands/long.md"), fm({ description: "앞부분" }, `\n${"가".repeat(40_000)}\n${SECRET}\n`));
    put(path.join(home, "commands/late.md"), `---\ndescription: 늦게 닫힘\n${"x: y\n".repeat(14_000)}---\n`);
    // 64KB 경계에서 한글이 갈려도 UTF-8 로 읽힌다(갈린 글자만 뺌)
    put(path.join(home, "commands/cut.md"), fm({ description: "경계" }, "가".repeat(30_000)));
    const items = await run(repo);
    const by = Object.fromEntries(items.map((x) => [x.name, x]));
    expect(by["/long"]!.description).toBe("앞부분");
    expect(by["/late"]!.description).toBeNull();
    expect(by["/cut"]!.description).toBe("경계");
    expect(JSON.stringify(items)).not.toContain(SECRET);
    expect(JSON.stringify(items)).not.toContain("가가가");
  });

  it("상한: 폴더 하나에서 3000항목, 전체 300개(내장 포함)", async () => {
    const dir = path.join(home, "commands");
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < MAX_CMD_DIR_ENTRIES + 5; i++) writeFileSync(path.join(dir, `f${String(i).padStart(4, "0")}.md`), "");
    const all = await run(repo, 10_000);
    expect(all).toHaveLength(MAX_CMD_DIR_ENTRIES);
    const capped = await run(repo);
    expect(capped).toHaveLength(MAX_CMD_ITEMS - BUILTIN_COMMANDS.length);
    expect(mergeCommands(capped)).toHaveLength(MAX_CMD_ITEMS);
  }, 20_000);
});

describe("CoreLink: commands 명령 → onCommands, commands.result 에 본문 없음", () => {
  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: string[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(s);
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }
  const noop = () => {};

  it("hello caps 에 cc.commands, commands 를 받으면 읽어서 commands.result 를 보낸다(형식이 틀린 명령은 버림)", async () => {
    put(path.join(home, "commands/top.md"), fm({ description: "맨 위" }));
    const pending: Promise<void>[] = [];
    let link!: CoreLink;
    link = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0",
      buffer: new EventBuffer(path.join(tmp, "buf")),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: {
        onReady: noop,
        onDown: noop,
        onDecision: noop,
        onPrompt: noop,
        onInterrupt: noop,
        onWorktreeRemove: noop,
        onSessionExit: noop,
        onTranscript: noop,
        onShell: noop,
        onSession: noop,
        onTrust: noop,
        onStatusDoc: noop,
        onRefresh: noop,
        onLive: noop,
        onDocs: noop,
        // main.ts 와 같은 모양으로 보낸다
        onCommands: (cmdId, cwd) =>
          void pending.push(
            listCommands(cwd, { claudeDir: home }).then((r) => {
              link.send(r.ok ? { t: "commands.result", cmdId, ok: true, items: r.items } : { t: "commands.result", cmdId, ok: false, error: r.error });
            }),
          ),
      },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(FakeWS.last.sent[0]!)).toMatchObject({ t: "hello", caps: expect.arrayContaining(["cc.commands"]) });
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    FakeWS.last.receive({ t: "commands", cmdId: "c1", cwd: repo });
    FakeWS.last.receive({ t: "commands", cmdId: "c2", cwd: "상대" }); // 형식 오류 → 버림
    FakeWS.last.receive({ t: "commands", cmdId: "c3", cwd: path.join(tmp, "없음") });
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(pending);
    expect(pending).toHaveLength(2);
    const out = FakeWS.last.sent.slice(1).map((s) => JSON.parse(s) as { cmdId: string }).sort((a, b) => a.cmdId.localeCompare(b.cmdId));
    for (const m of out) expect(RelayToCore.safeParse(m).success).toBe(true);
    expect(out[0]).toEqual({ t: "commands.result", cmdId: "c1", ok: true, items: [{ name: "/top", description: "맨 위", argumentHint: null, source: "user", kind: "command" }] });
    expect(out[1]).toEqual({ t: "commands.result", cmdId: "c3", ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect(JSON.stringify(out)).not.toContain(SECRET);
    link.stop();
  });
});
