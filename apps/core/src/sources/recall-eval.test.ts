// 자료 찾기 시험(O-71) — 지어낸 한국어 자료 16개 · 질문 16개로 예전 LIKE · 낱말(FTS5 bigram) · 뜻(가짜 임베딩) · 하이브리드를 같은 셈(eval.ts)으로 잰다.
// 실제 자료로 잰 값은 docs/decisions.md O-71(질문 파일은 저장소 밖 — cli.ts eval). 여기 가짜 임베딩은 글자 두 개씩 해시라 뜻을 모른다:
// 이 시험은 모델 품질이 아니라 길(조사 떼기·두 글자 낱말·거르기·합치기)을 지킨다.
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { scoreModes, type EvalQuestion } from "./eval.ts";
import { Ingestor } from "./ingest.ts";
import { SourceSearch } from "./search.ts";
import { FakeEmbedder } from "./fake-embed.ts";
import { SourceStore, type SourceKind } from "./store.ts";

const DOCS: [SourceKind, string, string, string, string][] = [
  ["diary", "rec_diary:1", "치과", "2030-01-02", "바른치과에서 사랑니를 뺐다. 마취가 풀리니 욱신거렸다. 다음 예약은 2주 뒤 화요일"],
  ["diary", "rec_diary:2", "등산", "2030-01-09", "가짜산 정상까지 세 시간. 내려오는 길에 무릎이 아파서 쉬엄쉬엄"],
  ["diary", "rec_diary:3", "이사 준비", "2030-01-15", "새 집 계약서에 도장을 찍었다. 보증금은 다음 달 초에 보낸다"],
  ["memo", "rec_memo:1", "와이파이", "2030-01-03", "거실 공유기 이름은 가짜넷, 손님용은 따로 둔다"],
  ["reading", "rec_reading:1", "가짜 소설", "2030-01-05", "결말에서 주인공이 등대를 떠난다. 바다 묘사가 좋았다"],
  ["heard", "listen_conversations:1", "점심", "2030-01-06T03:00:00.000Z", "[12:00] 화자 1: 이번 주 금요일 팀 회식은 고깃집으로 하자\n[12:01] 화자 2: 예약은 내가 할게"],
  ["heard", "listen_conversations:2", "병원", "2030-01-07T01:00:00.000Z", "[10:00] 화자 1: 엄마 혈압약 처방전 다시 받아야 해\n[10:01] 화자 2: 목요일 오전에 같이 가자"],
  ["talk", "listen_talk_summaries:1", "분기 계획", "2030-01-08T05:00:00.000Z", "분기 목표를 정했다\n- 결정: 가짜 앱 출시는 3월 둘째 주\n- 할 일: 랜딩 페이지 문구"],
  ["meeting", "custom_rows:1", "주간 회의", "2030-01-10", "제목: 주간 회의\n결정사항: 서버 비용은 다음 분기에 다시 본다"],
  ["video", "video:가짜/1.md", "고래 노래", "2030-01-11", "혹등고래 수컷은 번식기에 긴 노래를 부른다. 노래는 해마다 조금씩 바뀐다"],
  ["video", "video:가짜/2.md", "커피 추출", "2030-01-12", "에스프레소는 9기압으로 25초 안팎. 원두 분쇄도가 맛을 좌우한다"],
  ["notification", "phone_notifications:1", "가짜택배", "2030-01-13T02:00:00.000Z", "가짜택배\n고객님의 상품이 오늘 14~16시 사이 배송 예정입니다"],
  ["notification", "phone_notifications:2", "가짜카드", "2030-01-14T09:00:00.000Z", "가짜카드\n가짜마트 결제 45,000원 승인"],
  ["chat", "messages:a1", "나: 여권", "2030-01-16T00:00:00.000Z", "여권 만료일이 언제였지? 올해 여름 여행 전에 갱신해야 해"],
  ["share", "share:b1", "수면 기사", "2030-01-17T00:00:00.000Z", "잠들기 전 화면 빛을 줄이면 수면의 질이 좋아진다는 연구"],
  ["diary", "rec_diary:4", "고양이", "2030-01-18", "나비가 밤새 창가에서 울었다. 사료를 바꿔 봐야겠다"],
];

const QS: EvalQuestion[] = [
  { q: "사랑니 뺀 치과가 어디였지", gold: ["rec_diary:1"] },
  { q: "치과", gold: ["rec_diary:1"] },
  { q: "무릎 아팠던 산행", gold: ["rec_diary:2"] },
  { q: "보증금 언제 보내", gold: ["rec_diary:3"] },
  { q: "손님용 와이파이", gold: ["rec_memo:1"] },
  { q: "등대 나오는 소설", gold: ["rec_reading:1"] },
  { q: "회식 장소", gold: ["listen_conversations:1"] },
  { q: "엄마 혈압약", gold: ["listen_conversations:2"] },
  { q: "앱 출시 일정", gold: ["listen_talk_summaries:1"] },
  { q: "서버 비용 결정", gold: ["custom_rows:1"] },
  { q: "고래가 노래하는 이유", gold: ["video:가짜/1.md"] },
  { q: "에스프레소 압력", gold: ["video:가짜/2.md"] },
  { q: "택배 언제 와", gold: ["phone_notifications:1"] },
  { q: "마트에서 쓴 돈", gold: ["phone_notifications:2"] },
  { q: "여권 갱신", gold: ["messages:a1"] },
  { q: "자기 전에 화면 보면", gold: ["share:b1"] },
];

describe("자료 찾기 시험(지어낸 자료)", () => {
  it("낱말·하이브리드가 예전 LIKE 보다 못하지 않고, 두 글자 낱말·조사 붙은 질문을 찾는다", async () => {
    const store = new SourceStore(openDb(":memory:"));
    for (const [kind, ref, title, at, text] of DOCS) store.put({ kind, ref, title, capturedAt: at, text });
    const e = new FakeEmbedder();
    await new Ingestor({ store, embedder: () => e, collect: false }).run();
    const r = await scoreModes(store, new SourceSearch(store, () => e), QS, ["like", "keyword", "vector", "hybrid"], 5);
    if (process.env.SOURCES_EVAL_PRINT) console.log(Object.entries(r).map(([m, x]) => `${m} recall ${x.recall.toFixed(3)} MRR ${x.mrr.toFixed(3)} 놓침 ${x.misses.join("/")}`).join("\n"));
    expect(r.keyword!.recall).toBeGreaterThanOrEqual(r.like!.recall);
    expect(r.hybrid!.recall).toBeGreaterThanOrEqual(r.keyword!.recall);
    expect(r.keyword!.recall).toBeGreaterThanOrEqual(0.9);
    expect(r.keyword!.mrr).toBeGreaterThanOrEqual(0.8);
    expect(r.hybrid!.recall).toBeGreaterThanOrEqual(0.9);
  });
});
