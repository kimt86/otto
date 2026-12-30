import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RemoteMachine } from "../../api.ts";
import { toolById } from "../registry.ts";
import { connectedFrom, factText, machineHash, remoteKeys, toFrame, viewOfPath } from "./model.ts";
import { MachineCard, RemoteStage } from "./screen.tsx";

const URL = "https://laptop.example-net.ts.net:7443";
const m = (x: Partial<RemoteMachine> = {}): RemoteMachine => ({ id: "laptop", name: "Laptop", self: false, online: true, screen: true, screenUrl: URL, sshUser: "me", ...x });
const card = (x: Partial<RemoteMachine> = {}) => renderToStaticMarkup(<MachineCard m={m(x)} onSaved={() => {}} />);

describe("도구 「원격 접속」(O-115)", () => {
  it("TOOL 목록에 있고 주소는 #/tools/remote/<맥>/<screen|ssh>", () => {
    expect(toolById("remote")?.name).toBe("원격 접속");
    expect(machineHash("laptop", "ssh")).toBe("#/tools/remote/laptop/ssh");
    expect(viewOfPath(["laptop", "screen"])).toEqual({ id: "laptop", view: "screen" });
    for (const p of [[], ["laptop"], ["laptop", "x"]]) expect(viewOfPath(p)).toBeNull();
  });

  it("맥 판: 할 수 있는 것만 보인다", () => {
    expect(card()).toContain("화면 보기");
    expect(card()).toContain("ssh me@laptop");
    expect(card({ screen: false })).not.toContain("화면 보기");
    expect(card({ screen: false })).toContain("TailRemote 앱을 켜면");
    const off = card({ online: false, screen: false });
    expect(off).toContain("꺼져 있음");
    expect(off).not.toContain("터미널");
    expect(card({ self: true })).toContain("OTTO 가 도는 맥");
    expect(card({ self: true })).not.toContain("ssh me@");
    expect(card({ self: true })).toContain("다른 기기에서만");
    expect(card()).not.toContain("다른 기기에서만");
  });

  it("기기에 넣은 것(O-120): 계정은 「기기」에서 고치고, 막혔으면 터미널 대신 그리로 보낸다", () => {
    const id = "m_aaaaaaaaaa";
    expect(card()).toContain("#/workshop/machines/new/laptop");
    const h = card({ machineId: id });
    expect(h).toContain(`#/workshop/machines/${id}/edit`);
    expect(h).not.toMatch(/ssh me@|machines\/new/);
    const b = card({ machineId: id, blocked: true, screen: false, screenUrl: null });
    expect(b).toContain(`href="#/workshop/machines/${id}"`);
    expect(b).not.toMatch(/laptop\/ssh|TailRemote/);
  });

  it("화면: 틀은 그 맥의 주소만, 이어지기 전 단축키는 눌리지 않는다", () => {
    const h = renderToStaticMarkup(<RemoteStage m={{ ...m(), screenUrl: URL }} />);
    expect(h).toContain(`src="${URL}/"`);
    expect(h).toContain('referrerPolicy="no-referrer"');
    expect(h.match(/<button[^>]*class="rm-key"[^>]*disabled=""/g)).toHaveLength(remoteKeys().length);
  });

  it("틀의 말은 출처·창·꼴이 모두 맞을 때만 받는다", () => {
    const w = {};
    const ok = { origin: URL, source: w, data: { otto: "remote", type: "state", connected: true } };
    expect(connectedFrom(ok, w, URL)).toBe(true);
    expect(connectedFrom({ ...ok, origin: "https://evil.example" }, w, URL)).toBeNull();
    expect(connectedFrom({ ...ok, source: {} }, w, URL)).toBeNull();
    expect(connectedFrom({ ...ok, data: { type: "state", connected: true } }, w, URL)).toBeNull();
    expect(connectedFrom({ ...ok, data: null }, w, URL)).toBeNull();
    expect(connectedFrom({ ...ok, source: undefined }, undefined, URL)).toBeNull();
    expect(toFrame({ type: "keys", codes: ["MetaLeft", "Tab"] })).toEqual({ otto: "remote", type: "keys", codes: ["MetaLeft", "Tab"] });
  });

  it("사실 한 줄", () => {
    expect(factText([m(), m({ id: "b", screen: false })])).toBe("켜진 맥 2대 · 화면 볼 수 있는 맥 1대");
    expect(factText([])).toBe("이어진 맥이 없어요.");
  });
});
