// 나날로그 → OTTO 바꾸기 순수 함수 시험(U47). 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import { textBlock, type Block } from "../nanalog-read/doc/blocks.ts";
import { monthlyBalances, parseAccounts, parseTransactions, worthSeries } from "../nanalog-read/ledger/ledger.ts";
import { accountBalances, splitBySign } from "../../../apps/web/src/records/ledger/ledger-model.ts";
import { blocksToMarkdown, extIdOf, ledgerOf, parseWeightBody, weightNote } from "./convert.ts";

describe("parseWeightBody — 웨이트 본문 → 세트", () => {
  it("'스쿼트 60kg 5회 3세트' 는 같은 세트 3개", () => {
    const r = parseWeightBody(["스쿼트 60kg 5회 3세트"]);
    expect(r.sets).toEqual([1, 2, 3].map(() => ({ exercise: "스쿼트", weightKg: 60, reps: 5 })));
    expect(r.unread).toEqual([]);
  });

  it("곱하기 꼴·글머리·쉼표로 이은 조각·맨몸(무게 없음)", () => {
    const r = parseWeightBody(["- 벤치프레스 50x8x2", "1. 데드리프트 100kg 5회, 110kg 3회", "턱걸이 8회 2세트", "레그프레스: 120.5kg × 10"]);
    expect(r.unread).toEqual([]);
    expect(r.sets).toEqual([
      { exercise: "벤치프레스", weightKg: 50, reps: 8 },
      { exercise: "벤치프레스", weightKg: 50, reps: 8 },
      { exercise: "데드리프트", weightKg: 100, reps: 5 },
      { exercise: "데드리프트", weightKg: 110, reps: 3 },
      { exercise: "턱걸이", weightKg: null, reps: 8 },
      { exercise: "턱걸이", weightKg: null, reps: 8 },
      { exercise: "레그프레스", weightKg: 120.5, reps: 10 },
    ]);
  });

  it("숫자 뒤 남은 글은 세트 메모로", () => {
    expect(parseWeightBody(["런지 20kg 12회 (천천히)"]).sets).toEqual([{ exercise: "런지", weightKg: 20, reps: 12, note: "천천히" }]);
  });

  it("못 읽는 줄 — 숫자 없음·종목 없음·단위 없는 숫자·무게도 횟수도 없음 — 은 그대로 돌려준다(빈 줄은 셈하지 않음)", () => {
    const lines = ["하체 day", "60kg 5회", "스쿼트 60 5", "플랭크 3세트", "", "오늘은 30분 걸음"];
    const r = parseWeightBody(lines);
    expect(r.sets).toEqual([]);
    expect(r.unread).toEqual(["하체 day", "60kg 5회", "스쿼트 60 5", "플랭크 3세트", "오늘은 30분 걸음"]);
  });

  it("한 줄의 조각 하나라도 못 읽으면 그 줄 전체를 못 읽은 것으로(반만 넣지 않음)", () => {
    const r = parseWeightBody(["스쿼트 60kg 5회, 그리고 스트레칭"]);
    expect(r.sets).toEqual([]);
    expect(r.unread).toHaveLength(1);
  });

  it("weightNote: 비고 + 못 읽은 줄, 둘 다 없으면 null", () => {
    expect(weightNote("", [])).toBeNull();
    expect(weightNote("무릎", [])).toBe("무릎");
    expect(weightNote("", ["하체 day"])).toBe("본문에서 세트로 못 읽은 줄:\n하체 day");
  });
});

describe("blocksToMarkdown", () => {
  it("제목·글머리·링크·문단 안 줄바꿈·빈 문단", () => {
    const blocks: Block[] = [
      textBlock("제목", "TITLE"),
      textBlock(""),
      textBlock("첫 줄\n둘째 줄"),
      textBlock("하나", "NORMAL_TEXT", true),
      textBlock("둘", "NORMAL_TEXT", true),
      { kind: "text", text: "가짜 링크", style: "NORMAL_TEXT", bullet: false, link: "https://example.invalid/a" },
    ];
    expect(blocksToMarkdown(blocks)).toBe("# 제목\n\n첫 줄\n둘째 줄\n\n- 하나\n- 둘\n\n[가짜 링크](https://example.invalid/a)");
  });

  it("사진은 drive: 자리, 표는 마크다운 표, 그 밖 잠긴 블록은 보이는 글이나 주석", () => {
    const blocks: Block[] = [
      { kind: "image", objectId: "kix.1", uri: "", file: "fakeFile0000000000001" },
      { kind: "image", objectId: "kix.2", uri: "" },
      { kind: "locked", sig: `t${JSON.stringify(["종목 | 무게", "스쿼트 | 60"])}`, label: "표" },
      { kind: "locked", sig: "tableOfContents@3", label: "목차" },
    ];
    expect(blocksToMarkdown(blocks)).toBe(
      "![사진](drive:fakeFile0000000000001)\n\n<!-- 사진(드라이브 파일을 몰라 옮기지 못함) -->\n\n| 종목 | 무게 |\n| --- | --- |\n| 스쿼트 | 60 |\n\n<!-- 목차 -->",
    );
  });
});

describe("ledgerOf — 복식 → 단식", () => {
  const accounts = parseAccounts([
    ["현금", "자산"],
    ["신용카드", "부채"],
    ["식비", "비용"],
    ["월급", "수입"],
    ["기초 잔액", "자본"],
  ]);
  const tx = (to: string, from: string, amount: number | string = 1000) => parseTransactions([[46000, "가짜", amount, to, from, "", "id"]], accounts)[0]!;

  it("지출·수입·이체(자산 사이·자본·비용 환불)", () => {
    const kind = (to: string, from: string) => {
      const r = ledgerOf(tx(to, from), accounts);
      return "input" in r ? [r.input.kind, r.input.category, r.input.method] : r.skip;
    };
    expect(kind("식비", "현금")).toEqual(["expense", "식비", "현금"]);
    expect(kind("현금", "월급")).toEqual(["income", "월급", "현금"]);
    expect(kind("신용카드", "현금")).toEqual(["transfer", "신용카드", "현금"]);
    expect(kind("현금", "기초 잔액")).toEqual(["transfer", "현금", "기초 잔액"]);
    expect(kind("현금", "식비")).toEqual(["transfer", "현금", "식비"]);
  });

  it("바꾼 줄로 센 계정 잔액(웹 가계부 자산 탭, G1-3)이 원래 복식 계정 잔액과 같다(부채는 부호만 반대 — 갚을 돈이 −)", () => {
    // 기초 잔액(자본) → 현금, 월급 → 현금, 식비 ← 현금·신용카드, 카드값 현금 → 신용카드, 식비 환불 → 현금, 현금 → 통장
    const all = [...accounts, ...parseAccounts([["통장", "자산"]])];
    const txs = parseTransactions(
      [
        [46000, "가짜 시작", 500_000, "현금", "기초 잔액", "", "t1"],
        [46001, "가짜 월급", 2_000_000, "현금", "월급", "", "t2"],
        [46002, "가짜 점심", 12_000, "식비", "현금", "", "t3"],
        [46003, "가짜 저녁", 30_000, "식비", "신용카드", "", "t4"],
        [46040, "가짜 카드값", 20_000, "신용카드", "현금", "", "t5"],
        [46041, "가짜 환불", 5_000, "현금", "식비", "", "t6"],
        [46070, "가짜 저축", 300_000, "통장", "현금", "", "t7"],
      ],
      all,
    );
    const rows = txs.map((t, i) => {
      const r = ledgerOf(t, all);
      if (!("input" in r)) throw new Error(r.skip);
      return { id: String(i + 1), values: { ...r.input }, problems: [], sourceLineId: null, createdAt: null, updatedAt: null };
    });
    const mine = Object.fromEntries(accountBalances(rows));
    const mb = monthlyBalances(txs, all, "2026-12");
    const sheet = Object.fromEntries([...mb.byAccount].map(([n, vs]) => [n, (vs.at(-1) ?? 0) * (all.find((a) => a.name === n)?.type === "부채" ? -1 : 1)]));
    expect(sheet).toEqual({ 현금: 2_173_000, 통장: 300_000, 신용카드: -10_000 });
    expect(mine).toEqual(sheet);
    // 순자산도 원래(자산 − 부채)와 같다 — 기초 잔액(자본)·식비(환불 이체)는 계정으로 세지 않음
    const w = worthSeries(mb, all).at(-1)!;
    expect(splitBySign(accountBalances(rows)).net).toBe(w.net);
  });

  it("계정 탭에 없는 이름은 넣되 확인으로, 금액 0·글자는 건너뜀", () => {
    const r = ledgerOf(tx("간식", "현금"), accounts);
    expect("input" in r && r.input.kind).toBe("transfer");
    expect("input" in r && r.warn).toEqual(["계정 탭에 없는 이름 「간식」"]);
    expect(ledgerOf(tx("식비", "현금", 0), accounts)).toEqual({ skip: "금액이 없거나 0 이하" });
    expect(ledgerOf(tx("식비", "현금", "많이"), accounts)).toEqual({ skip: "금액이 없거나 0 이하" });
  });
});

describe("extIdOf", () => {
  it("ID 가 있으면 nanalog:<범위>:<ID>, 없거나 겹치면 값 해시(값이 같으면 같은 열쇠)", () => {
    expect(extIdOf("diary", { id: "abc", values: {}, problems: [] })).toBe("nanalog:diary:abc");
    const a = extIdOf("diary", { id: "", values: { title: "x" }, problems: [] });
    expect(a).toMatch(/^nanalog:diary:h:[0-9a-f]{16}$/);
    expect(extIdOf("diary", { id: "", values: { title: "x" }, problems: [] })).toBe(a);
    expect(extIdOf("diary", { id: "", values: { title: "y" }, problems: [] })).not.toBe(a);
    expect(extIdOf("diary", { id: "abc", values: { t: 1 }, problems: ["ID 가 다른 줄과 겹쳐요"] })).toMatch(/^nanalog:diary:abc:h:[0-9a-f]{16}$/);
  });
});
