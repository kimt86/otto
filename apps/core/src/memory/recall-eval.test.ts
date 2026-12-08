// 회상 평가셋 첫판(docs/MEMORY-DESIGN.md §8): 실제 기록이 쌓이기 전이라 사용자 생활을 흉내 낸 사실 20개와 질문 20개.
// 찾기만 본다(모델 없이) — 맞는 사실이 위 3개 안에 드는 비율. 구조를 바꿀 때마다 돌려 회귀를 잡는다. 실제 기록이 쌓이면 실제 질문으로 바꾼다.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { FactMemory } from "./facts.ts";

const FACTS: [string, string, string][] = [
  ["person", "엄마", "엄마 생신은 11월 3일"],
  ["person", "수진", "수진은 nanalog 디자인을 맡은 동료"],
  ["plan", "nanalog", "10월 22일까지 nanalog 디자인 시안을 수진에게 보내기"],
  ["place", "치과", "다니는 치과는 서면 바른치과"],
  ["preference", "커피", "커피는 아이스 아메리카노, 시럽 없이"],
  ["thing", "정수기", "정수기 필터는 11월 15일에 바꿔야 한다"],
  ["person", "철수", "철수는 대학 동기, 다음 달 결혼"],
  ["project", "otto", "otto 는 혼자 쓰는 개인 비서 프로젝트"],
  ["plan", "회의", "매주 월요일 10시에 팀 회의"],
  ["place", "집", "부산 수영구에 산다"],
  ["thing", "차", "차는 2019년식 아이오닉"],
  ["preference", "답변", "답은 짧게, 결론부터"],
  ["event", "여행", "8월에 제주도 가족 여행을 다녀왔다"],
  ["person", "아빠", "아빠는 등산을 좋아한다"],
  ["plan", "병원", "10월 28일 오후 3시 피부과 예약"],
  ["thing", "안경", "Even G2 안경으로 상시 받아쓰기를 한다"],
  ["preference", "음식", "고수는 못 먹는다"],
  ["project", "wakka-bot", "wakka-bot 은 디스코드 봇 프로젝트"],
  ["person", "민수", "민수는 회사 팀장"],
  ["plan", "운동", "화요일·목요일 저녁에 헬스장"],
];

const QUESTIONS: [string, number][] = [
  ["엄마 생신 언제야?", 0],
  ["수진이 누구였지?", 1],
  ["시안 언제까지 보내야 해?", 2],
  ["내가 다니는 치과 어디지", 3],
  ["커피 어떻게 시켜 줄까?", 4],
  ["정수기 필터 언제 갈아?", 5],
  ["철수 결혼 언제라고 했지", 6],
  ["오토 프로젝트가 뭐였지", 7],
  ["회의 몇 시야", 8],
  ["나 어디 살아?", 9],
  ["내 차 몇 년식이야", 10],
  ["답은 어떻게 해 주면 좋아?", 11],
  ["제주도 여행 언제 갔더라", 12],
  ["아빠 선물 뭐가 좋을까 등산", 13],
  ["피부과 예약 언제야", 14],
  ["안경으로 뭐 하고 있지?", 15],
  ["고수 들어간 음식 괜찮아?", 16],
  ["wakka-bot 이 뭐였지", 17],
  ["민수가 누구야", 18],
  ["헬스장 무슨 요일에 가?", 19],
];

describe("회상 평가셋 첫판", () => {
  it("맞는 사실이 위 3개 안에 드는 비율 90% 이상", () => {
    const repo = new Repo(openDb(path.join(mkdtempSync(path.join(tmpdir(), "otto-eval-")), "otto.db")));
    const mem = new FactMemory(repo, new EventBus(repo));
    const ids = FACTS.map(([kind, subject, text]) => mem.remember({ kind, subject, text }, "otto").id);
    const misses: string[] = [];
    for (const [q, want] of QUESTIONS) {
      const top = mem.searchFacts(q, { limit: 3 }).map((h) => h.item.id);
      if (!top.includes(ids[want]!)) misses.push(q);
    }
    const rate = (QUESTIONS.length - misses.length) / QUESTIONS.length;
    console.log(`회상 평가: ${(rate * 100).toFixed(0)}% (놓침: ${misses.join(" / ") || "없음"})`);
    expect(rate).toBeGreaterThanOrEqual(0.9);
  });
});
