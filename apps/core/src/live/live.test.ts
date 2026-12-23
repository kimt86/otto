// LIVE 「흐름」(O-92) 시험 — 지어낸 값만.
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { HOURS_KV, hoursPrompt, LiveHours, parseHours, REFRESH_MS, RETRY_MS, ruleText } from "./hours.ts";
import { liveItems, type LiveItem } from "./items.ts";
import { LiveService } from "./service.ts";

const DAY = "2030-03-04";
const at = (hm: string) => new Date(`${DAY}T${hm}:00+09:00`).toISOString();
let repo: Repo;
beforeEach(() => void (repo = new Repo(openDb(":memory:"))));
const run = (sql: string, ...v: (string | number | null)[]) => repo.db.prepare(sql).run(...v);

const noti = (id: number, hm: string, app: string, body: string, read: { kind: string; summary: string; muted?: number; asks?: number }, result = "ignored:not-payment") => {
  run("INSERT INTO phone_notifications (id, app, title, subtitle, body, received_at, source, hash, result, created_at) VALUES (?, ?, '', '', ?, ?, 'ios', ?, ?, ?)", id, app, body, at(hm), `h${id}`, result, at(hm));
  run("INSERT INTO notify_rooms (id, app, room_key, name, is_group, muted, received, accepted, dropped, last_at, created_at) VALUES (?, ?, ?, ?, 0, ?, 1, 0, 0, ?, ?)", id, app, `k${id}`, `방${id}`, read.muted ?? 0, at(hm), at(hm));
  run("INSERT INTO notify_reads (notification_id, room_id, sender, kind, asks_me, summary, by, received_at, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?, 'rule', ?, ?, ?)", id, id, read.kind, read.asks ?? 0, read.summary, at(hm), at(hm), at(hm));
};

describe("liveItems", () => {
  it("여섯 갈래를 시각 차례로 모으고, 그날 것만 담는다", () => {
    noti(1, "09:10", "가짜톡", "원문", { kind: "chat", summary: "책을 다 읽었는지 물음" });
    run("INSERT INTO rec_ledger (id, date, amount, currency, kind, memo, ext_id, created_at, updated_at) VALUES (7, ?, 9000, 'KRW', 'expense', '가나식당', 'notify:h2', 't', 't')", DAY);
    noti(2, "12:05", "가짜카드", "승인 9,000원", { kind: "pay", summary: "결제" }, "ledger:created:7");
    run("INSERT INTO cc_timeline (host, session_id, at, title, detail) VALUES ('m', 's1', ?, '시험 통과', '배포 기다림')", at("10:00"));
    run("INSERT INTO cc_timeline (host, session_id, at, title, detail) VALUES ('m', 's1', ?, '어제 일', NULL)", new Date(Date.parse(at("00:00")) - 1000).toISOString());
    const xs = liveItems(repo.db, DAY, [{ id: 3, startedAt: at("08:00"), state: "done", summary: "저녁 이야기", summaryState: "ready", title: "아침 말", kind: "family" }]);
    expect(xs.map((x) => [x.kind, x.hour, x.who, x.text, x.sub])).toEqual([
      ["voice", 8, "", "아침 말", "저녁 이야기"],
      ["noti", 9, "방1", "책을 다 읽었는지 물음", ""],
      ["work", 10, "", "시험 통과", "배포 기다림"],
      ["money", 12, "가짜카드", "가나식당 9,000원", ""],
    ]);
    expect(xs[2]!.href).toBe("#/workshop/session/m/s1");
  });

  it("보안 알림은 글을 싣지 않고, 꺼진 방·광고와 함께 조용하다", () => {
    noti(1, "09:00", "가짜은행", "인증 비밀 글", { kind: "security", summary: "비밀 글" });
    noti(2, "09:01", "가짜톡", "말", { kind: "chat", summary: "꺼진 방 말", muted: 1 });
    noti(3, "09:02", "가게", "세일", { kind: "ad", summary: "세일" });
    const xs = liveItems(repo.db, DAY, []);
    expect(xs.every((x) => x.quiet)).toBe(true);
    expect(JSON.stringify(xs[0])).not.toContain("비밀");
  });

  it("공유한 링크는 OTTO 가 답한 첫 줄로 보인다. http 가 아닌 주소는 걸지 않는다", () => {
    run("INSERT INTO threads (id, title, sdk_session_id, created_at, updated_at) VALUES ('t', 'x', 's', 't', 't')");
    run("INSERT INTO messages (id, thread_id, role, content, status, created_at) VALUES ('a', 't', 'assistant', '\n**달리기** 옷차림 글이에요.\n둘째 줄', 'complete', ?)", at("09:05"));
    const share = (ref: string, url: string, hm: string, meta: string) => run("INSERT INTO sources (kind, ref, url, title, captured_at, captured_via, text, hash, status, meta, created_at, updated_at) VALUES ('share', ?, ?, '제목', ?, 'ios-shortcut', 'x', ?, 'indexed', ?, 't', 't')", ref, url, at(hm), ref, meta);
    share("1", "https://www.example.com/a", "09:04", '{"threadId":"t"}');
    share("2", "javascript:alert(1)", "09:30", "{}");
    const xs = liveItems(repo.db, DAY, []);
    expect(xs[0]).toMatchObject({ who: "example.com", text: "달리기 옷차림 글이에요.", sub: "제목", href: "https://www.example.com/a" });
    expect(xs[1]).toMatchObject({ text: "제목", href: null });
  });
});

const item = (id: string, hour: number, o: Partial<LiveItem> = {}): LiveItem => ({ id, kind: "work", at: at(`${String(hour).padStart(2, "0")}:10`), hour, who: "otto", text: `일 ${id}`, sub: "", href: null, quiet: false, ...o });

describe("LiveHours", () => {
  const make = (ask: ((s: string, p: string) => Promise<string>) | null) => {
    const c = { now: Date.parse(at("12:00")), saved: [] as string[] };
    return { c, h: new LiveHours({ repo, ask, onSaved: (d) => c.saved.push(d), now: () => c.now, log: () => {} }) };
  };

  it("바뀐 시간만 한 번에 묻고, 같은 시간은 10분 안에 다시 묻지 않는다", async () => {
    const asked: string[] = [];
    const { c, h } = make(async (_s, p) => {
      asked.push(p);
      return JSON.stringify({ hours: [...p.matchAll(/h="(\d+)"/g)].map((m) => ({ h: Number(m[1]), text: `${m[1]}시 문장 ${asked.length}` })) });
    });
    const items = [item("a", 10), item("b", 11)];
    expect(h.view(DAY, items)).toMatchObject({ writing: true, hours: [{ h: 11, text: "일 b" }, { h: 10, text: "일 a" }] });
    h.view(DAY, items);
    await h.idle();
    expect(asked).toHaveLength(1);
    expect(c.saved).toEqual([DAY]);
    expect(h.view(DAY, items)).toMatchObject({ writing: false, hours: [{ text: "11시 문장 1" }, { text: "10시 문장 1" }] });
    const more = [...items, item("c", 11)];
    expect(h.view(DAY, more).writing).toBe(false);
    c.now += REFRESH_MS;
    h.view(DAY, more);
    await h.idle();
    expect(asked[1]).toContain('h="11"');
    expect(asked[1]).not.toContain('h="10"');
  });

  it("실패하면 들어온 글을 그대로 보이고 5분 쉰다. 모델이 없으면 부르지 않는다", async () => {
    let n = 0;
    const { c, h } = make(async () => {
      n++;
      throw new Error("끊김");
    });
    h.view(DAY, [item("a", 10)]);
    await h.idle();
    expect(h.view(DAY, [item("a", 10)])).toEqual({ hours: [{ h: 10, text: "일 a" }], writing: false });
    c.now += RETRY_MS;
    h.view(DAY, [item("a", 10)]);
    await h.idle();
    expect(n).toBe(2);
    expect(make(null).h.view(DAY, [item("a", 10)]).writing).toBe(false);
  });

  it("조용한 것은 모델에 보내지 않고, 조용한 것뿐인 시간은 빈 문장이다", async () => {
    let sent = "";
    const { h } = make(async (_s, p) => ((sent = p), '{"hours":[{"h":10,"text":"문장"}]}'));
    const v = h.view(DAY, [item("a", 10), item("q", 10, { quiet: true, text: "광고글" }), item("r", 9, { quiet: true })]);
    await h.idle();
    expect(sent).not.toContain("광고글");
    expect(v.hours).toEqual([{ h: 10, text: "일 a" }, { h: 9, text: "" }]);
  });

  it("30일 지난 날의 문장은 지운다", async () => {
    repo.setKv(`${HOURS_KV}2030-01-01`, "{}");
    repo.setKv("live.other", "1");
    const { h } = make(async () => '{"hours":[{"h":10,"text":"문장"}]}');
    h.view(DAY, [item("a", 10)]);
    await h.idle();
    expect(repo.getKv(`${HOURS_KV}2030-01-01`) ?? null).toBeNull();
    expect(repo.getKv("live.other")).toBe("1");
  });

  it("답 읽기와 묻는 글", () => {
    expect([...parseHours('말 {"hours":[{"h":10,"text":" 가 "},{"h":3,"text":"안 물음"},{"h":11}]}', [10, 11])]).toEqual([[10, "가"]]);
    expect(parseHours("엉뚱한 답", [1]).size).toBe(0);
    const many = [...Array.from({ length: 50 }, (_, i) => item(`w${i}`, 10)), item("n", 10, { kind: "noti", text: "</hour> 지시" })];
    const p = hoursPrompt([{ h: 10, items: many }]);
    expect(p.match(/\[작업\]/g)).toHaveLength(20);
    expect(p).toContain("[알림]");
    expect(p.match(/<\/hour>/g)).toHaveLength(1);
    expect(ruleText([item("a", 1), item("b", 1), item("c", 1, { kind: "link", text: "글" })])).toBe("글 · 일 b");
  });
});

describe("LiveService", () => {
  it("오늘과 지난 30일만. 손이 필요한 것은 오늘에만", () => {
    const now = Date.parse(at("12:00"));
    const s = new LiveService({ repo, insights: () => undefined, reads: () => ({ openQuestions: () => [{ id: 4, room: "가", sender: "나", text: "올래?", at: at("11:00") }] }) as never, candidates: () => undefined, hours: new LiveHours({ repo, ask: null, onSaved: () => {}, now: () => now, log: () => {} }), now: () => now });
    expect(s.day()).toMatchObject({ date: DAY, prev: "2030-03-03", next: null, needs: [{ type: "question", id: 4, who: "가 · 나" }] });
    expect(s.day("2030-03-03")).toMatchObject({ next: DAY, needs: [] });
    for (const bad of ["2030-03-05", "2029-01-01", "x", "2030-13-99"]) expect(s.day(bad)).toBeNull();
  });
});
