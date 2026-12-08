// 글에서 비밀값처럼 보이는 것을 가린다 — 모델에 보내는 세션 기록 요약 재료(계약 3), OTTO 답에 남기는 도구 줄(계약 7)에 쓴다.
// 완벽한 탐지가 아니라 흔한 모양(토큰 접두어·키=값·Bearer·개인 키)을 지우는 안전망이다. 원문은 바꾸지 않고 새 글을 돌려준다.

const MASK = "[가림]";

/** [정규식, 바꿀 글]. 키=값 모양은 키 이름은 남기고 값만 가린다. */
const RULES: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASK],
  [/sk-ant-[A-Za-z0-9_-]{10,}/g, MASK],
  [/\bsk-[A-Za-z0-9_-]{20,}/g, MASK],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/g, MASK],
  [/1\/\/0[A-Za-z0-9_-]{20,}/g, MASK],
  [/\bya29\.[A-Za-z0-9._-]{20,}/g, MASK],
  [/\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g, MASK],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, MASK],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, MASK],
  [/\bAKIA[0-9A-Z]{16}\b/g, MASK],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, MASK],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, `$1 ${MASK}`],
  // KEY=값, "token": "값", password: 값 — 이름에 token·secret·password·api_key 등이 든 것
  [
    /((?:[A-Za-z0-9_]*(?:token|secret|passw(?:or)?d|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|authorization|cookie)[A-Za-z0-9_]*)["']?\s*[:=]\s*["']?)([^\s"',;]{6,})/gi,
    `$1${MASK}`,
  ],
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const [re, to] of RULES) out = out.replace(re, to);
  return out;
}

/** 긴 글은 앞부분만(…와 원래 길이) */
export function clipText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}… (${text.length}자)` : text;
}
