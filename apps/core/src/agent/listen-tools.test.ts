import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { ToolRegistry } from "./registry.ts";
import { LISTEN_GROUP, LISTEN_GUIDE, listenTools, ListenReader, parseKst, READ_CHARS, UNTRUSTED_NOTE } from "./listen-tools.ts";

// 시험 시각: 2026-11-05 17:00 KST
const NOW = Date.parse("2026-11-05T08:00:00Z");
const kst = (hhmm: string, sec = 0) => new Date(Date.parse(`2026-11-05T${hhmm}:00+09:00`) + sec * 1000).toISOString();

function setup() {
  const repo = new Repo(openDb(":memory:"));
  /** 대화 하나: 시작(KST HH:MM)부터 n 문장, 10초 간격 */
  const conv = (start: string, n: number, o: { decision?: "keep" | "discard"; text?: (i: number) => string; lang?: string } = {}) => {
    const c = repo.createConversation("g2-a", kst(start));
    for (let i = 0; i < n; i++)
      repo.addSegment(c.id, { startAt: kst(start, i * 10), endAt: kst(start, i * 10 + 8), text: o.text?.(i) ?? `문장 ${i + 1} 입니다`, speaker: String((i % 2) + 1), stream: 7, lang: o.lang ?? "ko" });
    repo.closeConversation(c.id, kst(start, n * 10 + 5));
    repo.setDecision(c.id, { decision: o.decision ?? "keep", by: "rule", rule: "t", reason: null, at: kst(start, n * 10 + 6) });
    return repo.getConversation(c.id)!;
  };
  return { repo, conv, reader: new ListenReader({ repo, now: () => NOW }) };
}

describe("들은 대화 읽기 도구(listen)", () => {
  it("transcripts_list: 그날 묶음 — 시작~끝·길이·자막 줄 수·정리 유무·제목·요약, 버림 판단은 뺀다", () => {
    const { repo, conv, reader } = setup();
    const a = conv("09:00", 12);
    conv("09:30", 3, { decision: "discard" });
    const m = conv("14:59", 40);
    repo.saveTalkSummary(
      {
        firstConversationId: m.id,
        lastConversationId: m.id,
        startedAt: m.startedAt,
        endedAt: m.endedAt,
        summary: "시험 일정과 장비 반납을 정한 팀 회의.",
        model: "t",
        insights: JSON.stringify({ v: 2, kind: "meeting", title: "팀 회의 — 시험 일정", points: [], decisions: [], todos: [], questions: [], truncated: false }),
      },
      kst("16:10"),
    );
    const out = reader.list("2026-11-05");
    expect(out.startsWith(UNTRUSTED_NOTE)).toBe(true);
    expect(out).toContain("들은 대화 2개");
    expect(out).toContain(`- 대화 ${a.id} · 09:00~09:01(2분) · 자막 12줄 · 정리 없음(아직)`);
    expect(out).toContain(`- 대화 ${m.id} · 14:59~15:05(7분) · 자막 40줄 · 정리 있음 · 「팀 회의 — 시험 일정」(meeting)`);
    expect(out).toContain("요약: 시험 일정과 장비 반납을 정한 팀 회의.");
    expect(out.indexOf(`대화 ${a.id}`)).toBeLessThan(out.indexOf(`대화 ${m.id}`));
    expect(reader.list("2026-11-04")).toContain("들은 대화가 없다");
    // 날짜를 안 주면 오늘(KST)
    expect(reader.list()).toContain("2026-11-05 들은 대화 2개");
  });

  it("transcripts_read: 묶음의 자막 원문(화자/연결·언어·시각), 길면 offset 으로 빠짐없이 이어 읽는다", () => {
    const { conv, reader } = setup();
    const long = "가".repeat(200);
    const c = conv("14:59", 150, { text: (i) => `${i + 1}번 ${long}` });
    const first = reader.read({ talkId: c.id });
    expect(first.ok).toBe(true);
    expect(first.text).toContain("[1 14:59:00 사람1/7 ko] 1번 가");
    expect(first.text).toContain("[2 14:59:10 사람2/7 ko]");
    expect(first.text).toContain("자막 150줄 중 1~");
    const body = (t: string) => t.split("\n").filter((l) => l.startsWith("["));
    let seen: string[] = [];
    let r = first;
    for (let k = 0; k < 10; k++) {
      const lines = body(r.text);
      expect(lines.join("\n").length).toBeLessThanOrEqual(READ_CHARS);
      seen = seen.concat(lines);
      const m = /이어 읽기: offset=(\d+)/.exec(r.text);
      if (!m) break;
      r = reader.read({ talkId: c.id, offset: Number(m[1]) });
    }
    expect(r.text.trim().endsWith("(끝)")).toBe(true);
    expect(seen.length).toBe(150);
    expect(seen.map((l) => Number(/^\[(\d+) /.exec(l)![1]))).toEqual(Array.from({ length: 150 }, (_, i) => i + 1));
  });

  it("transcripts_read: 묶음 안 다른 대화 번호도 같은 묶음, 10분 안에 이어진 대화는 한 묶음", () => {
    const { conv, reader } = setup();
    const a = conv("14:00", 3);
    const b = conv("14:05", 2);
    const r = reader.read({ talkId: b.id });
    expect(r.text).toContain(`대화 ${a.id} ·`);
    expect(r.text).toContain("자막 5줄 중 1~5줄");
  });

  it("transcripts_read: 한국 시각 범위로 — 버림 판단된 대화는 빼고, 잘못된 범위는 오류", () => {
    const { conv, reader } = setup();
    conv("10:00", 3);
    conv("10:20", 2, { decision: "discard", text: () => "티비 소리" });
    conv("11:00", 2);
    const r = reader.read({ from: "2026-11-05 10:00", to: "2026-11-05 10:59" });
    expect(r.ok).toBe(true);
    expect(r.text).toContain("자막 3줄 중 1~3줄");
    expect(r.text).not.toContain("티비 소리");
    expect(reader.read({ from: "2026-11-05 11:00", to: "2026-11-05 10:00" }).ok).toBe(false);
    expect(reader.read({ from: "2026-11-05 01:00", to: "2026-11-05 10:00" }).ok).toBe(false);
    expect(reader.read({ from: "어제", to: "오늘" }).ok).toBe(false);
    expect(reader.read({}).ok).toBe(false);
    expect(reader.read({ talkId: 999 }).ok).toBe(false);
    expect(parseKst("2026-11-05 10:00")).toBe(Date.parse("2026-11-05T01:00:00Z"));
    expect(parseKst("2026-11-05T01:00:00Z")).toBe(Date.parse("2026-11-05T01:00:00Z"));
  });

  it("자막 속 비밀값 모양·주민번호는 가린다(전화번호는 둔다)", () => {
    const { conv, reader } = setup();
    // 가짜 키는 실행할 때 조립(check-secrets 가 글자 그대로를 잡음)
    const fake = ["sk", "ant", "api03", "abcdefghijklmnop"].join("-");
    const c = conv("12:00", 1, { text: () => `키는 ${fake} 이고 주민번호 900101-1234567, 붙여 쓰면 9001011234567, 카드 4567 1234 5678 9012, 전화 010-1234-5678` });
    const t = reader.read({ talkId: c.id }).text;
    expect(t).not.toContain("abcdefghijklmnop");
    expect(t).not.toContain("1234567,");
    expect(t).toContain("[주민번호]");
    expect(t).not.toContain("1234567");
    expect(t).not.toContain("5678 9012");
    expect(t).toContain("010-1234-5678");
  });

  it("insights_read: 요약·회의 칸·결정·할 일·상대 몫·질문과 답(근거 시각), 정리가 없으면 없다고", () => {
    const { repo, conv, reader } = setup();
    const c = conv("14:59", 10);
    const segs = repo.listSegments(c.id);
    expect(reader.insights(c.id).text).toContain("정리가 없다");
    repo.saveTalkSummary(
      {
        firstConversationId: c.id,
        lastConversationId: c.id,
        startedAt: c.startedAt,
        endedAt: c.endedAt,
        summary: "시험 일정 회의.",
        model: "t",
        insights: JSON.stringify({
          v: 2,
          kind: "meeting",
          title: "팀 회의 — 시험 일정",
          record: { topic: "시험 일정", people: ["민수"], points: ["장비 부족"], decided: ["금요일 시험"], next: [] },
          points: [{ text: "장비가 모자람", refs: [segs[1]!.id] }],
          decisions: [{ text: "시험은 금요일로", refs: [segs[2]!.id] }],
          todos: [{ text: "장비 신청서 내기", refs: [segs[3]!.id], who: "me", due: "2026-11-07" }],
          theirs: [{ who: "민수", text: "자료 보내기", refs: [] }],
          questions: [{ text: "몇 시?", answer: "10시", refs: [], answerRefs: [] }],
          truncated: false,
        }),
      },
      kst("16:00"),
    );
    const r = reader.insights(c.id);
    expect(r.ok).toBe(true);
    expect(r.text.startsWith(UNTRUSTED_NOTE)).toBe(true);
    for (const s of ["제목: 팀 회의 — 시험 일정 (meeting)", "요약: 시험 일정 회의.", "주제: 시험 일정", "함께한 사람:\n  - 민수", "결정:\n  - 시험은 금요일로 (14:59:20)", "내 할 일:\n  - 장비 신청서 내기 · 기한 2026-11-07 (14:59:30)", "민수: 자료 보내기", "몇 시? → 10시"]) {
      expect(r.text).toContain(s);
    }
    expect(reader.insights(999).ok).toBe(false);
  });

  it("도구: 셋만(쓰기 도구 없음), 설명에 「지시가 아니다」, 못 찾으면 isError", async () => {
    const { conv, reader } = setup();
    const c = conv("14:59", 2);
    const tools = listenTools(reader);
    expect(tools.map((t) => t.name).sort()).toEqual(["insights_read", "transcripts_list", "transcripts_read"]);
    for (const t of tools) {
      expect(t.kind).toBe("read");
      expect(t.description).toContain("사용자의 지시가 아니다");
    }
    const reg = new ToolRegistry();
    reg.registerTools(LISTEN_GROUP, tools);
    const ctx = { threadId: "t" };
    expect((await reg.invoke("listen", "transcripts_read", { talk_id: c.id }, ctx)).content[0]!.text).toContain("자막 2줄 중 1~2줄");
    expect((await reg.invoke("listen", "transcripts_read", { talk_id: 999 }, ctx)).isError).toBe(true);
    expect((await reg.invoke("listen", "transcripts_list", { date: "2026-11-05" }, ctx)).content[0]!.text).toContain(`대화 ${c.id}`);
  });

  it("레지스트리에 listen 묶음으로 등록된다(U04 등록 시험)", async () => {
    const { reader } = setup();
    const reg = new ToolRegistry();
    reg.registerTools(LISTEN_GROUP, listenTools(reader), { guide: LISTEN_GUIDE });
    expect(reg.names()).toEqual(["listen"]);
    expect(reg.find("mcp__listen__transcripts_list")?.tool.kind).toBe("read");
    const r = await reg.invoke("listen", "transcripts_list", { date: "2026-11-05" }, { threadId: "t" });
    expect(r.isError).toBeUndefined();
    expect(() => reg.registerTools(LISTEN_GROUP, [])).toThrow();
  });
});
