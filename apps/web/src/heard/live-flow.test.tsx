// LIVE 「흐름」 몸(O-92)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { flowHours, latestOf, type LiveDay, type LiveItem } from "./live-api.ts";
import { LiveFlow, type LiveFlowProps } from "./live-flow.tsx";
import type { SessionPick } from "../shell/recommend.ts";

const it0 = (id: string, kind: LiveItem["kind"], hour: number, o: Partial<LiveItem> = {}): LiveItem => ({ id, kind, hour, at: `2030-03-04T0${hour - 9}:10:00.000Z`, who: "", text: id, sub: "", href: null, quiet: false, ...o });
const data: LiveDay = {
  date: "2030-03-04",
  prev: "2030-03-03",
  next: null,
  writing: false,
  items: [it0("알림글", "noti", 10, { who: "가방" }), it0("광고글", "noti", 11, { quiet: true }), it0("커밋함", "work", 11, { who: "otto", href: "#/workshop/session/m/s" }), it0("옷차림", "link", 11, { href: "https://example.com/a" })],
  hours: [{ h: 11, text: "열한 시 문장" }, { h: 10, text: "" }],
  needs: [{ type: "question", id: 4, at: "2030-03-04T02:00:00Z", who: "가방", text: "토요일에 와?" }, { type: "candidate", id: 9, at: "2030-03-04T01:00:00Z", who: "메일", text: "견적서 보내기" }],
};
const pick = (kind: SessionPick["kind"]): SessionPick => ({ key: kind, href: "#/workshop/session/m/x", title: "세션이름", kind, project: "", when: "3분", doing: "화면 고치는 중" });
const no = () => {};
const props = (o: Partial<LiveFlowProps> = {}): LiveFlowProps => ({ data, failed: false, onReload: no, day: null, today: "2030-03-04", onDay: no, status: <p>상태줄</p>, running: [], asks: [], runs: [], undoBusy: null, onUndo: no, needBusy: null, need: { close: no, accept: no, drop: no }, onMics: no, onSettings: no, ...o });
const html = (o: Partial<LiveFlowProps> = {}) => renderToStaticMarkup(<LiveFlow {...props(o)} />);

describe("LIVE 흐름", () => {
  it("새 시간이 위, 묶음 안도 새 것이 위. 말 명령은 「말」에 든다", () => {
    const h = flowHours(data, [{ id: 1, createdAt: "2030-03-04T00:30:00Z", notice: "넣었어요" } as never]);
    expect(h.map((x) => [x.h, x.kinds.map((k) => `${k.kind}${k.rows.length}`)])).toEqual([[11, ["noti1", "link1", "work1"]], [10, ["noti1"]], [9, ["voice1"]]]);
  });
  it("네 칸은 가장 새것을 보이되 광고 같은 조용한 것은 건너뛴다", () => {
    expect(latestOf(data, "noti")?.id).toBe("알림글");
    const s = html();
    expect(s).toContain("상태줄");
    expect(s).toContain('href="https://example.com/a" target="_blank"');
    expect(s).not.toContain("광고글");
    expect(s).toContain("열한 시 문장");
  });
  it("도는 세션이 있으면 WORK 칸은 지금 하는 일", () => {
    const s = html({ running: [pick("running")] });
    expect(s).toContain("화면 고치는 중");
    expect(s).toContain("도는 중 1");
  });
  it("손이 필요한 것: 세션 카드가 먼저", () => {
    const s = html({ asks: [pick("question")] });
    expect([...s.matchAll(/data-need="(\w+)"/g)].map((m) => m[1])).toEqual(["question", "question", "candidate"]);
    expect(s.indexOf("세션이름")).toBeLessThan(s.indexOf("토요일에 와?"));
  });
  it("지난 날은 칸도 손이 필요한 것도 없고, 날을 바꾸는 동안 앞 날의 것을 보이지 않는다", () => {
    const s = html({ day: "2030-03-03", data: { ...data, date: "2030-03-03", next: "2030-03-04" } });
    expect(s).not.toContain("now-wells");
    expect(s).not.toContain('data-block="needs"');
    expect(s).toContain("열한 시 문장");
    expect(html({ day: "2030-03-02" })).not.toContain("열한 시 문장");
  });
});
