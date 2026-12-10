// 「사용자가 답해야 하는 것」 답하기(오른쪽 패널 현재 상태 카드): 세션 폴더 CURRENT.md 의 그 칸 항목을 Claude Code 질문처럼 띄우고,
// 고른 답을 한 번의 요청으로 세션에 보낸다(사용자가 직접 보내는 것 — 입력칸과 같은 길 /prompt, 승인 카드 없음).
import { useState } from "react";
import { api, AuthError, type AskQuestion, type CcSession } from "../api.ts";
import { QuestionForm } from "../approvals.tsx";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { sendBlock, sentPreview } from "./send-rules.ts";
import type { AskItem } from "./current-model.ts";

export const ASK_REC = "추천대로";
export const ASK_YES = "하자";
export const ASK_NO = "하지 말자";
export const ASK_LATER = "나중에";
/** 오래돼 답이 필요 없어진 질문 — 세션에 그 줄을 지우라고 보낸다(2026-10-27) */
export const ASK_DELETE = "삭제";

/** 항목 → 질문(보기: 추천이 있으면 「추천대로」, 「~할지」면 「하자·하지 말자」, 늘 「나중에」·「삭제」. 그 밖은 직접 쓰기) */
export function askQuestions(asks: AskItem[]): AskQuestion[] {
  return asks.map((a, i) => ({
    question: `${i + 1}. ${a.text}`,
    header: "",
    multiSelect: false,
    options: [
      ...(a.rec ? [{ label: ASK_REC, description: a.rec }] : []),
      ...(a.yesNo ? [{ label: ASK_YES, description: "" }, { label: ASK_NO, description: "" }] : []),
      { label: ASK_LATER, description: "이번엔 답하지 않고 그대로 둠" },
      { label: ASK_DELETE, description: "답이 필요 없어진 질문 — 문서에서 그 줄을 지움" },
    ],
  }));
}

/** 고른 답 → 세션에 보낼 글. 모두 「나중에」면 null(「삭제」만 골라도 보낸다) */
export function askReply(asks: AskItem[], answers: Record<string, string>, docName = "CURRENT.md"): string | null {
  const qs = askQuestions(asks);
  const lines: string[] = [];
  const later: number[] = [];
  const drop: number[] = [];
  qs.forEach((q, i) => {
    const a = answers[q.question]?.trim();
    if (!a || a === ASK_LATER) {
      later.push(i + 1);
      return;
    }
    if (a === ASK_DELETE) {
      drop.push(i + 1);
      return;
    }
    const rec = asks[i]!.rec;
    lines.push(`${q.question}\n   → ${a === ASK_REC && rec ? `추천대로(${rec})` : a}`);
  });
  if (!lines.length && !drop.length) return null;
  const dropLines = drop.map((n) => `${qs[n - 1]!.question}`);
  return [
    `${docName} 「사용자가 답해야 하는 것」에 답합니다.`,
    ...(lines.length ? ["", ...lines] : []),
    ...(drop.length ? ["", `지울 것(답이 필요 없어짐): ${drop.join(", ")}번 — 진행하지 말고 ${docName} 에서 그 줄만 지워 주세요.`, ...dropLines.map((l) => `   ${l}`)] : []),
    ...(later.length ? ["", `나중에 답할 것: ${later.join(", ")}번 — 그대로 두세요.`] : []),
    "",
    lines.length ? `답한 것은 반영해서 진행하고, ${docName} 의 그 줄도 고쳐 주세요.` : `${docName} 을 고친 뒤 무엇을 지웠는지 한 줄로 알려 주세요.`,
  ].join("\n");
}

export function AskSheet({
  open,
  onClose,
  s,
  asks,
  docName,
  onError,
}: {
  open: boolean;
  onClose: () => void;
  /** 세션(보낼 수 있는지 판단) — 아직 모르면 undefined */
  s: CcSession | null | undefined;
  asks: AskItem[];
  docName: string;
  onError: (e: unknown) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const block = s ? sendBlock(s) : "세션 상태를 아직 모릅니다.";
  const send = async (answers: Record<string, string>) => {
    const text = askReply(asks, answers, docName);
    if (!text) {
      setProblem("모두 「나중에」라 보낼 답이 없습니다.");
      return;
    }
    if (!s || block) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.ccPrompt(s.host, s.sessionId, text);
      onClose();
      toast("답을 보냈습니다", { tone: "success", body: sentPreview(text, 0), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={docName} title="답해야 할 것" halfAt={0.82} within>
      <p className="t-caption ccs-choice__note">고른 답을 한 번에 세션으로 보내요. 「나중에」는 그대로 둬요.</p>
      {/* 열 때마다 새로(지난번 고른 답이 남지 않게) */}
      {open && (
        <QuestionForm
          key={asks.map((a) => a.text).join("\n")}
          questions={askQuestions(asks)}
          busy={busy ? "approve" : null}
          hint={problem ?? block ?? (s?.state === "working" ? "작업 중 — 보내면 다음 차례로 쌓입니다." : null)}
          blocked={!!block}
          submitLabel="답 보내기"
          skipLabel="닫기"
          onSubmit={(a) => void send(a)}
          onSkip={onClose}
        />
      )}
    </Sheet>
  );
}
