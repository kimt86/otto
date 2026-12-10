// 계획 인터뷰 규칙(O-26, docs/ref/plan-interview-research.md): 모델 없이도 도는 순수 함수 모음.
// - 말 종류 가드(localKind): 「모르겠어요」·질문/메타·나중에를 글로 먼저 가른다. 모델이 answer 라고 해도 이 가드가 잡으면 칸에 쓰지 않는다
//   (실제 실패: 「글쎄, 잘 모르게」가 방향으로, 「…버근가?」가 올해 목표로 저장·확정됐다 — 2026-12-10).
// - 칸 검사(validate*): 방향 1~2문장·지향·숫자 없음, 목표는 올해 안, 장애물은 상황+행동. 검사를 못 넘으면 칸은 그대로.
// - 한 메시지 규칙(checkReply): 반영 한 문장(질문/메타·모르겠어요 때는 두 문장까지) + 질문 딱 하나, 「왜?」 금지, 묻지 않은 충고 금지.
// - 대본(scriptTurn): 모델이 없거나 실패할 때 쓰는 질문·되묻기·가설 칩. 인터뷰가 막히지 않게 하는 바닥.
// 가드 정규식은 「짧은 말」에만 건다(긴 답 속 「딱히」 같은 말로 진짜 답을 버리지 않게).

export type TurnKind = "answer" | "partial" | "dont_know" | "question_or_meta" | "correction" | "off_topic" | "skip";
export const TURN_KINDS: TurnKind[] = ["answer", "partial", "dont_know", "question_or_meta", "correction", "off_topic", "skip"];
/** 칸에 쓸 수 있는 종류 */
export const WRITING_KINDS: TurnKind[] = ["answer", "partial", "correction"];

/** 질문 꼴: ask 처음 · scene 구체적 장면 · reframe 모르겠어요 1차(질문 형식 바꾸기) · hypotheses 가설 칩 · reask 질문/메타에 답하고 다시 묻기
 *  · more 목표 더 · plan 장애물 뒤 행동 · gate 1부 끝 */
export type TurnMode = "ask" | "scene" | "reframe" | "hypotheses" | "reask" | "more" | "plan" | "gate";

export interface Choice {
  label: string;
  description?: string;
  /** 고르면 보낼 글(없으면 label) */
  value?: string;
}

/** 영역 고르기 보기(고르지 않은 영역 이름도 받는다) */
export const AREA_CHOICES = ["건강", "일", "가족", "관계", "돈", "배움", "마음", "취미·놀이"] as const;

/** 되묻기 상한: 칸마다 2번(1번 장면·형식 바꾸기, 2번 가설 칩), 그다음은 보류 */
export const PROBE_BUDGET = 2;
/** 같은 칸에서 질문/메타가 이만큼 이어지면 보류를 권한다(되묻기와 따로 센다) */
export const META_BUDGET = 3;
/** 장애물(WOOP)은 앞 목표 몇 개까지만 묻는다 — 목표마다 두 턴이라 다섯이면 너무 길다 */
export const OBSTACLE_LIMIT = 3;
/** 올해 목표 권장 상한(store caps 와 같은 5 — 넘으면 「더?」를 묻지 않는다) */
export const GOAL_SOFT_CAP = 5;

// ── 글 다루기 ─────────────────────────────

export const squash = (t: string): string => t.replace(/\s+/g, " ").trim();
/** 문장 부호·공백을 뺀 길이(짧은 말 가르기) */
export const coreLen = (t: string): number => t.replace(/[\s.,!?…~·'"「」『』()\-ㅋㅎㅠㅜ]/g, "").length;

/** 문장 수: 마침 부호(. ! ? 。 ？) 뒤 공백·끝을 센다. 끝에 부호가 없으면 하나 더 */
export function sentenceCount(t: string): number {
  const s = squash(t);
  if (!s) return 0;
  const ends = s.match(/[.!?。？](?=\s|$)/g)?.length ?? 0;
  return /[.!?。？…]$/.test(s) ? Math.max(ends, 1) : ends + 1;
}

export const questionMarks = (t: string): number => (t.match(/[?？]/g) ?? []).length;

// ── 말 종류 가드 ─────────────────────────────

const DONT_KNOW_RE = /(모르겠|모르게|몰라|모름|잘 모르|글쎄|생각(이)?\s*안\s*(나|해|들)|생각해 본 적(이)?\s*없|떠오르(지 않|는 게 없|질 않)|딱히|그냥 그래|애매하|아직 없|없는 것 같|ㅁㄹ|idk|dunno)/i;
const META_RE =
  /(버그|버근|오류|에러|고장|이상한데|이상해|이상하네|나한테 하는 말|나한테 묻는|무슨\s*(뜻|말|소리|얘기)|뭔\s*(소리|말)|무슨 질문|질문이\s*(이상|뭐|왜)|뭘\s*(말하|묻|물어)|뭐라고(\?|요)|이해가\s*안|헷갈|잘못\s*(나|뜬|됐)|왜 이걸|이거 뭐야|뭐하는 거|테스트)/;
const SKIP_RE = /^(나중에|다음에|넘어가|넘길|패스|스킵|건너뛰|건너 뛰|skip|pass|보류)/i;
const DONE_RE = /^(없어|없습니다|없네|없음|이 ?정도|그만|됐어|됐습니다|충분|끝|이게 다|다 ?했|여기까지|더는 없|더 없)/;
const YES_RE = /^(네|예|응|어|좋아|좋습니다|좋네|맞아|맞습니다|그래|ㅇㅇ|ㅇㅋ|오케이|ok|okay|이대로|그대로|2부|시작|계속|진행)/i;
const PAUSE_RE = /(여기까지|오늘은|그만|쉬었다|쉴래|나중에|다음에)/;
const HELD_RE = /(보류)/;

export const isDontKnowText = (t: string): boolean => {
  const s = squash(t);
  return coreLen(s) <= 25 && DONT_KNOW_RE.test(s);
};
export const isMetaText = (t: string): boolean => {
  const s = squash(t);
  return META_RE.test(s) && (coreLen(s) <= 45 || /[?？]\s*$/.test(s));
};
export const isSkipText = (t: string): boolean => SKIP_RE.test(squash(t)) && coreLen(t) <= 20;
export const isDoneText = (t: string): boolean => DONE_RE.test(squash(t)) && coreLen(t) <= 20;
export const isYesText = (t: string): boolean => YES_RE.test(squash(t)) && coreLen(t) <= 15;

/**
 * 글만 보고 고른 말 종류. 확실한 「답이 아님」(dont_know·question_or_meta·skip)만 낸다 — 그 밖은 null(모델·칸 검사가 정함).
 * 메타를 먼저 본다(「모르겠는데 이거 버그야?」는 질문).
 */
export function localKind(text: string): Exclude<TurnKind, "answer" | "partial" | "correction" | "off_topic"> | null {
  const s = squash(text);
  if (!s) return "dont_know";
  if (isMetaText(s)) return "question_or_meta";
  if (isSkipText(s)) return "skip";
  if (isDontKnowText(s)) return "dont_know";
  return null;
}

/** 칸에 쓸 문장이 「답이 아닌 말」로 보이면 true(모델이 그런 말을 정리 문장으로 낸 경우까지 막는다) */
export const looksLikeNonAnswer = (t: string): boolean => {
  const s = squash(t);
  return !s || isDontKnowText(s) || META_RE.test(s) || /[?？]\s*$/.test(s);
};

// ── 칸 검사 ─────────────────────────────

export type Check = { ok: true; value: string } | { ok: false; why: string };
const bad = (why: string): Check => ({ ok: false, why });

function common(raw: unknown, max: number): Check {
  if (typeof raw !== "string") return bad("글이 아니에요");
  const t = squash(raw);
  if (coreLen(t) < 2) return bad("너무 짧아요");
  if (t.length > max) return bad(`${max}자를 넘어요`);
  if (looksLikeNonAnswer(t)) return bad("답이 아닌 말이에요");
  return { ok: true, value: t };
}

/** 되고 싶은 모습: 사용자 말을 살린 1~3문장. 사용자가 말한 숫자는 남겨도 된다(O-26 — 세는 칸이 아니라 그림 글) */
export function validateVision(raw: unknown): Check {
  const c = common(raw, 300);
  if (!c.ok) return c;
  if (sentenceCount(c.value) > 3) return bad("세 문장 안으로요");
  return c;
}

/**
 * 방향: 1~2문장, 숫자 없음(O-04 — 인생 층 숫자 없음), 지향이 있어야(낱말 둘 이상이고 영역 이름 나열만은 아님).
 * 「지향」 검사는 거친 휴리스틱이다 — 모델이 낸 문장도 이 검사를 거친다.
 */
export function validateDirection(raw: unknown, areaNames: string[] = []): Check {
  const c = common(raw, 200);
  if (!c.ok) return c;
  const t = c.value;
  if (/\d/.test(t)) return bad("방향에는 숫자를 넣지 않아요");
  if (sentenceCount(t) > 2) return bad("한두 문장으로요");
  const words = t.split(/[\s,·、]+/).filter(Boolean);
  if (words.length < 2) return bad("어느 쪽으로 가는지가 보이게 조금만 더요");
  const names = new Set(areaNames.map((a) => a.trim()));
  if (words.every((w) => names.has(w.replace(/[.,]$/, "")))) return bad("영역 이름만 있어요");
  return c;
}

/** 올해 목표: 한 문장 ≤120자, 그 해 안(다른 해·여러 해 기간이면 거절), 영역 이름만·「~ 쪽」은 목표가 아님 */
export function validateGoal(raw: unknown, year: number, areaNames: string[] = []): Check {
  const c = common(raw, 120);
  if (!c.ok) return c;
  const t = c.value;
  for (const m of t.matchAll(/(20\d\d)\s*년?/g)) if (Number(m[1]) !== year) return bad(`${year}년 안의 목표가 아니에요`);
  const span = /(\d+)\s*년\s*(안|이내|뒤|후|동안|만에)/.exec(t);
  if (span && Number(span[1]) > 1) return bad("여러 해 목표는 인생 층 모습으로 두고, 올해 몫을 적어 주세요");
  if (/(\d+)\s*년\s*(안|이내|뒤|후)/.test(t) === false && /(평생|언젠가|은퇴 ?후)/.test(t)) return bad("올해 안에 할 수 있는 몫으로요");
  if (areaNames.includes(t) || /\s쪽$/.test(t)) return bad("영역이 아니라 할 일로요");
  return c;
}

/** 장애물 if-then 한 쪽 */
export const validateObstaclePart = (raw: unknown): Check => common(raw, 200);

/** 영역 이름들(글·배열) — 「모르겠어」 같은 말은 버린다 */
export function parseAreaNames(answer: unknown, max = 12): string[] {
  const raw = Array.isArray(answer) ? answer.map((x) => String(x ?? "")) : typeof answer === "string" ? answer.split(/[,，、\n/]|\s·\s|\s+및\s+|\s*(?:이랑|랑|하고|그리고)\s+/) : [];
  const out: string[] = [];
  for (const a of raw.map((s) => squash(s).replace(/^(그리고|또)\s+/, "")).filter(Boolean)) {
    if (a.length > 40 || looksLikeNonAnswer(a) || localKind(a)) continue;
    if (!out.includes(a)) out.push(a);
  }
  return out.slice(0, max);
}

/** 목표 글(한 줄에 하나, 앞 번호·글머리 뺌) */
export function splitGoalLines(answer: unknown): string[] {
  const raw = Array.isArray(answer) ? answer.map((x) => String(x ?? "")) : typeof answer === "string" ? answer.split(/\n/) : [];
  return raw.map((s) => s.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, "").trim()).filter(Boolean);
}

/** 「~하면/~때 ~한다」 → {if, then}. 못 나누면 if 만 */
export function splitIfThen(text: string): { if: string; then: string } {
  const s = squash(text);
  const m = /^(.+?(?:면|때|때는|때면|땐|경우|에는|엔))[\s,]+(.+)$/.exec(s);
  return m ? { if: m[1]!.trim(), then: m[2]!.trim() } : { if: s, then: "" };
}

// ── 한 메시지 규칙 ─────────────────────────────

const ADVICE_RE = /(하세요|[어아해여]\s?보세요|하시길|하시는 ?게 좋|하는 ?게 좋|추천해|추천드|권해 ?드|권합니다|해야 (해요|합니다)|하셔야)/;
const WHY_RE = /(^|\s)왜(요|\s|\?|？|$)/;
const LIFE_NUMBER_RE = /\d+\s*(kg|킬로|키로|번|회|원|만 ?원|%|퍼센트|권|개|시간|분|km)/i;

export interface Reply {
  lead: string | null;
  question: string;
  target: string;
  choices: Choice[];
}

/**
 * 한 메시지 규칙 검사. 어기면 까닭(글), 지키면 null.
 * lead: 물음표 없음 · 한 문장(reask·reframe 은 두 문장까지 — 답하기·정상화 몫) · 충고 없음. question: 물음표 딱 하나·두 문장까지·「왜」 없음.
 * 인생 층 칸(areas·vision·direction)을 묻는 질문에는 숫자 목표(10kg·3번 …)를 넣지 않는다(O-04).
 */
export function checkReply(r: Reply, mode: TurnMode, lifeLayer: boolean): string | null {
  const lead = r.lead ? squash(r.lead) : "";
  const q = squash(r.question ?? "");
  if (lead) {
    if (questionMarks(lead)) return "lead 에 물음표";
    const maxLead = mode === "reask" || mode === "reframe" || mode === "gate" ? 2 : 1;
    if (sentenceCount(lead) > maxLead) return `lead 가 ${maxLead}문장을 넘음`;
    if (lead.length > 200) return "lead 가 김";
    if (ADVICE_RE.test(lead)) return "묻지 않은 충고";
  }
  if (!lead && mode === "reframe") return "모르겠어요 뒤 정상화 문장 없음";
  if (!lead && mode === "reask") return "질문/메타에 먼저 답하지 않음";
  if (!q) return "질문 없음";
  if (questionMarks(q) !== 1) return "질문이 하나가 아님";
  if (!/[?？]["'」』)]*$/.test(q)) return "질문으로 끝나지 않음";
  if (sentenceCount(q) > 2) return "질문이 두 문장을 넘음";
  if (q.length > 180) return "질문이 김";
  if (WHY_RE.test(q)) return "「왜」로 물음";
  if (ADVICE_RE.test(q.replace(/[?？].*$/, "").split(/[.!]\s/).slice(0, -1).join(" "))) return "묻지 않은 충고";
  if (lifeLayer && LIFE_NUMBER_RE.test(q)) return "인생 층 질문에 숫자 목표";
  if (r.choices.length > 4) return "보기가 넷을 넘음";
  for (const c of r.choices) if (!c.label.trim() || c.label.length > 30) return "보기 이름이 비었거나 김";
  if (mode === "hypotheses" && (r.choices.length < 2 || r.choices.length > 3)) return "가설 칩은 2~3개";
  return null;
}

// ── 대본(모델이 없을 때) ─────────────────────────────

/** 대본이 쓰는 칸 설명 */
export interface SlotInfo {
  key: string;
  /** 사람이 읽는 이름(「건강의 모습」·「방향」) */
  label: string;
  /** 한 문장 설명(질문/메타에 다시 설명할 때) */
  explain: string;
  area?: string;
  goal?: string;
}

const AREA_HINTS: Record<string, Choice[]> = {
  건강: [
    { label: "아프지 않고 오래 움직이는 몸", description: "나이 들어서도 하고 싶은 운동을 하는 모습" },
    { label: "가볍고 잘 자는 생활", description: "몸이 가볍고 아침이 개운한 모습" },
  ],
  일: [
    { label: "내 일을 내가 고르는 삶", description: "시간과 일을 스스로 정하는 모습" },
    { label: "잘하는 일로 인정받기", description: "실력이 이름이 되는 모습" },
  ],
  가족: [
    { label: "편안하고 다정한 집", description: "집에 오면 마음이 놓이는 모습" },
    { label: "함께 보내는 시간이 넉넉한 집", description: "같이 웃는 저녁이 많은 모습" },
  ],
  관계: [
    { label: "오래 가는 친구 몇 명", description: "속 얘기를 나눌 사람이 곁에 있는 모습" },
    { label: "먼저 챙기는 사람", description: "주변을 따뜻하게 챙기는 모습" },
  ],
  돈: [
    { label: "돈 걱정 없는 생활", description: "하고 싶은 걸 값 때문에 접지 않는 모습" },
    { label: "일하지 않아도 들어오는 돈", description: "시간을 돈과 바꾸지 않는 모습" },
  ],
  배움: [
    { label: "꾸준히 새로 배우는 사람", description: "늘 배우는 게 하나는 있는 모습" },
    { label: "흐름을 먼저 읽는 사람", description: "변화를 빨리 알아보는 모습" },
  ],
  마음: [
    { label: "쉽게 흔들리지 않는 마음", description: "일이 꼬여도 금방 돌아오는 모습" },
    { label: "나를 아끼는 사람", description: "스스로에게 다정한 모습" },
  ],
  "취미·놀이": [
    { label: "푹 빠지는 놀이 하나", description: "시간 가는 줄 모르는 취미가 있는 모습" },
    { label: "몸으로 노는 즐거움", description: "땀 흘리며 노는 모습" },
  ],
};

/** 받침에 따라 조사 고르기: josa("건강", "을", "를") → "건강을". 한글이 아니면 앞 것 */
export function josa(word: string, withBatchim: string, without: string): string {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return `${word}${withBatchim}`;
  return `${word}${code % 28 ? withBatchim : without}`;
}

const shorten = (t: string, n = 22): string => {
  const s = squash(t);
  return s.length <= n ? s : `${s.slice(0, n - 1)}…`;
};

export interface ScriptContext {
  year: number;
  /** 적은 모습들(영역 순) */
  visions: { area: string; statement: string }[];
  /** 지난번 저장된 계획(있으면 「지난번엔 …」) */
  saved: { direction: string; areas: { name: string; vision: string }[]; yearGoals: string[] };
  /** 목표 칸: 지금까지 적은 올해 목표 */
  goals: string[];
  /** 1부에서 보류한 칸 수(gate 보기) */
  heldInPhase1: number;
  /** 첫 칸에서 인터뷰 소개를 붙일지 */
  first?: boolean;
}

/** 가설 칩(모델이 없을 때): 앞 답에서 끌어낸 것 먼저, 모자라면 영역 힌트 */
export function scriptHypotheses(slot: SlotInfo, ctx: ScriptContext): Choice[] {
  if (slot.key.startsWith("vision:")) {
    const area = slot.area ?? "";
    const saved = ctx.saved.areas.find((a) => a.name === area && a.vision.trim());
    const hints = AREA_HINTS[area] ?? [
      { label: "지금보다 편안한 모습", description: "애쓰지 않아도 되는 모습" },
      { label: "지금보다 자유로운 모습", description: "스스로 고르는 게 많은 모습" },
    ];
    return [...(saved ? [{ label: "지난번 적은 모습", description: shorten(saved.vision, 40), value: saved.vision }] : []), ...hints].slice(0, 3);
  }
  if (slot.key === "direction") {
    const vs = ctx.visions.filter((v) => v.statement.trim()).slice(0, 3);
    const out: Choice[] = vs.map((v) => ({ label: `${josa(v.area, "을", "를")} 중심에`, description: shorten(v.statement, 40), value: /\d/.test(v.statement) ? `${josa(v.area, "을", "를")} 삶의 중심에 두고 산다` : `${squash(v.statement).replace(/[.。]$/, "")} — 이것을 삶의 중심에 두고 산다` }));
    // 지난번 방향은 지금 검사(1~2문장·숫자 없음)를 넘을 때만 — 고르면 같은 검사를 거친다
    if (ctx.saved.direction.trim() && validateDirection(ctx.saved.direction).ok) out.unshift({ label: "지난번 방향 그대로", description: shorten(ctx.saved.direction, 40), value: ctx.saved.direction });
    while (out.length < 2) out.push(out.length ? { label: "편안하고 자유롭게", value: "서두르지 않고, 내가 고른 일로 편안하고 자유롭게 산다" } : { label: "건강하게 오래", value: "몸과 마음을 아끼며 오래 즐겁게 산다" });
    return out.slice(0, 3);
  }
  if (slot.key === "goals") {
    const vs = ctx.visions.filter((v) => v.statement.trim()).slice(0, 3);
    const out: Choice[] = vs.map((v) => ({ label: `${v.area}에서 한 걸음`, description: shorten(v.statement, 40), value: `${v.area}: 올해 안에 ${shorten(v.statement, 30)} 쪽으로 한 걸음` }));
    while (out.length < 2) out.push(out.length ? { label: "몸 쪽 한 가지", value: `${ctx.year}년 운동 100번` } : { label: "배움 쪽 한 가지", value: `${ctx.year}년 책 12권 읽기` });
    return out.slice(0, 3);
  }
  return [];
}

/** 대본 질문 하나: {lead, question, choices}. 모델이 없거나 규칙을 어겼을 때 */
export function scriptTurn(slot: SlotInfo, mode: TurnMode, ctx: ScriptContext, userText = ""): Reply {
  const r = (lead: string | null, question: string, choices: Choice[] = []): Reply => ({ lead, question, target: slot.key, choices });
  const k = slot.key;
  if (mode === "reask") {
    const bug = /(버그|버근|오류|에러|고장|이상|나한테 하는 말)/.test(userText);
    return r(bug ? "오류가 아니에요, 제가 묻는 차례였어요." : "제 질문이 어렵게 들렸네요.", `지금은 ${slot.explain} ${askLine(slot, ctx)}`);
  }
  if (mode === "gate") {
    const vs = ctx.visions.filter((v) => v.statement).length;
    return r(
      `1부를 마쳤어요, 영역 ${ctx.visions.length}개 가운데 ${vs}개의 모습을 적었어요.`,
      "이어서 2부 — 올해 목표로 넘어갈까요?",
      [
        { label: "2부 시작", description: `${ctx.year}년 목표·세는 법·장애물` },
        ...(ctx.heldInPhase1 ? [{ label: "보류한 칸 먼저", description: `1부에서 미룬 ${ctx.heldInPhase1}칸을 다시 봐요` }] : []),
        { label: "오늘은 여기까지", description: "다음에 열면 여기서 이어져요" },
      ],
    );
  }
  if (k === "areas") {
    if (mode === "reframe" || mode === "hypotheses") return r("괜찮아요, 많이 고르지 않아도 돼요.", "요즘 가장 자주 마음이 쓰이는 쪽 하나만 고른다면 어디인가요?");
    if (mode === "scene") return r(null, "요즘 하루 가운데 가장 자주 마음이 쓰이는 쪽은 어디인가요?");
    const had = ctx.saved.areas.map((a) => a.name);
    return r(
      ctx.first ? "인생 방향부터 올해 목표까지 차례로 여쭐게요." : null,
      had.length ? `지난번엔 ${josa(had.join("·"), "을", "를")} 골랐어요, 이번에 함께 살펴볼 영역은 어디인가요?` : "인생에서 함께 살펴볼 영역은 어디인가요?",
      // 영역 보기는 interview.ts decorate 가 붙인다(지난번 영역까지 — 넷 상한과 따로)
    );
  }
  if (k.startsWith("vision:")) {
    const area = slot.area ?? "";
    if (mode === "scene") return r(null, `5년 뒤 어느 평범한 아침, ${area} 쪽에서 무엇을 하고 있으면 좋을까요?`);
    if (mode === "reframe") return r("괜찮아요, 바로 떠오르지 않는 게 보통이에요.", `${area}에서 지금 가장 아쉬운 것이 사라진다면, 그 자리에 무엇이 있으면 좋을까요?`);
    if (mode === "hypotheses") return r(null, "이 가운데 가까운 게 있나요?", scriptHypotheses(slot, ctx));
    const saved = ctx.saved.areas.find((a) => a.name === area && a.vision.trim());
    return r(saved ? `지난번엔 「${shorten(saved.vision, 40)}」라고 적었어요.` : null, `${area}에서 몇 년 뒤 어떤 모습이면 좋을까요?`);
  }
  if (k === "direction") {
    if (mode === "scene") return r(null, "그렇게 산 하루를 마치며 스스로에게 뭐라고 말하고 싶으세요?");
    if (mode === "reframe") return r("괜찮아요, 묶는 말은 원래 어려워요.", "앞에 적은 모습 가운데 하나만 이뤄진다면 어느 것이 가장 반가울까요?");
    if (mode === "hypotheses") return r(null, "앞 답들을 묶어 보면 이런 쪽 같아요, 가까운 게 있나요?", scriptHypotheses(slot, ctx));
    return r(ctx.saved.direction.trim() ? `지난번 방향은 「${shorten(ctx.saved.direction, 40)}」였어요.` : null, "지금까지 적은 모습들을 한두 문장으로 묶으면 어느 쪽으로 가는 삶일까요?");
  }
  if (k === "goals") {
    if (mode === "more")
      return r(null, ctx.goals.length >= GOAL_SOFT_CAP - 1 ? "마지막으로 하나 더 넣을 목표가 있나요?" : "올해 목표로 하나 더 넣을 게 있나요?", [{ label: "이 정도면 돼요", value: "이 정도면 돼요" }]);
    if (mode === "scene") return r(null, `${ctx.year}년 마지막 날, 「올해 이건 해냈다」고 말하고 싶은 일은 무엇인가요?`);
    if (mode === "reframe") return r("괜찮아요, 처음엔 다들 그래요.", `앞에 적은 모습 가운데 ${ctx.year}년에 한 걸음 다가간다면 어느 쪽일까요?`);
    if (mode === "hypotheses") return r(null, "앞에 적은 모습에서 끌어내 봤어요, 가까운 게 있나요?", scriptHypotheses(slot, ctx));
    const had = ctx.saved.yearGoals;
    return r(had.length ? `이미 ${had.length}개의 ${ctx.year}년 목표가 있어요.` : null, `${ctx.year}년에 이루고 싶은 일은 무엇인가요?`);
  }
  if (k === "measures") return r("목표마다 세는 법을 잡아 봤어요.", "이대로 셀까요, 바꿀 것이 있나요?", [{ label: "이대로 좋아요", value: "이대로 좋아요" }]);
  if (k.startsWith("obstacle:")) {
    const g = shorten(slot.goal ?? "", 30);
    if (mode === "plan") return r(null, "그럴 때는 무엇을 하기로 할까요?");
    if (mode === "reframe" || mode === "scene") return r("괜찮아요, 막힐 때를 미리 떠올리기는 쉽지 않아요.", `지난번에 비슷한 걸 하다 멈췄을 때, 무엇 때문이었나요?`);
    if (mode === "hypotheses")
      return r(null, "흔히 이런 데서 막히는데, 가까운 게 있나요?", [
        { label: "바빠서 시간이 없을 때", value: "바빠서 시간이 없을 때" },
        { label: "지치고 하기 싫을 때", value: "지치고 하기 싫을 때" },
        { label: "흐름이 한 번 끊겼을 때", value: "한 번 빠지고 흐름이 끊겼을 때" },
      ]);
    return r(null, `「${g}」${josa(g, "을", "를").slice(g.length)} 가로막을 만한 것이 있다면 무엇일까요?`);
  }
  return r(null, "이어서 여쭤도 될까요?");
}

/** 지금 칸을 다시 묻는 한 줄(질문/메타 뒤) */
function askLine(slot: SlotInfo, ctx: ScriptContext): string {
  const k = slot.key;
  if (k === "areas") return "어느 영역을 함께 볼까요?";
  if (k.startsWith("vision:")) return `${slot.area}에서 바라는 모습이 있나요?`;
  if (k === "direction") return "한두 문장으로 묶으면 어느 쪽일까요?";
  if (k === "goals") return `${ctx.year}년에 꼭 해내고 싶은 일 하나는 무엇인가요?`;
  if (k === "measures") return "세는 법을 이대로 둘까요?";
  if (k.startsWith("obstacle:")) return "가로막을 만한 것이 떠오르나요?";
  return "이어서 답해 주시겠어요?";
}

/** 단계 이름 */
export const yesNoGate = { isYes: isYesText, isPause: (t: string) => PAUSE_RE.test(t), isHeld: (t: string) => HELD_RE.test(t) };
