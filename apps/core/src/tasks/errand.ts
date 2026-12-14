// 심부름(O-31) — Aside 맡긴 일을 「심부름」 자리에서 묶어 보일 사실 셈(순수 함수).
// - 묶음: 확인 필요(실패 · Aside 의 마지막 답이 사용자에게 물음으로 끝남) → 하는 중 → 끝남(끝남·멈춤). 판단(「내 차례」)은 하지 않는다(O-30) —
//   「물음으로 끝남」은 답 글의 꼴(마지막 문단이 물음표·「~할까요」 꼴)로만 센다.
// - 한 줄 결과: 마지막 답의 첫 뜻 있는 줄(머리표·목록 부호·마크다운 꾸밈을 뗌).
// - 알림: OTTO 에서 맡긴 심부름(source otto)이 한 차례를 마치면 한 번. 확인 필요는 live(조용 시간에도 — Aside 가 기다림), 끝남은 조용 시간을 따른다.
//   멈춤(사용자가 멈춤)·맥에서 직접 한 대화(source aside)는 알리지 않는다(마스터는 O-33 로 뺐다 — 옛 master 줄은 otto 로 읽음).
//   ref 는 대화 id + 이번 차례 시작 시각 — 같은 차례를 두 번 알리지 않는다(알림 엔진 ref UNIQUE).
// 결제·메시지 보내기·로그인 같은 확인은 Aside 가 대화 안에서 묻고 사용자의 다음 말을 기다린다 — OTTO 는 그 물음을 「확인 필요」로 올릴 뿐 대신 답하지 않는다.
import { t as tr } from "../i18n.ts";
import type { AsideChat, AsideMessage } from "./service.ts";

export type ErrandState = "check" | "running" | "done" | "stopped";

/** 확인 필요의 까닭: 실패 · Aside 가 물음 · (그 물음이) 결제·보내기·로그인 같은 동의를 물음 */
export type ErrandWhy = "failed" | "asks" | "consent";

export interface ErrandFacts {
  state: ErrandState;
  /** 확인 필요였는데 사용자가 「확인함」을 눌렀거나 오래돼(CHECK_DAYS) 끝남 묶음으로 내려간 것 */
  settled: boolean;
  why: ErrandWhy | null;
  /** 확인 필요면 한 줄(실패 까닭 · Aside 의 물음), 아니면 null */
  ask: string | null;
  /** 마지막 답의 한 줄(없으면 null) */
  result: string | null;
}

export type Errand = AsideChat & ErrandFacts;

const strip = (md: string) =>
  md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]+/g, "");

/** 마크다운 한 줄을 보이는 글로(머리표·목록·인용 부호를 뗌) */
const cleanLine = (l: string) =>
  l
    .replace(/^\s{0,3}(#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/, "")
    .replace(/\s+/g, " ")
    .trim();

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** 뜻 있는 줄(표 줄·가로줄·빈 줄 뺌) */
function lines(md: string): string[] {
  return strip(md)
    .split(/\n+/)
    .filter((l) => !/^\s*\|/.test(l) && !/^\s*([-*_]\s*){3,}$/.test(l))
    .map(cleanLine)
    .filter((l) => l.length > 0);
}

/** 마지막 답 → 한 줄 결과(첫 뜻 있는 줄, 140자). 「## 요약」처럼 짧은 머리표(8자 아래)는 건너뛴다 — 뒤 줄이 실제 결과 */
export function resultLine(answer: string | null | undefined, max = 140): string | null {
  if (!answer) return null;
  const raw = strip(answer)
    .split(/\n+/)
    .filter((l) => l.trim() && !/^\s*\|/.test(l) && !/^\s*([-*_]\s*){3,}$/.test(l));
  const pick = raw.find((l) => !(/^\s{0,3}#{1,6}\s/.test(l) && cleanLine(l).length < 8)) ?? raw[0];
  const first = pick ? cleanLine(pick) : "";
  return first ? cut(first, max) : null;
}

/** 물음 꼴로 끝나는 문장(한국어 「~할까요」「~주시겠어요」「~알려 주세요」 등 + 물음표) */
const ASK_END = /(\?|？|까요[.!]?|나요[.!]?|겠어요[.!]?|실래요[.!]?|(알려|골라|정해|확인해|입력해|로그인해|말씀해) ?주세요[.!]?)\s*$/;
/** 동의를 묻는 낱말(결제·구매·송금·보내기·로그인·비밀번호·인증) */
const CONSENT = /(결제|구매|주문|송금|이체|보낼까요|보내도|전송|발송|로그인|비밀번호|인증 ?(번호|코드)|pay|purchase|checkout|send|log ?in|sign ?in|password)/i;

/** 맺음 인사(「더 필요하시면 알려 주세요」「다른 것도 도와드릴까요?」)는 물음으로 세지 않는다 */
const COURTESY = /(필요하(시)?면|원하(시)?면|궁금하(신)? ?(점|게|것)|도와\s?드릴\s?(게|것|일)|(더|또) 도와\s?드릴까요|let me know|anything else)/i;

/** 마지막 답이 사용자에게 묻고 끝나는가 — 마지막 뜻 있는 줄 둘 중 하나가 물음 꼴(맺음 인사는 뺌). 물음 줄(없으면 null) */
export function askLine(answer: string | null | undefined): string | null {
  return askParts(answer)?.line ?? null;
}

/** 물음 줄(앞 줄을 붙인 것)과 물음 자체 — 동의 낱말은 물음 자체에서만 찾는다 */
function askParts(answer: string | null | undefined): { line: string; q: string } | null {
  if (!answer) return null;
  const ls = lines(answer);
  const n = ls.length;
  for (let i = n - 1; i >= Math.max(0, n - 2); i--) {
    const l = ls[i]!;
    if (!ASK_END.test(l) || COURTESY.test(l)) continue;
    // 「결제할까요?」처럼 짧은 물음은 바로 앞 줄(무엇을 — 「장바구니에 두 박스를 담았어요」)을 붙여 한 줄로
    return { line: l.length < 24 && i > 0 ? `${ls[i - 1]} ${l}` : l, q: l };
  }
  return null;
}

/** 확인 필요로 올리는 기간(마지막 움직임에서 날 수). 이보다 오래된 실패·물음은 끝남 묶음에 「실패」·「물음 남음」으로 내려간다 */
export const CHECK_DAYS = 7;

/** 확인 필요 → 끝남 묶음(확인함 · 오래됨). settled 를 켠다 */
export function settle(f: ErrandFacts, o: { seen: boolean; updatedAt: string; now: number }): ErrandFacts {
  if (f.state !== "check") return f;
  const old = o.now - Date.parse(o.updatedAt) > CHECK_DAYS * 86_400_000;
  return o.seen || old ? { ...f, state: "done", settled: true } : f;
}

/**
 * 대화 + 마지막 말 → 심부름 사실. last: 그 대화의 마지막 말(어느 쪽이든), answer: 마지막 Aside 답 글.
 * 끝남(done)인데 마지막 말이 Aside 답이고 그 답이 물음으로 끝나면 확인 필요(asks · 동의 낱말이 있으면 consent).
 */
export function errandFacts(c: Pick<AsideChat, "status" | "error">, last: Pick<AsideMessage, "role" | "kind"> | null, answer: string | null): ErrandFacts {
  const result = resultLine(answer);
  if (c.status === "failed") return { state: "check", settled: false, why: "failed", ask: c.error ? cut(c.error.replace(/\s+/g, " "), 140) : tr("coreWork.workErrandFailed"), result };
  if (c.status === "running") return { state: "running", settled: false, why: null, ask: null, result };
  if (c.status === "done" && last?.role === "aside" && last.kind === "answer") {
    const a = askParts(answer);
    if (a) return { state: "check", settled: false, why: CONSENT.test(a.q) ? "consent" : "asks", ask: cut(a.line, 140), result };
  }
  return { state: c.status === "stopped" ? "stopped" : "done", settled: false, why: null, ask: null, result };
}

/** 알림 한 줄(알림 엔진 NotifyInput 꼴 — kind 는 엔진 안 이름 my_turn). 알리지 않으면 null */
export function errandNotice(e: Errand): { kind: "my_turn"; live: boolean; title: string; body: string; url: string; tag: string; ref: string } | null {
  if (e.source !== "otto") return null;
  if (e.state === "running" || e.state === "stopped") return null;
  const url = `/#/errands/c/${encodeURIComponent(e.id)}`;
  const base = { kind: "my_turn" as const, url, tag: `errand-${e.id}`, ref: `errand:${e.id}:${e.turnAt ?? e.updatedAt}` };
  const title = cut(e.title.replace(/\s+/g, " "), 60);
  if (e.state === "check") {
    const head = e.why === "consent" ? tr("coreWork.workErrandConsentTitle") : e.why === "asks" ? tr("coreWork.workErrandAsksTitle") : tr("coreWork.workErrandFailedTitle");
    return { ...base, live: true, title: head, body: cut(`${title} — ${e.ask ?? ""}`.replace(/ — $/, ""), 180) };
  }
  return { ...base, live: false, title: tr("coreWork.workErrandDoneTitle"), body: cut(e.result ? `${title} — ${e.result}` : title, 180) };
}
