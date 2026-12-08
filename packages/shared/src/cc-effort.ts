// 코드 세션 effort 바꾸기(2026-11-12 사용자 「세션 별로 effort 설정도 할 수 있게」): 그 세션만 바꾼다.
// Claude Code 사양(2.1.322, code.claude.com/docs/en/model-config 「Adjust effort level」 — 11-12 tmux 시험 세션으로 확인):
//   - 단계는 low·medium·high·xhigh·max(지금 고를 수 있는 Opus 5.5·Fable·Sonnet 5.5·Haiku 5.5 는 다섯 다). 기본값은 Opus 5.5·Fable 5.2·Sonnet 5.5·Haiku 5.5 가 medium.
//   - `/effort 이름` 이나 슬라이더의 Enter 는 그 모델의 기본값(~/.claude/settings.json modelSettings)까지 저장한다 → 쓰지 않는다.
//   - 이름 없이 `/effort` → 슬라이더(←/→), `s` 를 누르면 「Set effort level to X (this session only)」(설정 파일 그대로 — 실측).
//   - 대화 도중에도 확인 창이 뜨지 않았다(모델과 다름, 1회). 같은 단계에서 s 를 눌러도 결과 줄이 또 찍힌다.
//   - 지금 단계는 상태줄 JSON 의 effort.level 에 온다(relay usage → core).
// 화면 읽기 규칙은 여기(순수 함수, fixtures/cc-effort/*.screen.txt 는 실측 화면 — 120칸·54칸). zod 는 쓰지 않는다(cc-model.ts 와 같은 까닭).

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type EffortLevel = (typeof EFFORT_LEVELS)[number];

export const isEffortLevel = (v: unknown): v is EffortLevel => typeof v === "string" && (EFFORT_LEVELS as readonly string[]).includes(v);

/** 앱에 보이는 이름(Claude Code 글 그대로 — 머리 칩·시트) */
export const EFFORT_LABEL: Record<EffortLevel, string> = { low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" };

/** 시트의 한 줄 설명(Claude Code 슬라이더 설명을 옮김) */
export const EFFORT_HINT: Record<EffortLevel, string> = {
  low: "빠르고 간단하게 — 가장 적게 씁니다",
  medium: "보통(지금 모델들의 기본값)",
  high: "꼼꼼하게 — 시험·정리까지 넓게",
  xhigh: "더 깊게 생각",
  max: "가장 깊게 — 토큰을 많이 쓰고 느려질 수 있어 가장 어려운 일에만",
};

// 2.1.322 「s for this session only」 → 2.1.334 「s to use this session only」(12-02 실측 — 안내 글이 바뀌어 12-01 부터 실패)
const SESSION_ONLY_HINT = /s (?:for|to use) this session only/;
/** 좁은 칸에서 접힌 글을 한 줄로(공백 하나로) */
const joined = (lines: string[]) => lines.join(" ").replace(/\s+/g, " ");

/**
 * effort 슬라이더가 떠 있으면 { level(▲ 아래 단계), levels(보이는 단계 순서) }, 아니면 null.
 * 「s for this session only」 안내가 없으면(옛 판 등) null — 기본값을 바꿀 위험이 있어 고르지 않는다.
 * ▲ 줄(─ 와 ▲ 뿐) 바로 밑 단계 이름 줄에서 ▲ 칸과 가운데가 가장 가까운 이름(120칸·54칸 실측)
 */
export function parseEffortSlider(screen: string): { level: EffortLevel; levels: EffortLevel[] } | null {
  const lines = screen.split("\n");
  const head = lines.findLastIndex((l) => /^\s*Effort\s*$/.test(l));
  if (head < 0 || !SESSION_ONLY_HINT.test(joined(lines.slice(head)))) return null;
  for (let i = head + 1; i < lines.length - 1; i++) {
    const bar = /^(\s*)([─▲]+)/.exec(lines[i]!);
    if (!bar || !bar[2]!.includes("▲")) continue;
    const at = [...lines[i]!].indexOf("▲");
    const names = [...lines[i + 1]!.matchAll(/\S+/g)].map((m) => ({ name: m[0], center: [...lines[i + 1]!.slice(0, m.index)].length + (m[0].length - 1) / 2 }));
    const levels = names.filter((n) => isEffortLevel(n.name));
    if (levels.length < 2) return null;
    const best = levels.reduce((a, b) => (Math.abs(b.center - at) < Math.abs(a.center - at) ? b : a));
    return { level: best.name as EffortLevel, levels: levels.map((n) => n.name as EffortLevel) };
  }
  return null;
}

/** 슬라이더가 떠 있나(안내 줄과 상관없이) — 닫을 때(Esc) 본다 */
export function isEffortSlider(screen: string): boolean {
  const lines = screen.split("\n");
  const head = lines.findLastIndex((l) => /^\s*Effort\s*$/.test(l));
  return head >= 0 && lines.slice(head + 1).some((l) => /^\s*[─▲]*▲[─▲]*\s/.test(l) || /^\s*[─▲]*▲[─▲]*$/.test(l));
}

/** 마지막 `/effort` 줄 뒤의 「Set effort level to X (this session only)」 → X(없으면 null). 앞의 다른 결과 줄은 보지 않는다 */
export function effortSessionResult(screen: string): EffortLevel | null {
  const lines = screen.split("\n");
  const cmd = lines.findLastIndex((l) => /^\s*❯\s*\/effort\s*$/.test(l));
  if (cmd < 0) return null;
  const m = /Set effort level to (\S+) \(this session only\)/.exec(joined(lines.slice(cmd + 1)));
  return m && isEffortLevel(m[1]) ? m[1] : null;
}
