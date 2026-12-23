// 질문 카드 재현(2026-10-23 app-w 세션 a044acfb 의 실제 AskUserQuestion — 운영 DB 사본에서 꺼냄, 비밀값 없음).
// 그날 카드는 05:49:07Z 에 만들어져 30분(relay 가 hook 을 붙잡는 시간)이 지나 06:18:37Z 에 만료됐고, 답은 07:08:17Z 에 터미널에서 왔다.
// 만료 뒤에도 세션 화면 기록은 「승인 카드에서 답할 수 있습니다」라고 했지만 카드는 어디에도 없었다 — research/2026-10-23-질문카드/메모.md
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval, AskQuestion, TranscriptItem } from "../api.ts";
import { ApprovalCard } from "../approvals.tsx";
import { ReplyBlock } from "./turn.tsx";
import { toTurns } from "./turns.ts";

const REAL = {
  "summary": "Claude Code 질문 · app-w · main: 레드팀 리뷰에서 남은 위험이 하나 있습니다. 같은 맥 계정에서 도는 에이전트가 만약 나쁜 마음을 먹으면 앱 화면(콘솔) 자체를 바꿀 수 있습니다. 그러면 '주문…",
  "detail": "호스트: macbook-pro\n세션: app-w · main (w1Q:p1)\n폴더: /Users/name/Projects/app-w\n권한 모드: auto\n도구: AskUserQuestion\n\n[남은 위험] 레드팀 리뷰에서 남은 위험이 하나 있습니다. 같은 맥 계정에서 도는 에이전트가 만약 나쁜 마음을 먹으면 앱 화면(콘솔) 자체를 바꿀 수 있습니다. 그러면 '주문 승인'처럼 보이는 Face ID로 실제로는 '주문 코드 업데이트'에 서명받을 수 있습니다. 이 위험은 지금 주문 승인에도 있습니다(화면과 다른 주문서에 서명받기, 단 계좌 20% 상한 안). 이번 장치로 피해 범위만 '주문 한 건'에서 '주문 코드 전체'로 커집니다. 화면 코드를 보호해도 휴대폰이 접속하는 경로(게이트웨이·터널)까지 막아야 해서, 제대로 고치려면 앱 서버를 에이전트가 못 건드리는 별도 맥 계정으로 옮겨야 합니다. 어떻게 할까요?\n- 지금은 감수, 별도 계정은 다음 (Recommended) — 오늘 합쳐서 앱에 반영. 현실적인 위험은 '악의'보다 '실수'이고, 실수 방어(서명·해시 대조·사후 대조·1초 창)는 갖춰짐. 위험은 문서에 명시. 별도 계정 분리(R2)는 다음 과제로 설계부터.\n- 별도 계정 분리 먼저 — 앱 서버·게이트웨이·적용기를 에이전트가 못 쓰는 별도 맥 사용자로 옮긴 뒤에 켬. 가장 안전하지만 큰 작업이고, 계정 만들기 등 터미널 작업이 몇 번 더 필요. 그동안 f2e·업데이트 장치는 대기.\n- 업데이트 승인은 터미널 유지 — 리디자인 UI만 반영하고, 주문 코드 업데이트는 지금처럼 터미널 키트로. 위험은 안 늘지만 '앱으로만' 목표는 못 이룸.",
  "payload": {
    "host": "macbook-pro",
    "reqId": "7886e7ff-8dbe-46ba-ac35-895ad051c9e1",
    "sessionId": "a044acfb-6237-4f7e-ad04-c6431dcf7f27",
    "pane": "w1Q:p1",
    "toolName": "AskUserQuestion",
    "danger": false,
    "questions": [
      {
        "question": "레드팀 리뷰에서 남은 위험이 하나 있습니다. 같은 맥 계정에서 도는 에이전트가 만약 나쁜 마음을 먹으면 앱 화면(콘솔) 자체를 바꿀 수 있습니다. 그러면 '주문 승인'처럼 보이는 Face ID로 실제로는 '주문 코드 업데이트'에 서명받을 수 있습니다. 이 위험은 지금 주문 승인에도 있습니다(화면과 다른 주문서에 서명받기, 단 계좌 20% 상한 안). 이번 장치로 피해 범위만 '주문 한 건'에서 '주문 코드 전체'로 커집니다. 화면 코드를 보호해도 휴대폰이 접속하는 경로(게이트웨이·터널)까지 막아야 해서, 제대로 고치려면 앱 서버를 에이전트가 못 건드리는 별도 맥 계정으로 옮겨야 합니다. 어떻게 할까요?",
        "header": "남은 위험",
        "options": [
          {
            "label": "지금은 감수, 별도 계정은 다음 (Recommended)",
            "description": "오늘 합쳐서 앱에 반영. 현실적인 위험은 '악의'보다 '실수'이고, 실수 방어(서명·해시 대조·사후 대조·1초 창)는 갖춰짐. 위험은 문서에 명시. 별도 계정 분리(R2)는 다음 과제로 설계부터."
          },
          {
            "label": "별도 계정 분리 먼저",
            "description": "앱 서버·게이트웨이·적용기를 에이전트가 못 쓰는 별도 맥 사용자로 옮긴 뒤에 켬. 가장 안전하지만 큰 작업이고, 계정 만들기 등 터미널 작업이 몇 번 더 필요. 그동안 f2e·업데이트 장치는 대기."
          },
          {
            "label": "업데이트 승인은 터미널 유지",
            "description": "리디자인 UI만 반영하고, 주문 코드 업데이트는 지금처럼 터미널 키트로. 위험은 안 늘지만 '앱으로만' 목표는 못 이룸."
          }
        ],
        "multiSelect": false
      }
    ]
  }
} as { summary: string; detail: string; payload: { questions: AskQuestion[] } & Record<string, unknown> };

const card: Approval = {
  id: "6c063fd9",
  source: "cc",
  threadId: null,
  // core cc/service.ts ACTION_PERMISSION 과 같은 값(운영 행 그대로)
  action: "claude_code.permission",
  summary: REAL.summary,
  detail: REAL.detail,
  status: "pending",
  decidedBy: null,
  payload: REAL.payload,
  createdAt: "2026-10-23T05:49:07.451Z",
  expiresAt: "2099-01-01T00:00:00Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
};

/** 렌더한 HTML 의 글(태그·엔티티를 걷어 낸 것) */
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");

/** 기록에 남은 질문(아직 답 없음) 한 차례 */
const askTurn = () => {
  const items: TranscriptItem[] = [
    { kind: "assistant", id: "a", at: "2026-10-23T05:48:51Z", text: "레드팀 재검증 결과입니다." },
    { kind: "tool", id: "t", at: "2026-10-23T05:49:07Z", toolUseId: "toolu_ask", name: "AskUserQuestion", summary: REAL.payload.questions[0]!.question.slice(0, 80), input: JSON.stringify({ questions: REAL.payload.questions }) },
  ];
  return toTurns(items)[0]!;
};

describe("app-w 질문 카드(2026-10-23 실제 payload)", () => {
  it("기다리는 카드(결정 브리프): 질문 글 전체와 선택지 셋(이름·설명)이 다 그려지고, 추천 표시는 딱지로 — 「추천대로 답하기」", () => {
    const text = textOf(renderToStaticMarkup(<ApprovalCard approval={card} onChange={() => {}} />));
    const q = REAL.payload.questions[0]!;
    expect(text).toContain(q.question);
    expect(q.options).toHaveLength(3);
    for (const o of q.options) {
      expect(text).toContain(o.label.replace(" (Recommended)", ""));
      expect(text).toContain(o.description);
    }
    expect(text).not.toContain("(Recommended)");
    // 추천은 그 보기 줄 오른쪽 인주 label 「추천」
    expect(renderToStaticMarkup(<ApprovalCard approval={card} onChange={() => {}} />)).toMatch(/apv-opt apv-opt--rec[^]*지금은 감수, 별도 계정은 다음[^]*t-label t-seal apv-opt__rec">추천</);
    expect(text).toContain("추천대로 답하기");
    expect(text).toContain("나중에");
  });

  it("지면이 있을 때만 기록이 「아래 지면에서 답할 수 있어요」라고 한다", () => {
    const html = renderToStaticMarkup(<ReplyBlock turn={askTurn()} last askCard />);
    expect(html).toContain("아래 지면에서 답할 수 있어요");
  });

  it("카드가 닫힌 뒤(30분 만료 등)에는 카드에서 답하라고 하지 않고 터미널을 가리킨다", () => {
    const html = renderToStaticMarkup(<ReplyBlock turn={askTurn()} last askCard={false} />);
    expect(html).not.toContain("아래 지면에서 답할 수 있어요");
    expect(html).toContain("터미널에서 답하세요");
  });
});
