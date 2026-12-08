// 세션에 글을 보낼 수 있는지·보낸 글 미리보기(순수 함수). 모모 composer.tsx 안에 있던 것을 잎으로 뗐다(U40):
// 메모 탭(memo-model)·질문 답 시트(ask-sheet)가 입력창(composer — U41)을 import 하지 않게.
// U41 의 composer.tsx 는 이 파일에서 import 해 쓴다(같은 판단을 한 곳에).
import type { CcSession } from "../api.ts";
import { VIEW_ONLY_WHY } from "../sessions.tsx";

/** 이 세션에 글을 보낼 수 없는 까닭(보낼 수 있으면 null): 끝난 세션 · herdr 밖 · relay 끊김 */
export function sendBlock(s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected" | "host">): string | null {
  if (s.state === "ended") return "끝난 세션입니다. 기록만 볼 수 있습니다.";
  if (!s.viaHerdr) return VIEW_ONLY_WHY;
  if (!s.hostConnected) return `${s.host} relay 가 연결되어 있지 않아 보낼 수 없습니다.`;
  return null;
}

/** 보낸 글 앞 60자(토스트 본문) */
export function sentPreview(text: string, attached: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  const head = t.length > 60 ? `${t.slice(0, 60)}…` : t;
  return [head, attached ? `첨부 ${attached}개` : ""].filter(Boolean).join(", ");
}
