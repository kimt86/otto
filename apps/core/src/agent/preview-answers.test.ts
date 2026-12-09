// 미리 보기 답(J1-6): 켜지는 조건 · 가짜 DB 에서 센 숫자 · 문장 단위로 흘림 · 모르는 물음은 열쇠 없는 SDK 와 같은 실패.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { chunksOf, kstDay, NOT_LOGGED_IN, normQuestion, PreviewLook, previewAnswersOn, previewQuery, previewReply } from "./preview-answers.ts";

const NOW = Date.parse("2026-12-09T03:00:00.000Z"); // 한국 12:00

function db() {
  const d = openDb(path.join(mkdtempSync(path.join(tmpdir(), "otto-preview-")), "otto.db"));
  const ins = d.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '', '')");
  ins.run("2026-12-02", 12000, "expense", "식비", "김치찌개");
  ins.run("2026-12-05", 34000, "expense", "식비", "친구랑 저녁");
  ins.run("2026-12-06", 5000, "expense", "교통", "택시");
  ins.run("2026-11-30", 9000, "expense", "식비", "지난달");
  return d;
}

async function* once(text: string): AsyncGenerator<SDKUserMessage> {
  yield { type: "user", message: { role: "user", content: `<context>지금</context>\n\n${text}` }, parent_tool_use_id: null } as SDKUserMessage;
}
async function drain(q: AsyncIterable<SDKMessage>): Promise<SDKMessage[]> {
  const out: SDKMessage[] = [];
  for await (const m of q) out.push(m);
  return out;
}

describe("미리 보기 답", () => {
  it("시험 모드·preview 폴더이고 Claude 열쇠가 없을 때만 켜진다(운영 data 폴더·열쇠 있음은 꺼짐)", () => {
    expect(previewAnswersOn({ testMode: true, dataDir: "/x/data", claudeOauthToken: undefined })).toBe(true);
    expect(previewAnswersOn({ testMode: false, dataDir: "/x/data/preview", claudeOauthToken: undefined })).toBe(true);
    expect(previewAnswersOn({ testMode: false, dataDir: "/x/data", claudeOauthToken: undefined })).toBe(false);
    expect(previewAnswersOn({ testMode: true, dataDir: "/x/preview", claudeOauthToken: "t" })).toBe(false);
  });

  it("「이번 달 식비 얼마야?」: 가짜 DB 에서 이번 달 식비를 세어 답하고, 내일 할 일 하나를 넣는다", () => {
    const look = new PreviewLook(db(), () => NOW);
    expect(normQuestion("이번 달  식비 얼마야 ?")).toBe(normQuestion("이번 달 식비 얼마야?"));
    const r = previewReply("이번 달 식비 얼마야?", look)!;
    expect(r.text).toContain("**4만 6,000원**");
    expect(r.text).toContain("2번");
    expect(r.text).toContain("친구랑 저녁 3만 4,000원");
    expect(r.text).not.toContain("\n");
    expect(r.todo).toEqual({ title: "점심 도시락 싸기", dueDate: kstDay(NOW, 1), dueTime: "08:00", when: "내일 08:00" });
    expect(previewReply("내일 날씨 어때?", look)).toBeNull();
    // 표가 없어도 지어낸 값으로 답한다
    expect(previewReply("이번 달 식비 얼마야?", new PreviewLook(null, () => NOW))!.text).toContain("21만 4,500원");
  });

  it("J5-1: 「이번 주 러닝 몇 번 했어?」「오늘 몇 km 뛰었지?」는 가짜 DB 의 달리기를 세어 답한다(쓰기 없음)", () => {
    const d = db();
    const w = d.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, created_at, updated_at) VALUES (?, ?, ?, ?, '', '')");
    w.run("2026-12-07", "run", "달리기", 5000); // 월
    w.run("2026-12-09", "run", "달리기", 6400); // 오늘(수)
    w.run("2026-12-09", "weight", "스쿼트", null);
    const look = new PreviewLook(d, () => NOW);
    const week = previewReply("이번 주 러닝 몇 번 했어?", look)!;
    expect(week.text).toContain("**2번**");
    expect(week.text).toContain("11.4km");
    expect(week.todo).toBeUndefined();
    const today = previewReply("오늘 몇 km 뛰었지?", look)!;
    expect(today.text).toContain("**6.4km**");
    expect(today.todo).toBeUndefined();
  });

  it("가짜 SDK: 답은 문장 조각으로 흘리고 쓰기를 부른 뒤 끝낸다. 모르는 물음은 「Not logged in」 API 오류 턴(is_error)", async () => {
    const look = new PreviewLook(db(), () => NOW);
    const wrote: string[] = [];
    const q = previewQuery({ reply: (x) => previewReply(x, look), write: async (question, t) => void wrote.push(`${question}→${t.title}`), pauseMs: 0 });
    const ok = await drain(q({ prompt: once("이번 달 식비 얼마야?"), options: {} }));
    const deltas = ok.filter((m) => m.type === "stream_event");
    expect(deltas.length).toBeGreaterThan(3);
    expect(ok.at(-1)).toMatchObject({ type: "result", subtype: "success" });
    expect((ok.at(-1) as { is_error?: boolean }).is_error).toBeUndefined();
    expect(wrote).toEqual(["이번 달 식비 얼마야?→점심 도시락 싸기"]);
    const bad = await drain(q({ prompt: once("내일 날씨 어때?"), options: {} }));
    expect(bad.at(-1)).toMatchObject({ type: "result", subtype: "success", is_error: true, result: NOT_LOGGED_IN });
    expect(chunksOf("하나예요. 둘이에요!\n\n셋")).toEqual(["하나예요. ", "둘이에요!\n\n", "셋"]);
  });
});
