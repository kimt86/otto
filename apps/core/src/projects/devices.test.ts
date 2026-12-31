// 기기를 넘는 프로젝트 묶음: 같은 git 원격 주소면 한 프로젝트(붙이기·합치기), 이름만 같으면 권하기, 직접 만든 것·뗀 것·따로 clone·fork 는 그대로.
// 그리고 이 맥의 폴더만 여기서 읽는 것(상태 문서는 modules/projects.test, git log·원격 주소는 여기)과 얕은 폴더 프로젝트의 보관.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { briefMaterial } from "./brief-material.ts";
import { localHostOf } from "./local-host.ts";
import { readLocalRemote, RepoRemotes } from "./remotes.ts";
import type { ProjSession } from "./rules.ts";
import { formatProjects, ProjectsService } from "./service.ts";

const NOW = Date.parse("2026-12-08T01:00:00.000Z");
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
let n = 0;
/** 저장소 맨 위에서 도는 세션 하나 */
const at = (host: string, dir: string, remote?: string | null, over: Partial<ProjSession> = {}): ProjSession => ({
  host, sessionId: `s${++n}`, pane: "w1:p1", tabId: null, title: "", cwd: dir, state: "waiting_input", stateAt: ago(10), lastPrompt: null, lastPromptAt: null, lastMessage: null, lastMessageAt: null,
  lastError: null, viaHerdr: true, startedAt: ago(60), updatedAt: ago(0), endedAt: null, workspace: null, repoRoot: dir, ...(remote !== undefined ? { remote } : {}), ...over,
});
const OTTO = "github.com/o/otto";

function setup(o: { local?: Record<string, string>; repo?: Repo; git?: string[] } = {}) {
  let now = NOW;
  const repo = o.repo ?? new Repo(openDb(":memory:"));
  const read: string[] = [];
  const p = new ProjectsService({
    repo,
    sessions: () => [],
    now: () => (now += 1000),
    isLocal: (h) => h === "mac",
    localIsRepo: (d) => (o.git ?? []).includes(d),
    tellsRepo: (h) => h !== "old",
    readLocalRemote: (d) => {
      read.push(d);
      return o.local?.[d] ?? null;
    },
  });
  const live = () => (repo.db.prepare("SELECT name FROM projects WHERE archived_at IS NULL ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  const see = (...a: Parameters<typeof at>) => p.observe(at(...a))!;
  return { p, repo, live, see, read };
}
const hosts = (p: ProjectsService, id: string) => p.repos(id).map((r) => `${r.host}:${r.path}`).sort();

describe("같은 원격 주소면 한 프로젝트", () => {
  it("새 기기에서 처음 보는 폴더는 다른 기기의 프로젝트에 붙는다(폴더 이름·경로가 달라도, 직접 만든 것이어도)", () => {
    const { p, see, live } = setup();
    const a = see("mac", "/Users/a/Projects/otto", OTTO, { workspace: "otto" });
    expect(see("air", "/Users/b/code/my-otto", OTTO)).toBe(a);
    expect(hosts(p, a)).toEqual(["air:/Users/b/code/my-otto", "mac:/Users/a/Projects/otto"]);
    expect(live()).toEqual(["otto"]);
    const mine = p.create({ name: "내 게임", by: "user", repos: [{ host: "mac", path: "/Users/a/Projects/game" }] });
    see("mac", "/Users/a/Projects/game", "github.com/o/game");
    expect(see("air", "/Users/b/code/game", "github.com/o/game")).toBe(mine.id);
  });

  it("이 맥의 조용한 프로젝트(원격 주소를 아직 모름)는 그 폴더의 설정을 읽어 잇는다 — 다른 기기의 경로는 읽지 않는다", () => {
    const { p, see, read } = setup({ local: { "/Users/a/Projects/otto": OTTO } });
    const a = see("mac", "/Users/a/Projects/otto");
    const far = see("mini", "/Users/c/code/otto-mini");
    expect(read).toEqual([]);
    expect(see("air", "/Users/b/code/otto", OTTO)).toBe(a);
    expect(read).toEqual(["/Users/a/Projects/otto"]);
    expect(p.repos(far)).toHaveLength(1);
  });

  it("홈 바로 아래에 clone 한 저장소(~/otto)도 같은 주소면 붙는다 — 아래 폴더·워크스페이스 세션까지", () => {
    const { p, see } = setup();
    const a = see("mac", "/Users/a/Projects/otto", OTTO);
    const top = { repoRoot: "/Users/b/otto" };
    expect(see("air", "/Users/b/otto", OTTO, { workspace: "w" })).toBe(a);
    expect(see("air", "/Users/b/otto", OTTO, { workspace: "w" })).toBe(a);
    expect(see("air", "/Users/b/otto/apps/web", OTTO, top)).toBe(a);
    expect(p.observe(at("air", "/Users/b", undefined, { workspace: "w" }))).toBeNull();
    expect(p.observe(at("air", "/Users/b", OTTO))).toBeNull(); // 홈 자체가 저장소
    expect(hosts(p, a)).toEqual(["air:/Users/b/otto", "mac:/Users/a/Projects/otto"]);
  });

  it("홈 바로 아래 저장소는 같은 주소가 없어도 프로젝트가 되고, 아래의 다른 저장소를 삼키지 않는다. 저장소가 아니면 만들지 않는다", () => {
    const { p, see, live } = setup();
    const inner = see("air", "/Users/b/lone/vendor/x");
    const lone = see("air", "/Users/b/lone", null, { workspace: "w" });
    expect(p.get(lone)).toMatchObject({ name: "lone", kind: "repo", archived_at: null });
    expect(see("air", "/Users/b/lone/apps", null, { repoRoot: "/Users/b/lone" })).toBe(lone);
    expect(see("air", "/Users/b/lone/vendor/x")).toBe(inner);
    expect(see("air", "/Users/b/lone/vendor/y")).not.toBe(lone);
    expect(p.repos(inner)).toHaveLength(1);
    p.syncAll();
    expect(live()).toEqual(["lone", "x", "y"]);
    const { repoRoot: _r, ...plain } = at("air", "/Users/b/tmp");
    expect(p.observe(plain)).toBeNull();
    expect(p.observe(at("air", "/Users/b", null))).toBeNull();
  });

  it("이미 갈린 저절로 만든 둘은 주소를 알게 될 때 합친다 — 먼저 만든 쪽이 받고 딸린 할 일도 옮긴다", () => {
    const { p, see, repo, live } = setup();
    const a = see("mac", "/Users/a/Projects/otto", undefined, { workspace: "otto" });
    const b = see("air", "/Users/b/code/otto");
    expect(b).not.toBe(a);
    see("air", "/Users/b/code/otto", OTTO);
    expect(see("mac", "/Users/a/Projects/otto", OTTO, { workspace: "otto" })).toBe(a);
    expect(hosts(p, a)).toHaveLength(2);
    expect(live()).toEqual(["otto"]);
    expect(p.get(b)!.archived_at).not.toBeNull();
    expect(repo.listAudit(20).find((x) => x.action === "project.merge")).toMatchObject({ target: b });
    // 다시 봐도 그대로
    expect(see("air", "/Users/b/code/otto", OTTO)).toBe(a);
    expect(see("air", "/Users/b/code/otto")).toBe(a);
  });

  it("직접 만든 것이 끼면 합치지 않고 방에서 권한다", () => {
    const { p, see } = setup();
    const mine = p.create({ name: "큰 고양이", by: "user", repos: [{ host: "mac", path: "/Users/a/Projects/cat" }] });
    const b = see("air", "/Users/b/code/cat");
    see("air", "/Users/b/code/cat", "github.com/o/cat");
    see("mac", "/Users/a/Projects/cat", "github.com/o/cat");
    expect(see("air", "/Users/b/code/cat", "github.com/o/cat")).toBe(b);
    expect(p.joinable(mine.id)).toEqual([{ id: b, name: "cat", hosts: ["air"], same: "repo" }]);
  });

  it("사용자가 뗀 폴더는 도로 붙이지도 권하지도 않는다", () => {
    const { p, see } = setup();
    const a = see("mac", "/Users/a/Projects/otto", OTTO);
    see("air", "/Users/b/code/otto", OTTO);
    p.removeRepo(a, "air", "/Users/b/code/otto");
    const b = see("air", "/Users/b/code/otto", OTTO);
    expect(b).not.toBe(a);
    see("mac", "/Users/a/Projects/otto", OTTO);
    expect(see("air", "/Users/b/code/otto", OTTO)).toBe(b);
    expect(p.joinable(a)).toEqual([]);
    expect(p.joinable(b)).toEqual([]);
  });

  it("같은 기기에 따로 clone 한 둘은 합치지 않는다. 다른 기기의 폴더는 이름이 같은 쪽에 붙고, 가릴 수 없으면 따로 둔다", () => {
    const { p, see } = setup();
    const a1 = see("mac", "/Users/a/Projects/otto", OTTO);
    const a2 = see("mac", "/Users/a/Projects/otto-2", OTTO);
    expect(a1).not.toBe(a2);
    expect(see("air", "/Users/b/code/otto", OTTO)).toBe(a1);
    const odd = see("air", "/Users/b/code/etc", OTTO);
    expect([a1, a2]).not.toContain(odd);
    expect(hosts(p, a2)).toEqual(["mac:/Users/a/Projects/otto-2"]);
    expect(see("mac", "/Users/a/Projects/otto-2", OTTO)).toBe(a2);
  });

  it("fork(주소가 다름)는 이름이 같아도 묶지도 권하지도 않는다", () => {
    const { p, see } = setup();
    const a = see("mac", "/Users/a/Projects/otto", OTTO);
    expect(see("air", "/Users/b/code/otto", "github.com/fork/otto")).not.toBe(a);
    expect(p.joinable(a)).toEqual([]);
  });

  it("여러 저장소를 담은 워크스페이스는 다른 기기의 프로젝트를 삼키지 않고, 이름이 같으면 받는다", () => {
    const { p, see } = setup();
    const a = see("mac", "/Users/a/Projects/otto");
    const w = see("air", "/Users/b/code/foo", undefined, { workspace: "work" });
    expect(see("air", "/Users/b/code/otto", undefined, { workspace: "work" })).toBe(w);
    see("mac", "/Users/a/Projects/otto", OTTO);
    expect(see("air", "/Users/b/code/otto", OTTO, { workspace: "work" })).toBe(w);
    expect(p.get(a)!.archived_at).toBeNull();
    expect(p.joinable(a).map((c) => c.id)).toEqual([w]);

    const q = setup();
    const only = q.see("mac", "/Users/a/Projects/otto");
    const site = q.see("air", "/Users/b/code/otto-site", undefined, { workspace: "otto" });
    q.see("air", "/Users/b/code/otto", OTTO, { workspace: "otto" });
    expect(q.see("mac", "/Users/a/Projects/otto", OTTO)).toBe(site);
    expect(q.p.get(only)!.archived_at).not.toBeNull();
  });

  it("다른 이름의 워크스페이스 안에서 처음 보인 폴더가 붙어도, 그 워크스페이스의 다른 저장소는 끌려오지 않는다", () => {
    const { p, see } = setup();
    const a = see("mac", "/Users/a/Projects/otto", OTTO, { workspace: "otto" });
    const s = at("air", "/Users/b/code/otto", OTTO, { workspace: "work" });
    expect(p.observe(s)).toBe(a);
    const foo = see("air", "/Users/b/code/foo", "github.com/o/foo", { workspace: "work" });
    expect(foo).not.toBe(a);
    expect(p.observe(s)).toBe(a);
    expect(p.projectOf(s)).toBe(a);
    expect(p.get(a)!.name).toBe("otto");
  });
});

describe("워크스페이스 이름", () => {
  it("이름이 같아도 다른 기기의 세션은 붙지 않는다", () => {
    const { p, see } = setup();
    const a = see("mac", "/Users/a/Projects/otto", undefined, { workspace: "main" });
    expect(p.projectOf(at("air", "/Users/b", undefined, { workspace: "main" }))).toBeNull();
    expect(p.observe(at("air", "/Users/b", undefined, { workspace: "main" }))).toBeNull();
    expect(see("air", "/Users/b/code/zzz", undefined, { workspace: "main" })).not.toBe(a);
  });
});

describe("눌러 묶기", () => {
  it("이름만 같으면 저절로 묶지 않고, 누르면 묶인다. 폴더를 떼면 다시 갈린다", () => {
    const { p, see, live } = setup();
    const a = see("mac", "/Users/a/Projects/notes", null);
    const b = see("air", "/Users/b/notes-dir/notes", null);
    expect(b).not.toBe(a);
    expect(p.joinable(a)).toEqual([{ id: b, name: "notes", hosts: ["air"], same: "name" }]);
    p.join(a, b);
    expect(live()).toEqual(["notes"]);
    expect(see("air", "/Users/b/notes-dir/notes", null)).toBe(a);
    expect(() => p.join(a, b)).toThrow();
    // 이름을 따로 지은 프로젝트는 폴더 이름으로 견준다
    const cat = p.create({ name: "큰 고양이", by: "user", repos: [{ host: "mac", path: "/Users/a/Projects/big-cat" }] });
    const far = see("air", "/Users/b/code/big-cat");
    expect(p.joinable(cat.id)).toEqual([{ id: far, name: "big-cat", hosts: ["air"], same: "name" }]);
    p.join(cat.id, far);
    p.removeRepo(a, "air", "/Users/b/notes-dir/notes");
    expect(see("air", "/Users/b/notes-dir/notes", null)).not.toBe(a);
  });
});

describe("얕은 폴더의 예전 프로젝트", () => {
  const seed = (repo: Repo, id: string, dir: string, by = "auto") => {
    repo.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES (?, ?, 'repo', ?, ?)").run(id, id, by, ago(999));
    repo.db.prepare("INSERT INTO project_repos (project_id, host, path, workspace, added_at) VALUES (?, 'air', ?, NULL, ?)").run(id, dir, ago(999));
  };
  it("켤 때 보관하고(지우지 않음), 새 세션이 떠도 되살아나지 않고, 사용자가 되살리면 그대로 둔다", () => {
    const { p, repo, live } = setup();
    seed(repo, "home", "/Users/b");
    seed(repo, "deep", "/Users/b/code/x");
    seed(repo, "mine", "/Users/b/code", "user");
    p.syncAll();
    expect(live()).toEqual(["deep", "mine"]);
    expect(p.repos("home")).toHaveLength(1);
    p.observe(at("air", "/Users/b", undefined, { startedAt: new Date(NOW + 3600_000).toISOString() }));
    expect(live()).toEqual(["deep", "mine"]);
    p.unarchive("home");
    setup({ repo }).p.syncAll();
    expect(live()).toEqual(["deep", "home", "mine"]);
  });
});

describe("홈 바로 아래의 예전 프로젝트(저장소인지 모르는 줄)", () => {
  const seed = (repo: Repo, id: string, host: string, dir: string) => {
    repo.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES (?, ?, 'repo', 'auto', ?)").run(id, id, ago(999));
    repo.db.prepare("INSERT INTO project_repos (project_id, host, path, workspace, added_at) VALUES (?, ?, ?, NULL, ?)").run(id, host, dir, ago(999));
  };
  const later = new Date(NOW + 3600_000).toISOString();
  const plain = (host: string, dir: string) => {
    const { repoRoot: _r, ...s } = at(host, dir, undefined, { updatedAt: later });
    return s;
  };
  it("이 맥이면 .git 으로 정하고, 다른 기기면 두었다가 세션이 보일 때 정한다", () => {
    const { p, repo, live } = setup({ git: ["/Users/a/repo"] });
    seed(repo, "macRepo", "mac", "/Users/a/repo");
    seed(repo, "macTmp", "mac", "/Users/a/tmp");
    seed(repo, "airRepo", "air", "/Users/b/repo");
    seed(repo, "airTmp", "air", "/Users/b/tmp");
    seed(repo, "oldTmp", "old", "/Users/c/tmp");
    p.syncAll();
    expect(live()).toEqual(["airRepo", "airTmp", "macRepo", "oldTmp"]);
    p.syncAll([at("air", "/Users/b/repo", null), plain("air", "/Users/b/tmp"), plain("old", "/Users/c/tmp")]);
    expect(live()).toEqual(["airRepo", "macRepo", "oldTmp"]);
  });
  it("보관된 뒤에 그 폴더가 저장소가 되면 새 세션이 되살린다", () => {
    const { p, repo, live } = setup();
    seed(repo, "x", "air", "/Users/b/x");
    p.syncAll([plain("air", "/Users/b/x")]);
    expect(live()).toEqual([]);
    p.observe(at("air", "/Users/b/x", null, { startedAt: later }));
    expect(live()).toEqual(["x"]);
  });
});

describe("이 맥의 폴더만 여기서 읽는다", () => {
  it("localHostOf: 설치한 기기가 아닌 relay 가 하나뿐일 때 그것, 꺼지면 남긴 이름. 모르면 거짓", () => {
    const kv = new Map<string, string>();
    let on: string[] = [];
    let ready = false;
    const is = localHostOf({ getKv: (k) => kv.get(k) ?? null, setKv: (k, v) => void kv.set(k, v), connected: () => on, machineIdOf: (h) => (ready ? (h === "air" ? "m1" : null) : undefined) });
    on = ["mac", "air"];
    expect(is("mac")).toBe(false);
    ready = true;
    on = ["air"];
    expect(is("mac") || is("air")).toBe(false);
    on = ["air", "mac"];
    expect([is("mac"), is("air")]).toEqual([true, false]);
    on = [];
    expect([is("mac"), is("air"), is("mini")]).toEqual([true, false, false]);
    on = ["mac", "mini"];
    expect([is("mac"), is("mini")]).toEqual([true, false]);
  });

  it("「지금 상황」의 git log 는 이 맥의 저장소만", async () => {
    const asked: string[] = [];
    await briefMaterial({
      name: "otto", sessions: [], displayName: () => "", doc: async () => null, isLocal: (h) => h === "mac",
      repos: [...["/x/1", "/x/2", "/x/3"].map((p) => ({ host: "air", path: p })), { host: "mac", path: "/y" }],
      gitLog: async (d) => (asked.push(d), []),
    });
    expect(asked).toEqual(["/y"]);
  });

  it("원격 주소 읽기: .git/config, 없으면 null, macOS 가 허락을 묻는 자리는 읽지 않는다", () => {
    const d = mkdtempSync(path.join(tmpdir(), "otto-remote-"));
    expect(readLocalRemote(d)).toBeNull();
    mkdirSync(path.join(d, ".git"));
    writeFileSync(path.join(d, ".git/config"), '[remote "origin"]\n\turl = https://u:SECRET@github.com/O/x.git\n');
    expect(readLocalRemote(d)).toBe("github.com/o/x");
    expect(readLocalRemote("/Users/a/Documents/x")).toBeNull();
  });

  it("끝난 세션에 남은 옛 주소가 새 주소를 덮지 않고, 다시 켜도 남는다", () => {
    const kv = new Map<string, string>();
    const make = () => new RepoRemotes({ getKv: (k) => kv.get(k), setKv: (k, v) => void kv.set(k, v), now: () => 0 });
    const r = make();
    r.learn("mac", "/p", "github.com/o/new", 20);
    r.learn("mac", "/p", "github.com/o/old", 10);
    expect(r.get("mac", "/p")).toBe("github.com/o/new");
    expect(make().get("mac", "/p")).toBe("github.com/o/new");
    expect(r.get("air", "/p")).toBeUndefined();
    r.learn("mac", "/p", null, 30);
    expect(r.get("mac", "/p")).toBeNull();
  });
});

it("cc_projects 글: 여러 기기의 프로젝트는 기기마다 폴더를 적는다", async () => {
  const { p, see } = setup();
  see("mac", "/Users/a/Projects/otto", OTTO);
  const id = see("air", "/Users/b/code/otto", OTTO);
  expect(formatProjects([{ ...(await p.room(id))!, folded: false }])).toContain("mac:/Users/a/Projects/otto, air:/Users/b/code/otto");
});
