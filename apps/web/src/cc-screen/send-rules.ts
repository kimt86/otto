// 세션에 글을 보낼 수 있는지·보낸 글 미리보기(순수 함수). 모모 composer.tsx 안에 있던 것을 잎으로 뗐다(U40):
// 메모 탭(memo-model)·질문 답 시트(ask-sheet)가 입력창(composer — U41)을 import 하지 않게.
// U41 의 composer.tsx 는 이 파일에서 import 해 쓴다(같은 판단을 한 곳에).
import { drivable, type CcSession } from "../api.ts";
import { viewOnlyWhy } from "../sessions.tsx";
import { t } from "../i18n.ts";

/** 이 세션에 글을 보낼 수 없는 까닭(보낼 수 있으면 null): 끝난 세션 · herdr 밖 · relay 끊김 */
export function sendBlock(s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected" | "host"> & { agent?: string | undefined }): string | null {
  if (s.state === "ended") return t("session.sendRulesEnded");
  // ACP 세션(O-58)은 herdr 밖이어도 relay 의 ACP 호스트로 보낸다
  if (!drivable(s)) return viewOnlyWhy();
  if (!s.hostConnected) return t("session.sendRulesRelay", { host: s.host });
  return null;
}

/** 보낸 글 앞 60자(토스트 본문) */
export function sentPreview(text: string, attached: number): string {
  const x = text.replace(/\s+/g, " ").trim();
  const head = x.length > 60 ? `${x.slice(0, 60)}…` : x;
  return [head, attached ? t("session.sendRulesAttached", { count: attached }) : ""].filter(Boolean).join(", ");
}
