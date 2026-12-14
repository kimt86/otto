// 「사용자가 답해야 하는 것」 답하기(오른쪽 패널 현재 상태 카드): 세션 폴더 CURRENT.md 의 그 칸 항목을 Claude Code 질문처럼 띄우고,
// 고른 답을 한 번의 요청으로 세션에 보낸다(사용자가 직접 보내는 것 — 입력칸과 같은 길 /prompt, 승인 카드 없음).
import { useState } from "react";
import { api, AuthError, type AskQuestion, type CcSession } from "../api.ts";
import { QuestionForm } from "../approvals.tsx";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { sendBlock, sentPreview } from "./send-rules.ts";
import type { AskItem } from "./current-model.ts";
import { t, useT } from "../i18n.ts";

// 보기 낱말 — 고른 답(낱말 그대로)을 askReply 가 이 값과 견준다. 지금 언어로 읽는다(시트를 그릴 때와 보낼 때가 같은 언어)
export const askRec = () => t("session.askSheetRec");
export const askYes = () => t("session.askSheetYes");
export const askNo = () => t("session.askSheetNo");
export const askLater = () => t("session.askSheetLater");
/** 오래돼 답이 필요 없어진 질문 — 세션에 그 줄을 지우라고 보낸다(2026-10-27) */
export const askDelete = () => t("session.askSheetDelete");

/** 항목 → 질문(보기: 추천이 있으면 「추천대로」, 「~할지」면 「하자·하지 말자」, 늘 「나중에」·「삭제」. 그 밖은 직접 쓰기) */
export function askQuestions(asks: AskItem[]): AskQuestion[] {
  return asks.map((a, i) => ({
    question: `${i + 1}. ${a.text}`,
    header: "",
    multiSelect: false,
    options: [
      ...(a.rec ? [{ label: askRec(), description: a.rec }] : []),
      ...(a.yesNo ? [{ label: askYes(), description: "" }, { label: askNo(), description: "" }] : []),
      { label: askLater(), description: t("session.askSheetLaterDesc") },
      { label: askDelete(), description: t("session.askSheetDeleteDesc") },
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
    if (!a || a === askLater()) {
      later.push(i + 1);
      return;
    }
    if (a === askDelete()) {
      drop.push(i + 1);
      return;
    }
    const rec = asks[i]!.rec;
    // 세션(Claude)에게 보내는 글 — 지시문 정책대로 한국어 틀(답 낱말은 고른 그대로)
    lines.push(`${q.question}\n   → ${a === askRec() && rec ? `추천대로(${rec})` : a}`); // i18n-ignore
  });
  if (!lines.length && !drop.length) return null;
  const dropLines = drop.map((n) => `${qs[n - 1]!.question}`);
  // 아래 줄들은 세션에게 보내는 지시 글(한국어 원문 그대로)
  return [
    `${docName} 「사용자가 답해야 하는 것」에 답합니다.`, // i18n-ignore
    ...(lines.length ? ["", ...lines] : []),
    // i18n-ignore
    ...(drop.length ? ["", `지울 것(답이 필요 없어짐): ${drop.join(", ")}번 — 진행하지 말고 ${docName} 에서 그 줄만 지워 주세요.`, ...dropLines.map((l) => `   ${l}`)] : []),
    // i18n-ignore
    ...(later.length ? ["", `나중에 답할 것: ${later.join(", ")}번 — 그대로 두세요.`] : []),
    "",
    // i18n-ignore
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
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const block = s ? sendBlock(s) : t("session.askSheetUnknown");
  const send = async (answers: Record<string, string>) => {
    const text = askReply(asks, answers, docName);
    if (!text) {
      setProblem(t("session.askSheetAllLater"));
      return;
    }
    if (!s || block) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.ccPrompt(s.host, s.sessionId, text);
      onClose();
      toast(t("session.askSheetSent"), { tone: "success", body: sentPreview(text, 0), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={docName} title={t("session.askSheetTitle")} halfAt={0.82} within>
      <p className="t-caption ccs-choice__note">{t("session.askSheetNote")}</p>
      {/* 열 때마다 새로(지난번 고른 답이 남지 않게) */}
      {open && (
        <QuestionForm
          key={asks.map((a) => a.text).join("\n")}
          questions={askQuestions(asks)}
          busy={busy ? "approve" : null}
          hint={problem ?? block ?? (s?.state === "working" ? t("session.askSheetWorking") : null)}
          blocked={!!block}
          submitLabel={t("session.askSheetSubmit")}
          skipLabel={t("session.askSheetClose")}
          onSubmit={(a) => void send(a)}
          onSkip={onClose}
        />
      )}
    </Sheet>
  );
}
