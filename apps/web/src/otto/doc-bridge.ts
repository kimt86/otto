// 대화 안 문서와 앱 사이의 말(O-76) — 문서는 믿지 않는 쪽이다(남이 쓴 글이 섞일 수 있다). 여기서 보낸 곳과 꼴·크기를 모두 본다.
//   받는 말 셋: 높이 알림 · 상태 저장(작은 JSON) · 말하기(글). 그 밖은 버린다.
//   말하기는 입력칸에 채우기만 한다. 사용자가 방금 눌렀을 때만 받고, 줄 맨 앞의 「오토야」·#·@ 는 떼어 낸다
//   (보내면 말 명령·시키기로 새는 길이라서 — 문서 글은 늘 보통 말로만 들어간다).

export const HEIGHT_MIN = 60;
export const HEIGHT_MAX = 6000;
export const SAY_MAX = 500;
export const STATE_MAX = 8000;
/** 한 번 뜬 문서가 높이를 바꿀 수 있는 횟수(끝없이 흔드는 것 막기) */
export const HEIGHT_TIMES = 400;

export type DocMsg = { kind: "height"; height: number } | { kind: "state"; state: Record<string, unknown> } | { kind: "say"; text: string };

/** 입력칸에 넣을 글로 다듬기(없으면 null) */
export function cleanSay(raw: string): string | null {
  let s = raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/g, " ").replace(/\s+/g, " ").trim();
  for (let prev = ""; prev !== s; ) {
    prev = s;
    s = s.replace(/^(?:[#@/!]+|(?:(?:어|야)\s*)?오\s*토\s*야?(?=[\s,.!?~]|$)[\s,.!?~]*)/, "").trim(); // i18n-ignore — 말 명령 머리(부르는 말)
  }
  return s ? s.slice(0, SAY_MAX) : null;
}

/** 받은 말 하나를 가른다. frame: 이 문서를 띄운 iframe 의 창 */
export function readDocMessage(e: { source: unknown; origin: string; data: unknown }, frame: unknown): DocMsg | null {
  // sandbox(allow-same-origin 없음)라 출처는 늘 "null"
  if (!frame || e.source !== frame || e.origin !== "null") return null;
  const d = e.data as { otto?: unknown; height?: unknown; state?: unknown; text?: unknown } | null;
  if (!d || typeof d !== "object") return null;
  if (d.otto === "height") return typeof d.height === "number" && Number.isFinite(d.height) ? { kind: "height", height: Math.min(HEIGHT_MAX, Math.max(HEIGHT_MIN, Math.ceil(d.height))) } : null;
  if (d.otto === "say") {
    const text = typeof d.text === "string" && d.text.length <= SAY_MAX * 4 ? cleanSay(d.text) : null;
    return text ? { kind: "say", text } : null;
  }
  if (d.otto === "state") {
    if (!d.state || typeof d.state !== "object" || Array.isArray(d.state)) return null;
    try {
      const s = JSON.stringify(d.state);
      return new TextEncoder().encode(s).length <= STATE_MAX ? { kind: "state", state: JSON.parse(s) as Record<string, unknown> } : null;
    } catch {
      return null;
    }
  }
  return null;
}
