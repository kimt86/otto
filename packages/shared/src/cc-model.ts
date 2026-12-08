// 코드 세션 모델 바꾸기(2026-11-10 사용자 「모모앱 코드 세션에서 모델 변경 기능」): 그 세션만 바꾼다.
// Claude Code 사양(2.1.321, code.claude.com/docs/en/model-config — 11-10 tmux 시험 세션 3개로 확인):
//   - `/model 이름` 은 그 세션을 바꾸면서 새 세션 기본값(~/.claude/settings.json model)까지 저장한다 → 쓰지 않는다.
//   - 이름 없이 `/model` 을 치면 선택 창이 뜨고, 줄에서 `s` 를 누르면 「for this session only」(설정 파일 그대로).
//   - 대화 도중(프롬프트 캐시가 살아 있고 마지막 답과 다른 모델)이면 「Switch model?」 확인이 뜬다 — 사용자 답: 앱에서 미리 알리고 모모가 「예」.
// 그래서 relay 는 `/model` → 선택 창에서 고른 모델 줄로 화살표 → `s` → (확인 창이면 Yes 줄에서 Enter) → 「Set model to X for this session only」 확인.
// 화면 읽기 규칙은 여기(순수 함수, fixtures/cc-model/*.screen.txt 는 실측 화면 — done 은 실측 두 화면을 이어 붙임).
// herdr 칸이 좁으면(picker-narrow, 54칸 실측) 안내 줄이 접히고 목록은 몇 줄만 보인다(「… +4 models」) — 접힌 글은 이어 읽고, 안 보이는 줄은 relay 가 한 칸씩 옮기며 찾는다. zod 는 쓰지 않는다(cc-trust.ts 와 같은 까닭).

/** 앱에서 고를 수 있는 모델(사용자 11-10 「넷 다」) — 선택 창의 그 이름 줄(그때그때 최신 판)을 고른다. 옛 판·1M 줄은 빼고 */
export const MODEL_FAMILIES = ["opus", "fable", "sonnet", "haiku"] as const;
export type ModelFamily = (typeof MODEL_FAMILIES)[number];
export const MODEL_FAMILY_LABEL: Record<ModelFamily, string> = { opus: "Opus", fable: "Fable", sonnet: "Sonnet", haiku: "Haiku" };

/** 모델 ID → 화면 이름: claude-opus-5-5 → "Opus 5.5", claude-sonnet-4-5-20250929 → "Sonnet 4.5", claude-opus-5 → "Opus 5". 모르는 모양은 null */
export function modelLabel(id: string | null | undefined): string | null {
  const m = /^claude-(opus|fable|sonnet|haiku)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?(?:\[1m\])?$/i.exec(id?.trim() ?? "");
  if (!m) return null;
  const fam = m[1]!.toLowerCase() as ModelFamily;
  return `${MODEL_FAMILY_LABEL[fam]} ${m[2]}${m[3] ? `.${m[3]}` : ""}`;
}

/** 화면 이름 → 모델 종류("Sonnet 5.5" → sonnet). 모르면 null */
export function familyOf(label: string | null | undefined): ModelFamily | null {
  const m = /^(opus|fable|sonnet|haiku)\b/i.exec(label?.trim() ?? "");
  return m ? (m[1]!.toLowerCase() as ModelFamily) : null;
}

export interface PickerRow {
  /** 화면의 번호(1부터) */
  n: number;
  /** 「Opus 5.5」 (✔ 뺌) */
  label: string;
  /** 이 줄이 고르는 모델 종류 — Default·1M·종류 모름 줄은 null */
  family: ModelFamily | null;
  /** 지금 커서(❯)가 있는 줄 */
  cursor: boolean;
  /** ✔ — 이 세션이 지금 쓰는 모델 */
  current: boolean;
}

const SESSION_ONLY_HINT = /s to use this session only/;
/** 좁은 칸에서 접힌 글을 한 줄로(공백 하나로) */
const joined = (lines: string[]) => lines.join(" ").replace(/\s+/g, " ");

/**
 * 모델 선택 창이면 줄들(번호 있는 줄만), 아니면 null. 「s 로 이 세션만」 안내가 없으면(옛 판 등) null — 기본값을 바꿀 위험이 있어 고르지 않는다.
 * loose(11-12): 커서가 「More models」 줄에 가면 안내가 「Enter to expand/collapse」 로 바뀌어 s 안내가 없다 — 창이 뜬 뒤 옮기는 동안은 안내 없이도 읽는다
 */
export function parseModelPicker(screen: string, loose = false): PickerRow[] | null {
  const lines = screen.split("\n");
  const head = lines.findLastIndex((l) => /^\s*Select model\s*$/.test(l));
  if (head < 0 || (!loose && !SESSION_ONLY_HINT.test(joined(lines.slice(head))))) return null;
  const rows: PickerRow[] = [];
  for (const l of lines.slice(head + 1)) {
    // 목록이 넘치면 줄 앞에 ↑·↓ 표시가 붙는다(「↑ 5.  Haiku 5.5 ✔」 실측)
    const m = /^\s*(❯)?\s*(?:[↑↓]\s*)?(\d+)\.\s+(.+?)\s*$/.exec(l);
    if (!m) continue;
    const first = m[3]!.split(/\s{2,}/)[0]!.trim();
    const current = first.includes("✔");
    const label = first.replace(/\s*✔\s*/g, "").trim();
    const fam = /^(Opus|Fable|Sonnet|Haiku)\s+\d/.test(label) && !/1M|\[1m\]/i.test(label) ? familyOf(label) : null;
    rows.push({ n: Number(m[2]), label, family: fam, cursor: !!m[1], current });
  }
  return rows.length ? rows : null;
}

/**
 * 선택 창의 「More models」 줄(11-12 실측 2.1.322): 접힘 「▸   More models」, 펼침 「▾   More models」(아래에 6. Fable 5.1 … 옛 판 줄). 커서가 거기면 ❯.
 * 없으면 null. 옛 판 줄은 접혀 있어 판 이름으로 고를 땐 여기로 가서 Enter(펼침 — 모델을 정하지 않는다)
 */
export function parseMoreRow(screen: string): { cursor: boolean; expanded: boolean } | null {
  const lines = screen.split("\n");
  const head = lines.findLastIndex((l) => /^\s*Select model\s*$/.test(l));
  if (head < 0) return null;
  for (const l of lines.slice(head + 1)) {
    const m = /^\s*(❯)?\s*([▸▾])\s+More models\s*$/.exec(l);
    if (m) return { cursor: !!m[1], expanded: m[2] === "▾" };
  }
  return null;
}

/** 선택 창 줄들 → 종류마다 그 줄 이름(「Opus 5.5」). 모델 바꾸기 시트가 버전을 보이려고 쓴다(11-10 사용자 「모델 버전도 표시」) */
export function familyLabels(rows: readonly PickerRow[]): Partial<Record<ModelFamily, string>> {
  const out: Partial<Record<ModelFamily, string>> = {};
  for (const r of rows) if (r.family && !out[r.family]) out[r.family] = r.label;
  return out;
}

/** 모델 ID 들 → 종류마다 가장 높은 판 이름(cc_tokens 에서 본 모델로 시트 버전을 채울 때). 모르는 ID 는 건너뜀 */
export function newestLabels(ids: readonly string[]): Partial<Record<ModelFamily, string>> {
  const best: Partial<Record<ModelFamily, { label: string; v: number[] }>> = {};
  for (const id of ids) {
    const label = modelLabel(id);
    const fam = familyOf(label);
    if (!label || !fam) continue;
    const v = label.split(" ")[1]!.split(".").map(Number);
    const cur = best[fam];
    if (!cur || v[0]! > cur.v[0]! || (v[0] === cur.v[0] && (v[1] ?? 0) > (cur.v[1] ?? 0))) best[fam] = { label, v };
  }
  const out: Partial<Record<ModelFamily, string>> = {};
  for (const f of MODEL_FAMILIES) if (best[f]) out[f] = best[f]!.label;
  return out;
}

/** 모델 선택 창이 떠 있나(안내 줄과 상관없이 — 커서가 「More models」 에 가면 안내가 「Enter to expand」 로 바뀐다). 닫을 때(Esc) 본다 */
export function isModelPicker(screen: string): boolean {
  return screen.split("\n").some((l) => /^\s*Select model\s*$/.test(l));
}

/** 선택 창 목록 차례(Default 다음) — 안 보이는 줄로 갈 때 위·아래를 정한다. Default 는 -1 */
export const familyOrder = (f: ModelFamily | null): number => (f ? MODEL_FAMILIES.indexOf(f) : -1);

/** 대화 도중 바꿀 때의 「Switch model?」 확인 창이면 { yesCursor }(커서가 「Yes, switch to …」 줄인가), 아니면 null */
export function parseSwitchConfirm(screen: string): { yesCursor: boolean } | null {
  const lines = screen.split("\n");
  const head = lines.findLastIndex((l) => /^\s*Switch model\?\s*$/.test(l));
  if (head < 0) return null;
  const yes = lines.slice(head + 1).find((l) => /^\s*(❯\s*)?1\.\s+Yes, switch to\b/.test(l));
  if (!yes) return null;
  return { yesCursor: /^\s*❯/.test(yes) };
}

/** 마지막 `/model` 줄 뒤의 「Set model to X for this session only」 → "X"(없으면 null). 앞의 다른 결과 줄은 보지 않는다 */
export function sessionOnlyResult(screen: string): string | null {
  const lines = screen.split("\n");
  const cmd = lines.findLastIndex((l) => /^\s*❯\s*\/model\s*$/.test(l));
  if (cmd < 0) return null;
  const m = /Set model to (.+?) for this session only/.exec(joined(lines.slice(cmd + 1)));
  return m ? m[1]!.trim() : null;
}
