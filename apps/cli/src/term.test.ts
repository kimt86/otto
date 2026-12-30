// 붙기 시험은 지킴이 세션 안에서 otto attach 를 돌려, 사람이 보는 화면을 그대로 읽는다. 지킴이는 임시 폴더에 띄운다.
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KeeperSession } from "@otto/shared/keeper";
import { setLanguage } from "@otto/shared/i18n";
import { KeeperClient } from "@otto/keeper/client";
import { ask, ensureKeeper } from "@otto/keeper/ensure";
import { sockPath } from "@otto/keeper/paths";
import { UsageError } from "./cli.ts";
import { altAfter, findDetach, findSession, lines, parseTerm } from "./term.ts";

const S = (o: Partial<KeeperSession>): KeeperSession => ({ id: "aaaaaa1111", pane: `wk${o.id ?? "aaaaaa1111"}:p1`, label: null, cwd: "/tmp/w", argv: null, command: null, pid: 1, startedAt: 0, cols: 80, rows: 24, title: "", busy: false, lastOutputAt: null, exited: null, restored: false, resume: null, meta: {}, key: null, minCols: null, ...o });

describe("인자", () => {
  it("명령", () => {
    expect(parseTerm(["attach"])).toEqual({ kind: "attach", ref: null, view: false });
    expect(parseTerm(["attach", "이름", "--view"])).toEqual({ kind: "attach", ref: "이름", view: true });
    expect(parseTerm(["term"])).toEqual({ kind: "ls", json: false });
    expect(parseTerm(["term", "new", "--name", "n", "--", "claude", "--name", "x"])).toEqual({ kind: "new", name: "n", cwd: null, attach: true, argv: ["claude", "--name", "x"] });
    for (const bad of [["term", "new", "claude"], ["term", "kill"], ["term", "x"], ["attach", "a", "b"], ["term", "ls", "--view"]]) expect(() => parseTerm(bad), bad.join(" ")).toThrow(UsageError);
  });
  it("세션 찾기: 꼭 맞는 것이 앞머리보다 먼저, 사는 것이 끝난 것보다 먼저", () => {
    const all = [S({ id: "abc0000001", label: "otto" }), S({ id: "abd0000002", label: "otto-2" }), S({ id: "zzz0000003", label: "옛것", exited: { at: 1, code: 0, signal: null } })];
    const id = (r: string) => {
      const s = findSession(all, r);
      return typeof s === "string" ? s : s.id;
    };
    expect([id("otto"), id("otto-"), id("wkabd0000002:p1"), id("abc"), id("ab"), id("옛것"), id("없음")]).toEqual(["abc0000001", "abd0000002", "abd0000002", "abc0000001", "many", "zzz0000003", "none"]);
  });
  it("목록 줄은 한글 폭을 맞춘다", () => {
    setLanguage("ko");
    const [a, b] = lines([S({ id: "abc0000001", label: "가나" }), S({ id: "abd0000002", label: "abcd" })], () => true, "/tmp");
    expect(a).toBe("wkabc0000001:p1  조용함  가나  ~/w");
    expect(b).toBe("wkabd0000002:p1  조용함  abcd  ~/w");
  });
  it("떼는 키: 다른 키 방식도, 붙여넣기 안은 아님", () => {
    expect(findDetach("ab\x1c").at).toBe(2);
    expect(findDetach("\x1b[92;5u").at).toBe(0);
    expect(findDetach("\x1b[27;5;92~").at).toBe(0);
    expect(findDetach("\x1b[200~a\x1cb")).toEqual({ at: -1, pasting: true });
    expect(findDetach("\x1cb\x1b[201~\x1c", true).at).toBe(8);
    expect(findDetach("\\").at).toBe(-1);
  });
  it("대체 화면 따라가기", () => {
    expect(altAfter("\x1b[?1049h..", false)).toBe(true);
    expect(altAfter("\x1b[?25;1049h\x1b[?1049l", true)).toBe(false);
    expect(altAfter("\x1b[?25l", true)).toBe(true);
  });
});

describe("진짜로 붙기", () => {
  let dir: string;
  let c: KeeperClient;
  const main = path.join(import.meta.dirname, "main.ts");
  const base = () => ({ PATH: process.env.PATH, HOME: path.join(dir, "home"), SHELL: "/bin/sh", LANG: "ko_KR.UTF-8", TMPDIR: process.env.TMPDIR, OTTO_KEEPER_DIR: dir, OTTO_KEEPER_GEN: "c1" });
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const otto = (...a: string[]) => new Promise<{ code: number; out: string }>((r) => execFile(process.execPath, [main, ...a], { env: base(), cwd: dir }, (e, so, se) => r({ code: e ? Number(e.code) : 0, out: so + se })));
  const see = async (id: string, re: RegExp) => {
    for (let i = 0; i < 400; i++) {
      const { text } = await c.screen(id, { lines: 500 });
      if (re.test(text)) return text;
      await sleep(25);
    }
    throw new Error(`안 보임 ${re}\n${(await c.screen(id, { lines: 500 })).text}`);
  };
  /** 지킴이 세션(바깥 터미널) 안의 셸 */
  const outer = async (cols = 90, rows = 20) => (await c.create({ cwd: dir, argv: ["/usr/bin/env", `OTTO_KEEPER_DIR=${dir}`, "OTTO_KEEPER_GEN=c1", "OTTO_PANE_ID=x", "PS1=바깥> ", "/bin/sh"], cols, rows })).session;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "c-"));
    mkdirSync(path.join(dir, "home"));
    const r = await ensureKeeper({ dir, env: base() });
    expect(r.state).toBe("started");
    c = await new KeeperClient({ dir }).start();
  });
  afterEach(async () => {
    c.close();
    await ask(sockPath(dir, "c1"), "shutdown", { force: true }, 10_000);
  });

  it("ls·new·kill", async () => {
    expect(await otto("term", "ls")).toEqual({ code: 0, out: "세션이 없습니다. 새로 열기: otto term new\n" });
    expect((await otto("term", "new", "--name", "하나", "--", "cat")).out).toMatch(/^열었습니다: wk\w+:p1\n$/);
    expect((await otto("term", "ls")).out).toMatch(/^wk\w+:p1 {2}조용함 {2}하나 {2}/);
    expect(JSON.parse((await otto("term", "ls", "--json")).out)[0]).toMatchObject({ label: "하나", argv: ["cat"] });
    expect((await otto("attach", "하나")).code).toBe(1); // 터미널이 아니다
    expect((await otto("term", "kill", "하나")).code).toBe(0);
    expect((await otto("term", "kill", "없음")).code).toBe(1);
  }, 30_000);

  it("붙어서 치고, 크기를 맞추고, 떼면 터미널이 되돌아온다", async () => {
    const inner = (await c.create({ cwd: dir, argv: ["/bin/sh", "-c", "printf '\\033[?1049h\\033[?1000;1006h\\033[?2004h\\033[?25l\\033[?1h\\033[3;9r\\033[31m안쪽 화면'; stty -echo; while read l; do printf \"받음:$l \"; done"], label: "안", cols: 60, rows: 15 })).session;
    const o = await outer();
    await c.text(o.id, `echo 앞글; ${process.execPath} ${main} attach 안`, { enter: true });
    await see(o.id, /떼기: Ctrl-\\/);
    await see(o.id, /안쪽 화면/);
    expect(c.get(inner.id)).toMatchObject({ cols: 90, rows: 20 });
    expect((await c.screen(o.id, { format: "ansi" })).text).toContain("31m안쪽");
    await c.text(o.id, "한글", { enter: true });
    await see(o.id, /받음:한글/);
    await c.resize(o.id, 70, 18);
    for (let i = 0; i < 100 && c.get(inner.id)!.cols !== 70; i++) await sleep(20);
    expect(c.get(inner.id)).toMatchObject({ cols: 70, rows: 18 });
    await c.keys(o.id, ["ctrl+\\"]);
    const text = await see(o.id, /\[뗌\] 안 — 다시 붙기: otto attach wk/);
    expect(text).toContain("앞글"); // 있던 글은 지난 줄에 남는다
    expect(text).not.toContain("안쪽 화면"); // 대체 화면에서 나왔다
    // 바깥 터미널에 켜진 것이 없다: 붙여넣기 모드가 꺼졌고, 스크롤 구역·색이 처음으로
    expect((await c.text(o.id, "", { paste: true })).wrapped).toBe(false);
    let snap = "";
    const a = c.attach(o.id, { cols: 70, rows: 18, view: true }, { snapshot: (s) => (snap = s.snapshot), output: () => {} });
    for (let i = 0; i < 100 && !snap; i++) await sleep(20);
    a.detach();
    expect(snap).not.toMatch(/\x1b\[\?(1049|1000|1002|1003|1006|1004|2004|25|1)[hl]|\x1b\[\d+;\d+r/);
    await c.text(o.id, "echo 돌아옴", { enter: true });
    await see(o.id, /^돌아옴$/m);
    expect(c.get(inner.id)!.exited).toBeNull();
  }, 40_000);

  it("이름 없이 부르면 목록에서 고르고, 세션이 끝나면 알리고 나온다", async () => {
    await c.create({ cwd: dir, argv: ["/bin/sh", "-c", "read x; exit 7"], label: "곧끝", cols: 60, rows: 15 });
    const o = await outer();
    await c.text(o.id, `${process.execPath} ${main} attach`, { enter: true });
    await see(o.id, /1 {2}wk\w+:p1 .*곧끝[^]*번호나 이름:/);
    await c.text(o.id, "1", { enter: true });
    await see(o.id, /떼기/);
    await sleep(1000);
    await c.text(o.id, "", { enter: true });
    await see(o.id, /\[끝남\] 곧끝 \(코드 7\)/);
  }, 40_000);
});
