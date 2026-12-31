import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { INSTALL_REASONS, MACHINE_STEPS, MACHINE_REASONS, type InstallPlan, type MachineView } from "@otto/shared/machines";
import { ConflictError, type CcSession } from "../api.ts";
import { t } from "../i18n.ts";
import { parentHash, parseHash } from "../nav.ts";
import { paletteIdOf, screenItems } from "../palette.ts";
import { workshopPane } from "../workshop.tsx";
import { Facts, FingerprintAsk, MachineDetail } from "./detail.tsx";
import { MachineFormView } from "./form.tsx";
import { InstallSection, PlanAsk, RemoveAsk } from "./install.tsx";
import { doorText, emptyForm, failText, formOf, groupMachines, inputOf, installFailText, machineHash, machinesView, opensShell, pickConfig, pickTailnet, sessionCount } from "./model.ts";
import { openWhy } from "./open.tsx";
import { MachineListView } from "./screen.tsx";

const A = "m_aaaaaaaaaa";
const B = "m_bbbbbbbbbb";
const m = (x: Partial<MachineView> = {}): MachineView => ({ id: A, name: "빌드 서버", self: false, address: "build.example.com", port: 22, user: "dev", auth: { kind: "key", path: "~/.ssh/id_ed25519" }, group: "회사", jump: null, fingerprints: [], installed: null, state: "ready", fail: null, hosts: [], facts: null, tailnet: null, cut: false, job: null, installFail: null, upgrade: false, ...x });
const self = m({ id: "self", name: "home", self: true, group: "", state: "connected", hosts: ["mbp"] });
const s = (host: string, state = "working") => ({ host, state, sessionId: `${host}-${state}` }) as unknown as CcSession;
const none = { tailnet: [], config: [], keys: [] };
const noop = () => {};

describe("기기 — 주소", () => {
  it("#/workshop/machines 와 그 아래", () => {
    expect(machinesView([])).toEqual({ kind: "list" });
    expect(machinesView(["new"])).toEqual({ kind: "new", from: null });
    expect(machinesView(["new", "laptop"])).toEqual({ kind: "new", from: "laptop" });
    expect(machinesView([A])).toEqual({ kind: "detail", id: A });
    expect(machinesView([A, "ssh"])).toEqual({ kind: "ssh", id: A });
    expect(machinesView(["self", "ssh"])).toEqual({ kind: "ssh", id: "self" });
    for (const p of [["self", "edit"], ["x"], [A, "rm"], [A, "ssh", "x"], ["../x"]]) expect(machinesView(p)).toEqual({ kind: "unknown" });
    const r = parseHash(machineHash(A, "edit")).route;
    expect(workshopPane(r)).toEqual({ kind: "machines", path: [A, "edit"] });
    expect(parentHash(r)).toBe("#/workshop/machines");
    expect(parentHash(parseHash("#/workshop/machines").route)).toBe("#/workshop/projects");
    expect(screenItems().some((x) => x.id === paletteIdOf(parseHash("#/workshop/machines").route))).toBe(true);
  });
});

describe("기기 — 셈", () => {
  it("묶음마다 나누고 이 맥은 맨 앞, 묶지 않은 것은 끝. 찾기는 이름·주소·계정·묶음", () => {
    const all = [m({ id: B, name: "나", group: "" }), m(), self];
    const g = groupMachines(all);
    expect(g.self?.id).toBe("self");
    expect(g.groups.map((x) => x.name)).toEqual(["회사", ""]);
    expect(groupMachines(all, " 회사 ").groups.flatMap((x) => x.machines.map((y) => y.id))).toEqual([A]);
    expect(groupMachines(all, "없는것")).toEqual({ self: null, groups: [] });
  });
  it("살아 있는 세션만 센다. 막힌 기기는 바로 열지 않는다", () => {
    expect(sessionCount(self, [s("mbp"), s("mbp", "ended"), s("far")])).toBe(1);
    expect(opensShell(m({ state: "blocked" }))).toBe(false);
    expect(opensShell(m({ state: "away" }))).toBe(true);
  });
  it("까닭은 빠짐없이 글이 있고, 경유에서 막히면 어느 기기인지 말한다", () => {
    for (const r of MACHINE_REASONS) expect(failText({ reason: r }, []), r).not.toContain("mcWhy");
    expect(failText({ reason: "jump_failed", via: B, viaReason: "auth_denied" }, [m({ id: B, name: "문지기" })])).toContain("문지기");
    expect(failText({ reason: "other", detail: "x y" }, [])).toContain("x y");
  });
  it("주소 글과 양식", () => {
    expect(doorText(m())).toBe("dev@build.example.com");
    expect(doorText(m({ address: "::1", port: 2222 }))).toBe("dev@[::1]:2222");
    expect(doorText(m({ auth: { kind: "config", alias: "bastion" } }))).toBe("ssh bastion");
    expect(inputOf(formOf(m({ jump: B })))).toEqual({ name: "빌드 서버", address: "build.example.com", port: 22, user: "dev", auth: { kind: "key", path: "~/.ssh/id_ed25519" }, group: "회사", jump: B });
    const f = emptyForm([{ path: "~/.ssh/k", type: "ed25519" }]);
    expect(inputOf({ ...f, port: "22x" }).port).toBe(0);
    expect(inputOf(pickTailnet(f, { id: "laptop", name: "Laptop", address: "laptop.example-net.ts.net", user: "me", online: true })).auth).toEqual({ kind: "key", path: "~/.ssh/k" });
    expect(inputOf(pickConfig({ ...f, jump: B }, { alias: "bastion", address: "b.example.com", port: 2200, user: "", jump: null, taken: false }))).toMatchObject({ auth: { kind: "config", alias: "bastion" }, port: 2200, jump: null });
  });
});

describe("기기 — 그리기", () => {
  it("목록: 이름을 누르면 자세히(터미널은 거기서 연다). 상태는 낱말로도 보인다", () => {
    const h = renderToStaticMarkup(<MachineListView machines={[self, m(), m({ id: B, name: "막힌 것", state: "blocked", jump: A })]} sessions={[s("mbp")]} current={null} />);
    expect(h).toContain(`class="mc-row__in" href="${machineHash(A)}"`);
    expect(h).toContain(`class="mc-row__in" href="${machineHash(B)}"`);
    expect(h).not.toContain("/ssh");
    for (const w of ["연결됨", "들어갈 수 있음", "막힘", "세션 1", "빌드 서버 경유"]) expect(h).toContain(w);
    expect(h).not.toContain("type=\"search\"");
  });
  it("끊긴 ssh 터미널은 끊긴 줄로 두고 「다시 접속」", () => {
    expect(renderToStaticMarkup(<MachineListView machines={[self, m({ cut: true })]} sessions={[]} current={null} />)).toContain("터미널 끊김");
    const d = (x: Partial<MachineView>) => renderToStaticMarkup(<MachineDetail m={m(x)} all={[self, m(x)]} installer sessions={0} onReload={noop} onRemoved={noop} onError={noop} />);
    expect(d({ cut: true })).toContain("다시 접속");
    expect(d({})).not.toContain("다시 접속");
    expect(openWhy(new ConflictError("", null, { error: "no_relay" }), t)).toContain("relay");
    expect(openWhy(new Error("x"), t)).toBe(t("workshop.mcOpenFail"));
  });
  it("지문: 처음이면 맞는지 묻고, 바뀌었으면 옛것과 새것을 함께 보이고 그만두기가 주 단추다", () => {
    const f = { type: "ssh-ed25519", sha256: "SHA256:new" };
    const first = renderToStaticMarkup(<FingerprintAsk scan={{ match: "new", fingerprints: [f] }} known={[]} onYes={noop} onNo={noop} />);
    expect(first).toContain("SHA256:new");
    expect(first).toContain("맞아요");
    const h = renderToStaticMarkup(<FingerprintAsk scan={{ match: "changed", fingerprints: [f] }} known={[{ type: "ssh-ed25519", sha256: "SHA256:old" }]} onYes={noop} onNo={noop} />);
    expect(h).toContain("SHA256:old");
    expect(h).toMatch(/d-button[^>]*><span>그만두기/);
    expect(h).toContain("새 지문으로 바꾸기");
  });
  it("자세히: 막힌 까닭과 다시 해 보기. 이 맥에는 고치기·지우기가 없다", () => {
    const d = (x: MachineView) => renderToStaticMarkup(<MachineDetail m={x} all={[x]} installer={false} sessions={0} onReload={noop} onRemoved={noop} onError={noop} />);
    const h = d(m({ state: "blocked", fail: { reason: "hostkey_changed" } }));
    expect(h).toContain(t("workshop.mcWhy_hostkey_changed"));
    expect(h).toContain("연결해 보기");
    expect(h).not.toContain("터미널 열기");
    expect(h).toContain(t("workshop.mcInstallNo"));
    expect(d(self)).not.toMatch(/고치기|지우기|연결해 보기/);
  });
  it("살펴본 것: 리눅스에서 로그아웃 뒤 꺼지면 알린다", () => {
    const f = { at: 1, os: "Linux", osVersion: "6.1", arch: "x86_64", node: null, clis: ["claude"] };
    expect(renderToStaticMarkup(<Facts f={{ ...f, linger: false }} />)).toContain("enable-linger");
    expect(renderToStaticMarkup(<Facts f={{ ...f, linger: null }} />)).not.toContain("로그아웃");
  });
  it("양식: 비밀번호 칸이 없다. 이미 넣은 Host 는 고를 수 없고, 경유는 나 자신과 ssh 설정 기기를 뺀다", () => {
    const all = [self, m(), m({ id: B, name: "다른 것" }), m({ id: "m_cccccccccc", name: "설정 것", auth: { kind: "config", alias: "z" } })];
    const h = renderToStaticMarkup(<MachineFormView machine={all[1]!} all={all} sources={none} onSaved={noop} onError={noop} />);
    expect(h).not.toMatch(/type="password"|비밀번호/);
    expect(h).toContain(">다른 것</option>");
    expect(h).not.toMatch(/>(설정 것|빌드 서버|home)<\/option>/);
    const n = renderToStaticMarkup(<MachineFormView machine={null} all={all} sources={{ ...none, config: [{ alias: "free", address: "a", port: 22, user: "", jump: null, taken: false }, { alias: "used", address: "b", port: 22, user: "", jump: null, taken: true }] }} onSaved={noop} onError={noop} />);
    expect(n).toContain("free");
    expect(n).not.toContain("used");
  });
  it("양식의 차례: 이름 → 주소·포트 → 계정 → 들어가는 방법 → 열쇠 → 묶음 → 경유 → 연결해 보기. ssh 설정이면 주소·계정은 보이기만", () => {
    const all = [self, m({ id: B, name: "다른 것" })];
    const src = { ...none, keys: [{ path: "~/.ssh/k", type: "ed25519" }], config: [{ alias: "z", address: "z.example.com", port: 22, user: "dev", jump: null, taken: false }] };
    const h = renderToStaticMarkup(<MachineFormView machine={null} all={all} sources={src} onSaved={noop} onError={noop} />);
    const at = ["이름", "주소", "포트", "계정", "들어가는 방법", "열쇠", "묶음", "경유"].map((w) => h.indexOf(`>${w}</`));
    expect(at.every((x) => x > 0)).toBe(true);
    expect([...at, h.indexOf('type="submit"')]).toEqual([...at, h.indexOf('type="submit"')].sort((a, b) => a - b));
    const c = renderToStaticMarkup(<MachineFormView machine={m({ auth: { kind: "config", alias: "z" } })} all={all} sources={src} onSaved={noop} onError={noop} />);
    expect(c.match(/<input[^>]*disabled=""/g)).toHaveLength(3);
  });
});

describe("기기 — 설치", () => {
  const plan: InstallPlan = { version: "abcdef012345", current: null, items: [{ what: "program", where: ["~/.otto-remote/abcdef012345/"] }, { what: "hooks", where: ["~/.claude/settings.json"] }], blocks: [], takeover: false, live: 0, after: ["cli_none"] };
  const print = [{ type: "ssh-ed25519", sha256: "SHA256:x" }];
  const sec = (x: Partial<MachineView>, installer = true) => renderToStaticMarkup(<InstallSection m={m({ fingerprints: print, ...x })} all={[]} installer={installer} onReload={noop} onError={noop} />);
  const ask = (x: Partial<InstallPlan>, upgrade = false) => renderToStaticMarkup(<PlanAsk plan={{ ...plan, ...x }} upgrade={upgrade} onYes={noop} onNo={noop} onAgain={noop} />);

  it("까닭과 단계는 빠짐없이 글이 있다", () => {
    for (const r of INSTALL_REASONS) expect(installFailText({ kind: "install", reason: r }, []), r).not.toContain("mcI");
    for (const s of MACHINE_STEPS) expect(t(`workshop.mcIs_${s}`), s).not.toContain("mcI");
    expect(installFailText({ kind: "install", reason: "ssh", ssh: { reason: "auth_denied" } }, [])).toBe(t("workshop.mcWhy_auth_denied"));
  });
  it("허락 화면은 자리를 모두 보이고, 막혔으면 설치 단추가 없다", () => {
    const h = ask({});
    for (const w of ["~/.otto-remote/abcdef012345/", "~/.claude/settings.json", t("workshop.mcIAfter_cli_none")]) expect(h).toContain(w);
    expect(h).toMatch(/d-button[^>]*><span>설치</);
    const b = ask({ blocks: ["linger"] });
    expect(b).toContain("enable-linger");
    expect(b).not.toMatch(/<span>설치</);
    expect(ask({ takeover: true })).toContain(t("workshop.mcITake"));
    expect(ask({ live: 2 }, true)).toContain(t("workshop.mcILiveUp", { n: 2 }));
  });
  it("지문을 확인하기 전에는 설치할 수 없다. 하는 중에는 단계만 보인다", () => {
    expect(sec({ fingerprints: [] })).not.toContain("button");
    expect(sec({})).toContain("설치하기");
    const j = sec({ job: { kind: "upgrade", step: "send" } });
    expect(j).toContain("올리는 중 · 보내기");
    expect(j).not.toContain("<button");
    expect(sec({ installFail: { kind: "install", reason: "start_failed", detail: "끝 줄", left: true } })).toMatch(/끝 줄.*이어서 설치.*설치 지우기/s);
  });
  it("새 판이 있으면 올리기, 빼기는 닫힐 터미널 수를 말한다", () => {
    const installed = { host: "x", version: "v1", port: 1, at: 1 };
    expect(sec({ installed, upgrade: true })).toContain("새 판으로 올리기");
    expect(sec({ installed })).toContain("다시 설치");
    expect(renderToStaticMarkup(<RemoveAsk live={3} onYes={noop} onNo={noop} />)).toContain("터미널 3개를 닫고 모두 빼기");
    expect(renderToStaticMarkup(<RemoveAsk live={null} onYes={noop} onNo={noop} />)).toContain(t("workshop.mcILiveUnknown"));
  });
});
