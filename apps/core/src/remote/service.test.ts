import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "../apps.ts";
import { parseMachines, RemoteService, screenFrameSource, sshCommand, validTailnet } from "./service.ts";

const NET = "example-net.ts.net";
const node = (id: string, x: object = {}) => ({ HostName: id, DNSName: `${id}.${NET}.`, OS: "macOS", Online: true, UserID: 1, ...x });
const status = {
  Self: node("home-mac"),
  Peer: {
    a: node("laptop", { HostName: "My Laptop" }),
    b: node("old-mac", { Online: false }),
    c: node("phone", { OS: "iOS" }),
    d: node("friend-mac", { UserID: 2 }),
    e: node("shared", { DNSName: "shared.other-net.ts.net." }),
    f: node("bad", { DNSName: "-oProxyCommand=x." }),
  },
};
const make = (probe = async (u: string) => u.includes("laptop"), tailnet: string | null = NET) => {
  let saved: string | null = null;
  let runs = 0;
  let now = 0;
  const svc = new RemoteService({ run: async () => (runs++, status), tailnet, load: () => saved, save: (v) => void (saved = v), probe, defaultUser: "me", now: () => now });
  return { svc, runs: () => runs, tick: (ms: number) => void (now += ms) };
};

describe("원격 접속(O-115)", () => {
  it("내 맥만: 이 맥이 먼저, 꺼진 것은 뒤. 폰·남의 맥·다른 테일넷·이상한 이름은 뺀다", () => {
    expect(parseMachines(status, NET).map((m) => [m.id, m.name, m.self, m.online])).toEqual([
      ["home-mac", "home-mac", true, true],
      ["laptop", "My Laptop", false, true],
      ["old-mac", "old-mac", false, false],
    ]);
    expect(parseMachines(null, NET)).toEqual([]);
    expect(parseMachines({ Peer: {} }, NET)).toEqual([]);
  });

  it("화면 호스트가 답하는 맥만 screen. 꺼진 맥에는 묻지 않는다", async () => {
    const asked: string[] = [];
    const { svc } = make(async (u) => (asked.push(u), u.includes("laptop")));
    expect((await svc.machines()).map((m) => [m.id, m.screen, m.screenUrl])).toEqual([
      ["home-mac", false, `https://home-mac.${NET}:7443`],
      ["laptop", true, `https://laptop.${NET}:7443`],
      ["old-mac", false, `https://old-mac.${NET}:7443`],
    ]);
    expect(asked).toHaveLength(2);
  });

  it("OTTO_TAILNET 이 없으면 화면은 없고 ssh 만", async () => {
    const { svc } = make(async () => true, null);
    expect((await svc.machines()).find((m) => m.id === "laptop")).toMatchObject({ screen: false, screenUrl: null });
    expect(await svc.ssh("laptop")).toEqual({ command: expect.stringContaining(`me@laptop.${NET}`) });
  });

  it("ssh: 이 맥은 그냥 셸, 다른 맥은 exec ssh, 모르는 맥은 없음", async () => {
    const { svc } = make();
    expect(await svc.ssh("home-mac")).toEqual({ command: null });
    expect(await svc.ssh("laptop")).toEqual({ command: `exec ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -- me@laptop.${NET}` });
    expect(await svc.ssh("nope")).toBeUndefined();
    expect(await svc.ssh("friend-mac")).toBeUndefined();
  });

  it("사용자 이름: 셸 글자·옵션 꼴은 받지 않는다", async () => {
    const { svc } = make();
    expect(await svc.setUser("laptop", "dev.user")).toBe(true);
    expect((await svc.ssh("laptop"))!.command).toContain("dev.user@laptop");
    for (const bad of ["", "-oProxyCommand=x", "a b", "a;id", "$(id)", "a@b", "a\nb"]) expect(await svc.setUser("laptop", bad), bad).toBe(false);
    expect(await svc.setUser("nope", "me")).toBe(false);
    expect(() => sshCommand("a;b", `x.${NET}`)).toThrow();
    expect(() => sshCommand("a", "x;y")).toThrow();
  });

  it("상태는 10초 동안 다시 읽지 않는다", async () => {
    const { svc, runs, tick } = make();
    await svc.machines();
    await svc.machines();
    expect(runs()).toBe(1);
    tick(10_001);
    await svc.machines();
    expect(runs()).toBe(2);
  });

  it("CSP: 내 테일넷의 7443 만 틀에. 이상한 이름이면 아무것도 더하지 않는다", () => {
    const csp = contentSecurityPolicy([], screenFrameSource(validTailnet(NET)));
    expect(csp).toContain(`frame-src 'self' https://www.youtube-nocookie.com https://*.${NET}:7443;`);
    expect(csp).toContain("connect-src 'self';");
    for (const bad of [undefined, "", "ts.net", "evil.com", "a.ts.net; script-src *", "*.ts.net"]) expect(screenFrameSource(validTailnet(bad)), String(bad)).toEqual([]);
  });
});
