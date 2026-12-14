// 계획 인터뷰 규칙(O-26, docs/ref/plan-interview-research.md): 모델 없이도 도는 순수 함수 모음.
// - 말 종류 가드(localKind): 「모르겠어요」·질문/메타·나중에를 글로 먼저 가른다. 모델이 answer 라고 해도 이 가드가 잡으면 칸에 쓰지 않는다
//   (실제 실패: 「글쎄, 잘 모르게」가 방향으로, 「…버근가?」가 올해 목표로 저장·확정됐다 — 2026-12-10).
// - 칸 검사(validate*): 방향 1~2문장·지향·숫자 없음, 목표는 올해 안, 장애물은 상황+행동. 검사를 못 넘으면 칸은 그대로.
// - 한 메시지 규칙(checkReply): 반영 한 문장(질문/메타·모르겠어요 때는 두 문장까지) + 질문 딱 하나, 「왜?」 금지, 묻지 않은 충고 금지.
// - 대본(scriptTurn): 모델이 없거나 실패할 때 쓰는 질문·되묻기·가설 칩. 인터뷰가 막히지 않게 하는 바닥.
// 가드 정규식은 「짧은 말」에만 건다(긴 답 속 「딱히」 같은 말로 진짜 답을 버리지 않게).
// 영어판(O-51 ②-2b): 대본 질문·보기·가설 칩은 글 묶음(coreWork.planChat*)으로. 칸 검사·한 메시지 규칙의 까닭 글은 모델에 넘기는 메모와
// 기록이라 한국어 그대로(i18n-ignore). 영역 이름·조작 낱말(「2부 시작」「이대로 좋아요」 …)은 저장·비교 값이라 한국어 그대로 두고,
// 영어에서는 보기 이름(label)만 영어 — 고르면 가는 값(value)은 한국어 낱말이다. 가드 정규식에는 영어 꼴을 몇 개 더했다(한국어 판정은 그대로).
import { language, t } from "../i18n.ts";
import { isEmptyFact } from "./interview-brief.ts";

export type TurnKind = "answer" | "partial" | "dont_know" | "question_or_meta" | "correction" | "off_topic" | "skip";
export const TURN_KINDS: TurnKind[] = ["answer", "partial", "dont_know", "question_or_meta", "correction", "off_topic", "skip"];
/** 칸에 쓸 수 있는 종류 */
export const WRITING_KINDS: TurnKind[] = ["answer", "partial", "correction"];

/** 질문 꼴: ask 처음 · scene 구체적 장면 · reframe 모르겠어요 1차(질문 형식 바꾸기) · hypotheses 가설 칩 · reask 질문/메타에 답하고 다시 묻기
 *  · more 목표 더 · plan 장애물 뒤 행동 · gate 1부 끝
 *  · confirm 모델 없이 받은 글을 칸에 쓰기 전에 「이렇게 적어 둘까요?」(O-26 보강 — 대본 길은 글을 바로 쓰지 않는다) */
export type TurnMode = "ask" | "scene" | "reframe" | "hypotheses" | "reask" | "more" | "plan" | "gate" | "confirm" | "explore" | "propose" | "recap";
/** O-28 꼴: explore 영역 하나를 구체 → 추상으로 살피는 질문(최근 장면·좋았던/힘들었던 때·척도·1년 뒤 하루) · propose OTTO 가 쓴 초안을 내밀고 고치게
 *  · recap 지난 계획이 있을 때 영역마다 「그대로 / 다시 보기」 */

export interface Choice {
  label: string;
  description?: string;
  /** 고르면 보낼 글(없으면 label) */
  value?: string;
}

/** 영역 고르기 보기(고르지 않은 영역 이름도 받는다) */
// i18n-ignore — 영역 이름은 저장·비교 값(interview.ts 보기 값·칸 열쇠). 영어 보기 이름은 areaLabel 로
export const AREA_CHOICES = ["건강", "일", "가족", "관계", "돈", "배움", "마음", "취미·놀이"] as const;

/** 영역 이름의 보이는 글(ko 는 그대로, en 은 아는 영역만 영어 — 주인이 지은 영역 이름은 그대로) */
export function areaLabel(area: string): string {
  if (language() === "ko") return area;
  const i = (AREA_CHOICES as readonly string[]).indexOf(area.trim());
  return i < 0 ? area : (t("coreWork.planChatAreaNames").split("|")[i] ?? area);
}

/** 영역 보기 하나: ko 는 지금 꼴 그대로 {label}, en 은 영어 이름 + 한국어 값 */
export const areaChoice = (area: string): Choice => (language() === "ko" ? { label: area } : { label: areaLabel(area), value: area });

/** 조작 낱말 보기: 보이는 이름은 주인 언어, 고르면 가는 값은 한국어 낱말 그대로(ko 면 지금 꼴 {label}) */
const control = (label: string, value: string, description?: string): Choice =>
  label === value ? { label, ...(description ? { description } : {}) } : { label, value, ...(description ? { description } : {}) };

/** 한국어면 조사를 붙이고(josa), 영어면 영역 이름만(areaLabel) */
const pj = (word: string, withBatchim: string, without: string): string => (language() === "ko" ? josa(word, withBatchim, without) : areaLabel(word));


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

/** 물음표 수 — 따옴표 안 인용(「'요즘 어떻게 살아?' 하고 물으면」)은 세지 않는다(O-28: 장면 닻 인용 때문에 방향 질문이 버려졌다) */
export const questionMarks = (t: string): number => (t.replace(/'[^']*'|‘[^’]*’|"[^"]*"|“[^”]*”|「[^」]*」/g, "").match(/[?？]/g) ?? []).length;

// ── 말 종류 가드 ─────────────────────────────

const DONT_KNOW_RE = /(모르겠|모르게|몰라|모름|잘 모르|글쎄|생각(이)?\s*안\s*(나|해|들)|생각해 본 적(이)?\s*없|떠오르(지 않|는 게 없|질 않)|딱히|그냥 그래|애매하|아직 없|없는 것 같|ㅁㄹ|idk|dunno|i\s*don'?t\s*know|not\s*sure|no\s*idea)/i;
/** 미루기·못하겠다: 길이와 상관없이 답이 아니다(「그건 좀 더 생각해봐야 할 것 같아 지금 당장은 답하기가 어렵네」) */
const DEFER_RE =
  /(생각(을|해)?\s*(좀\s*)?(더\s*)?해\s*봐야|생각해\s*볼게|생각\s*좀\s*해\s*볼|답하기(가)?\s*어려|대답하기(가)?\s*어려|답(을|하기)?\s*못\s*하겠|못\s*하겠|못하겠|귀찮|아무거나|아무\s*거나|아무렇게나|상관\s*없|정하기\s*어렵|고르기\s*어렵)/;
/** 「모르겠/글쎄」로 시작하는 말은 길어도 답이 아니다 — 「잘 모르겠지만 ○○」처럼 지만 뒤에 말이 이어질 때만 빼고 */
const DONT_KNOW_HEAD_RE = /^(음+\s*|흠+\s*|어+\s*|글쎄(요)?[\s,.…]*|솔직히\s*|사실\s*|잘\s*)*(모르겠|모르게|몰라|글쎄|잘\s*모르)/;
const PIVOT_RE = /(모르겠|몰라)\S*(지만|어도|는데도)\s+(.+)$/;
/** 인터뷰와 상관없는 혼잣말·딴 질문(「오늘 점심 뭐 먹지」) */
const OFF_TOPIC_RE = /(뭐|뭘|무엇을|어디|언제|누구|어떻게)\s*\S{0,6}\s*(먹지|하지|할까|입지|가지|보지|자지)\s*[?？]?$/;
/** 장애물 칸 「없어」: 칸을 「장애물 없음」으로 닫는다 */
const NONE_RE = /^(없어|없어요|없음|없습니다|없을\s*(것|거)\s*같|딱히\s*없|별로\s*없|그런\s*(거|건)\s*없|안\s*막힐|[Nn]one\b|[Nn]othing\b|[Nn]o obstacles?\b)/;
// i18n-ignore — 저장·비교 값(interview.ts·웹 interview-view.tsx 가 같은 글로 비교)
export const NO_OBSTACLE = "장애물 없음";
const META_RE =
  /(버그|버근|오류|에러|고장|이상한데|이상해|이상하네|나한테 하는 말|나한테 묻는|무슨\s*(뜻|말|소리|얘기)|뭔\s*(소리|말)|무슨 질문|질문이\s*(너무|이상|뭐|왜|어려|추상)|추상적|뭘\s*(말하|묻|물어)|뭐라고(\?|요)|이해가\s*안|헷갈|잘못\s*(나|뜬|됐)|왜 이걸|이거 뭐야|뭐하는 거|테스트|쉽게\s*(물어|말해|설명)|다시\s*(물어|설명|말해\s*줘)|물어\s*봐\s*줘|설명해\s*줘|예(를|시)\s*(들어|좀)|저장(돼|되|된|하는|해)|어디에?\s*(저장|들어가|쓰이)|잠깐(만|요)?[\s,.…]|(되는|하는|쓰는|가는)\s*(거야|거예요|건가|건가요|거지)|이거\s*(뭐|왜|어떻게)|(너|넌|니가|네가)\s*(누구|뭐야|뭔데|사람|기계|로봇|ai|AI|봇)|(사람|기계|로봇|ai|AI)(이야|이냐|야\?|냐|이에요|인가요|예요)|심심|놀아\s*줘|ㅋㅋ.*\?|[Ww]hat do you mean|[Ii] don'?t understand|\b[Bb]ug\b)/;
const SKIP_RE = /^(나중에|다음에|넘어가|넘길|패스|스킵|건너뛰|건너 뛰|skip|pass|보류|later\b|maybe later|not now)/i;
/** 짧은 말 어디에 있어도 넘기기(「그건 됐고 다음」) */
const SKIP_ANY_RE = /(됐고|넘어가|넘어갑시다|다음\s*(거|것|질문|으로)|다음$|패스|스킵|건너뛰)/;
const DONE_RE = /^(없어|없습니다|없네|없음|이 ?정도|그만|됐어|됐습니다|충분|끝|이게 다|다 ?했|여기까지|더는 없|더 없|[Tt]hat'?s (it|all|enough)\b|[Ee]nough\b|[Nn]o more\b|[Dd]one\b)/;
/** 예: 낱말 뒤가 끝·띄어쓰기·문장 부호·「요」여야 한다(「어려워」가 「어」로 예가 되지 않게) */
const YES_RE =
  /^(네|넵|예|응|어|좋아|좋습니다|좋네|맞아|맞습니다|그래|ㅇㅇ|ㅇㅋ|오케이|ok|okay|이대로|그대로|2부|시작|계속|진행|yes|yep|yeah|sure|sounds good|looks good)(요|해|해요|할게|할게요|하자|합시다|가자|갑시다|시작|좋아요|적기|적어|적어\s*줘)?(\s|[.,!~]|$)/i;
const PAUSE_RE = /(여기까지|오늘은|그만|쉬었다|쉴래|나중에|다음에)/;
const HELD_RE = /(보류)/;

export const isDontKnowText = (t: string): boolean => {
  const s = squash(t);
  if (DEFER_RE.test(s)) return true;
  if (DONT_KNOW_HEAD_RE.test(s)) {
    const p = PIVOT_RE.exec(s);
    return !(p && coreLen(p[3]!) >= 6 && !DONT_KNOW_RE.test(p[3]!) && !DEFER_RE.test(p[3]!));
  }
  return coreLen(s) <= 25 && DONT_KNOW_RE.test(s);
};
export const isMetaText = (t: string): boolean => {
  const s = squash(t);
  return META_RE.test(s) && (coreLen(s) <= 45 || /[?？]\s*$/.test(s));
};
export const isSkipText = (t: string): boolean => coreLen(t) <= 20 && (SKIP_RE.test(squash(t)) || SKIP_ANY_RE.test(squash(t)));
export const isDoneText = (t: string): boolean => DONE_RE.test(squash(t)) && coreLen(t) <= 20;
/** 명시적인 예만(물음표·메타 말이 섞이면 아님) */
export const isYesText = (t: string): boolean => {
  const s = squash(t);
  return YES_RE.test(s) && coreLen(s) <= 15 && !/[?？]/.test(s) && !META_RE.test(s);
};
/** 끝내기 말(「이 정도면 돼요」「이제 됐어요」「이걸로 충분해요」) — 목표 「더?」 보기에서 앱 것 하나만 남기려고 */
export const isFinishWord = (t: string): boolean => {
  const s = squash(t);
  return coreLen(s) <= 20 && (isDoneText(s) || /(됐어|됐습니다|충분|그만|이걸로|이만|끝낼|마칠|없어요)/.test(s));
};
/** 화면 보기·낱말 글(칸에 적히면 안 되는 말) */
const CONTROL_RE = /^(그대로 적기|다시 말하기|2부 시작|나중에|이대로 좋아요|이 정도면 돼요|오늘은 여기까지|보류한 칸 먼저|잘 모르겠어요|이어서|확정)[.!]?$/;
export const isControlWord = (t: string): boolean => CONTROL_RE.test(squash(t));
export const isOffTopicText = (t: string): boolean => coreLen(t) <= 25 && OFF_TOPIC_RE.test(squash(t));
/** 장애물 칸에서 「없어」 */
export const isNoneText = (t: string): boolean => coreLen(t) <= 20 && NONE_RE.test(squash(t));
/** 자모·웃음만(ㅇㅇ·ㅋㅋ) */
export const isJamoOnly = (t: string): boolean => {
  const c = t.replace(/[\s.,!?…~·'"]/g, "");
  return !!c && /^[ㄱ-ㅎㅏ-ㅣ]+$/.test(c);
};

/**
 * 글만 보고 고른 말 종류. 확실한 「답이 아님」(dont_know·question_or_meta·skip)만 낸다 — 그 밖은 null(모델·칸 검사가 정함).
 * 메타를 먼저 본다(「모르겠는데 이거 버그야?」는 질문).
 */
export function localKind(text: string): Exclude<TurnKind, "answer" | "partial" | "correction"> | null {
  const s = squash(text);
  if (!s) return "dont_know";
  if (isMetaText(s)) return "question_or_meta";
  if (isSkipText(s)) return "skip";
  if (isDontKnowText(s)) return "dont_know";
  if (isOffTopicText(s)) return "off_topic";
  return null;
}

/** 칸에 쓸 문장이 「답이 아닌 말」로 보이면 true(모델이 그런 말을 정리 문장으로 낸 경우까지 막는다) */
export const looksLikeNonAnswer = (t: string): boolean => {
  const s = squash(t);
  return !s || isDontKnowText(s) || META_RE.test(s) || /[?？]\s*$/.test(s) || isOffTopicText(s) || isSkipText(s) || isNoneText(s);
};

// ── 칸 검사 ─────────────────────────────

export type Check = { ok: true; value: string } | { ok: false; why: string };
const bad = (why: string): Check => ({ ok: false, why });

function common(raw: unknown, max: number): Check {
  if (typeof raw !== "string") return bad("글이 아니에요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  const t = squash(raw);
  if (coreLen(t) < 2) return bad("너무 짧아요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (t.length > max) return bad(`${max}자를 넘어요`); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (isJamoOnly(t)) return bad("자모만 있어요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (isControlWord(t)) return bad("화면 낱말이에요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  const core = t.replace(/[\s.,!?…~·'"()\-]/g, "");
  if (!/[가-힣]/.test(core) && !/\d/.test(core) && core.length <= 12) return bad("알아볼 수 있는 말로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (looksLikeNonAnswer(t)) return bad("답이 아닌 말이에요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  return { ok: true, value: t };
}

/** 되고 싶은 모습: 사용자 말을 살린 1~3문장. 사용자가 말한 숫자는 남겨도 된다(O-26 — 세는 칸이 아니라 그림 글) */
export function validateVision(raw: unknown, area = ""): Check {
  const c = common(raw, 300);
  if (!c.ok) return c;
  if (sentenceCount(c.value) > 3) return bad("세 문장 안으로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  const bare = c.value.replace(/[.,!~]$/, "");
  if (bare === area.trim() || (AREA_CHOICES as readonly string[]).includes(bare)) return bad("영역 이름이 아니라 그 영역의 모습으로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  return c;
}

/** 방향의 「지향」 표지: 어떻게 사는지(~게·~히·~며·~고·삶·산다·사람·~으로 …) */
const ORIENT_RE =
  /(삶|산다|살아|사는|살기|살고|살자|사람|인생|하며|면서|으로|로\s|[게히]\s|[게히]$|[게히][.,]|며\s|고\s|는\s*쪽|향해|지키|아끼|챙기|누리|\b[Ll]iv(e|es|ing)\b|\b[Ll]ife\b|\b[Tt]owards?\b|\b[Cc]ar(e|ing)\b|\b[Kk]eep(ing)?\b|\b[Ee]njoy(ing)?\b|\bwith\b|\bwhile\b)/;

/**
 * 방향: 1~2문장, 숫자 없음(O-04 — 인생 층 숫자 없음), 지향이 있어야(낱말 둘 이상이고 영역 이름 나열만은 아님).
 * 「지향」 검사는 거친 휴리스틱이다 — 모델이 낸 문장도 이 검사를 거친다.
 */
export function validateDirection(raw: unknown, areaNames: string[] = []): Check {
  const c = common(raw, 200);
  if (!c.ok) return c;
  const t = c.value;
  if (/\d/.test(t)) return bad("방향에는 숫자를 넣지 않아요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (sentenceCount(t) > 2) return bad("한두 문장으로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  const words = t.split(/[\s,·、]+/).filter(Boolean);
  if (words.length < 2) return bad("어느 쪽으로 가는지가 보이게 조금만 더요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  const names = new Set(areaNames.map((a) => a.trim()));
  if (words.every((w) => names.has(w.replace(/[.,]$/, "")))) return bad("영역 이름만 있어요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (!ORIENT_RE.test(t)) return bad("할 일이 아니라 어느 쪽으로 사는지가 보이게요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  return c;
}

/** 올해 목표: 한 문장 ≤120자, 그 해 안(다른 해·여러 해 기간이면 거절), 영역 이름만·「~ 쪽」은 목표가 아님 */
export function validateGoal(raw: unknown, year: number, areaNames: string[] = []): Check {
  const c = common(raw, 120);
  if (!c.ok) return c;
  const t = c.value;
  for (const m of t.matchAll(/(20\d\d)\s*년?/g)) if (Number(m[1]) !== year) return bad(`${year}년 안의 목표가 아니에요`); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  const span = /(\d+)\s*년\s*(안|이내|뒤|후|동안|만에)/.exec(t);
  if (span && Number(span[1]) > 1) return bad("여러 해 목표는 인생 층 모습으로 두고, 올해 몫을 적어 주세요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (/(\d+)\s*년\s*(안|이내|뒤|후)/.test(t) === false && /(평생|언젠가|은퇴 ?후)/.test(t)) return bad("올해 안에 할 수 있는 몫으로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (areaNames.includes(t) || /\s쪽$/.test(t)) return bad("영역이 아니라 할 일로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (coreLen(t) < 4) return bad("조금 더 구체적인 할 일로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  if (/(하게|롭게|있게|답게|처럼)\s*(산다|살기|살자|살고\s*싶|지내기|지낸다|지내자)[.!]?$/.test(t)) return bad("삶의 방향에 가까워요 — 올해 할 일로요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  return c;
}

/** 장애물 if-then 한 쪽 */
export const validateObstaclePart = (raw: unknown): Check => {
  if (typeof raw === "string" && isNoneText(raw)) return bad("장애물이 없다는 말이에요"); // i18n-ignore — 칸 검사 까닭: 모델 메모·기록(사람에게 안 보임)
  return common(raw, 200);
};

const FREQ_RE = /(매일|날마다|매주|매달|매월|꾸준히|항상|늘|반드시|빠짐없이|하루도|최대한|더 많이|자주)/g;
/** 숫자 ↔ 우리말 수(「하나 나가기」를 「1번」으로 정리한 것은 넘은 게 아님) */
const KO_NUM: Record<string, RegExp> = {
  "1": /(한|하나|일)\s?/,
  "2": /(두|둘|이)\s?/,
  "3": /(세|셋|삼)\s?/,
  "4": /(네|넷|사)\s?/,
  "5": /(다섯|오)\s?/,
  "6": /(여섯|육)/,
  "7": /(일곱|칠)/,
  "8": /(여덟|팔)/,
  "9": /(아홉|구)/,
  "10": /(열|십)/,
  "20": /(스무|스물|이십)/,
  "100": /(백)/,
};
const KO_COUNT_RE = /(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|백|천|만)\s?(번|권|개|달|주|시간|분|회|편|곳|명|킬로|키로|km|kg)/;
/**
 * 모델 정리 문장이 사용자 말을 넘었나(O-26 보강): 사용자가 하지 않은 빈도·정도 말, 사용자 말에 없는 숫자(해 숫자 빼고 —
 * 「한 달에 한 권」처럼 사용자가 셀 말을 했으면 숫자로 바꾼 것은 받는다). 넘었으면 까닭, 아니면 null.
 */
export function exceedsUser(statement: string, userWords: string, year?: number): string | null {
  const st = squash(statement);
  const u = squash(userWords);
  for (const m of st.matchAll(FREQ_RE)) if (!u.includes(m[1]!)) return `사용자가 말하지 않은 「${m[1]}」`; // i18n-ignore — 모델 메모(사람에게 안 보임)
  const nums = [...st.matchAll(/\d+/g)].map((m) => m[0]).filter((n) => Number(n) !== year);
  if (nums.length && !KO_COUNT_RE.test(u)) for (const n of nums) if (!u.includes(n) && !KO_NUM[n]?.test(u)) return `사용자가 말하지 않은 숫자 ${n}`; // i18n-ignore — 모델 메모(사람에게 안 보임)
  return null;
}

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

/** 할 일이 아니라 상황으로 끝나는 말(「…날이면」「…때」) — then 칸에 들어가면 안 된다(O-28 평가: 「→ 지쳐서 눕고만 싶은 날이면」) */
export const isSituationText = (t: string): boolean => /(면|날|때|때는|때면|땐|경우|주|순간|에는|엔)$/.test(squash(t).replace(/[.!?。…\s]+$/, ""));

/** 「~하면/~때 ~한다」 → {if, then}. 못 나누거나 뒤쪽도 상황이면 통째로 if */
export function splitIfThen(text: string): { if: string; then: string } {
  const s = squash(text);
  const arrow = /^(.+?)\s*(?:→|->|=>)\s*(.+)$/.exec(s);
  if (arrow) return isSituationText(arrow[2]!) ? { if: s.replace(/\s*(?:→|->|=>)\s*/, " "), then: "" } : { if: arrow[1]!.trim(), then: arrow[2]!.trim() };
  const m = /^(.+?(?:면|때|때는|때면|땐|경우|에는|엔))[\s,]+(.+)$/.exec(s);
  return m && !isSituationText(m[2]!) ? { if: m[1]!.trim(), then: m[2]!.trim() } : { if: s, then: "" };
}

// ── 한 메시지 규칙 ─────────────────────────────

export const ADVICE_RE = /(하세요|[어아해여]\s?보세요|하시길|하시는 ?게 좋|하는 ?게 좋|추천해|추천드|권해 ?드|권합니다|해야 (해요|합니다)|하셔야)/;
export const WHY_RE = /(^|\s)왜(요|\s|\?|？|$)/;
/** 「…인가요, 그리고 …까요?」 — 물음표가 하나여도 질문이 둘 */
export const DOUBLE_Q_RE = /(까요|나요|가요|인가요|는가요|을까|일까|인가|는지요|던가요|세요|ㄹ까|니|냐)\s*(,|，|\s그리고\s|\s또는\s|\s아니면\s|\s혹은\s|\s또\s)\s*\S/;
const LIFE_NUMBER_RE = /\d+\s*(kg|킬로|키로|번|회|원|만 ?원|%|퍼센트|권|개|시간|분|km)/i;

export interface Reply {
  lead: string | null;
  question: string;
  target: string;
  choices: Choice[];
  /** O-28 propose: OTTO 가 쓴 초안(모습 문장) — 화면이 고칠 수 있는 제안으로 보인다 */
  proposal?: string | null;
  /** O-28: 질문이 기댄 데이터 출처(「운동 기록 · 지난 4주」) — 화면이 질문 밑에 작게 */
  source?: string | null;
}

/**
 * 한 메시지 규칙 검사(O-26 → O-28 에서 느슨하게). 어기면 까닭(글), 지키면 null.
 * lead: 물음표 없음 · 두 문장까지(반영 한 문장 + 데이터 한 줄 — reask·reframe·gate 는 세 문장) · 충고 없음.
 * question: 물음표 딱 하나·두 문장까지·「왜」 없음·물음표 하나에 질문 둘 없음.
 * O-28: 데이터로 짚는 질문(「지난 4주 운동 6번」)이 인생 층에서도 숫자를 쓰므로 「인생 층 숫자」 규칙은 「숫자 목표를 묻는 꼴」만 막는다
 *  (실제 낭비: 모델 답이 이 규칙들에 걸려 대본으로 바뀐 턴이 대부분이었다 — 2026-12-11 사용자 세션).
 */
export function checkReply(r: Reply, mode: TurnMode, lifeLayer: boolean): string | null {
  const lead = r.lead ? squash(r.lead) : "";
  const q = squash(r.question ?? "");
  if (lead) {
    if (questionMarks(lead)) return "lead 에 물음표"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
    if (sentenceCount(lead) > 3) return "lead 가 3문장을 넘음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
    if (lead.length > 260) return "lead 가 김"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
    if (ADVICE_RE.test(lead)) return "묻지 않은 충고"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  }
  if (!lead && mode === "reframe") return "모르겠어요 뒤 정상화 문장 없음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (!lead && mode === "reask") return "질문/메타에 먼저 답하지 않음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (!q) return "질문 없음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (questionMarks(q) !== 1) return "질문이 하나가 아님"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (!/[?？]["'」』)]*$/.test(q)) return "질문으로 끝나지 않음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (sentenceCount(q) > 2) return "질문이 두 문장을 넘음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (q.length > 200) return "질문이 김"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (WHY_RE.test(q)) return "「왜」로 물음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (DOUBLE_Q_RE.test(q)) return "물음표 하나에 질문 둘"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (/몇\s*점/.test(q) && /(오르|올라|높아|나아지)/.test(q)) return "척도 두 단계를 한 번에(몇 점 → 1점 오르면은 두 턴으로)"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (
    ADVICE_RE.test(
      q
        .replace(/[?？].*$/, "")
        .split(/[.!]\s/)
        .slice(0, -1)
        .join(" "),
    )
  )
    return "묻지 않은 충고"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (lifeLayer && /목표/.test(q) && LIFE_NUMBER_RE.test(q)) return "인생 층 질문에 숫자 목표"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (r.choices.length > 4) return "보기가 넷을 넘음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  for (const c of r.choices) if (!c.label.trim() || c.label.length > 30) return "보기 이름이 비었거나 김"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (mode === "hypotheses" && (r.choices.length < 2 || r.choices.length > 4)) return "가설 칩은 2~4개"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  return null;
}

/** 모델 답의 작은 흠은 고쳐 쓴다(버리지 않게): 보기 넷까지, 빈 보기·겹친 보기 빼기, 보기 이름 30자 자르기, lead 끝 물음표는 마침표로 */
export function repairReply(r: Reply): Reply {
  const seen = new Set<string>();
  const choices = r.choices
    .map((c) => ({
      ...c,
      label: squash(c.label).length > 30 ? `${squash(c.label).slice(0, 29)}…` : squash(c.label),
    }))
    .filter((c) => c.label && !seen.has(c.label) && (seen.add(c.label), true))
    .slice(0, 4);
  let lead = r.lead ? squash(r.lead).replace(/[?？](?=\s|$)/g, ".") : null;
  // 반영 줄이 길면 앞 세 문장만(버리지 않고 자른다)
  // 문장 끝 = 마침 부호 뒤 공백(「1.5회」의 점은 끝이 아니다)
  if (lead && sentenceCount(lead) > 3)
    lead = lead
      .split(/(?<=[.!?。])\s+/)
      .slice(0, 3)
      .join(" ")
      .trim();
  return {
    ...r,
    lead: lead || null,
    question: squash(r.question ?? ""),
    choices,
  };
}

// ── 답하기 쉬운 질문(O-28) ─────────────────────────────

/** 맨손 추상 질문 꼴(research-2 §7 안티패턴): 바람·모습·방향·목표를 기준 없이 묻는다 */
const ABSTRACT_RE =
  /(어떤\s*모습|어떤\s*삶|무엇을\s*바라|뭘\s*바라|바라는\s*(게|것|모습|삶)|원하는\s*(모습|삶|게|것)|어디인가요|어디일까요|어떤\s*방향|어느\s*쪽으로\s*가는|목표가\s*(뭔|무엇)|무엇을\s*이루|이루고\s*싶은|어떻게\s*생각하|어떤\s*의미|가치는|중요한\s*(것|가치)은|어떤\s*사람이\s*되)/;
/** 기간·장면·데이터 닻: 기억을 꺼낼 범위를 정해 주는 말(research-2 §4 원칙 2·3·7) */
const ANCHOR_RE =
  /(지난\s*(\d+|한|두|세|석|넉)?\s*(주|달|개월|해|번|일|주일)|지난주|지난달|지난번|어제|오늘|이번\s*(주|달)|그날|그때|그\s*순간|내년\s*(이맘때|이\s*맘때|봄|여름|가을|겨울|말)|1년\s*뒤|일\s*년\s*뒤|올해|평일|주말|아침|저녁|밤|점심|퇴근|출근|\d+\s*(월|일|주|번|회|kg|km|만\s*원|원|권|시간|분)|\d+\/\d+|기록|달력|가계부|일기|할\s*일)/;
/** 영어 답(주인 언어 en)의 닻 — 한국어 판정과 따로 둔다 */
const EN_ANCHOR_RE =
  /\b(last\s+(week|month|year|time|\d+\s+(days|weeks|months))|yesterday|today|this\s+(week|month|year)|next\s+year|a\s+year\s+from\s+now|weekdays?|weekends?|mornings?|evenings?|tonight|lunch|commute|log|calendar|ledger|diary|to-?dos?|records?)\b|\d+\s*(kg|km|times|books|hours|minutes)/i;
/** 척도의 양 끝을 말로 정했나(「10은 ○○, 0은 ○○」) */
const SCALE_RE = /(몇\s*점|점수|\d+\s*점\s*만점)/;
const SCALE_ANCHOR_RE = /(10\s*(점)?\s*(은|는|=|이면|이\s)|0\s*(점)?\s*(은|는|=|이면|이\s)|1\s*(점)?\s*(은|는|=)|만점(은|이)\s)/;
/** 먼 미래(「몇 년 뒤」「5년 후」) — 1년 뒤 하루로 당긴다(research-2 원칙 7, Trope & Liberman) */
const FAR_RE = /(몇\s*년\s*(뒤|후)|[2-9]\s*년\s*(뒤|후)|10\s*년\s*(뒤|후)|먼\s*미래|언젠가)/;

/**
 * 답하기 쉬운가(O-28, research-2 §4·§7). 어기면 까닭, 지키면 null.
 * - 맨손 추상 질문(「어떤 모습」「무엇을 바라」「어디인가요」)은 보기 2개 이상이 있어야 한다.
 * - 처음 묻는 질문(explore·ask·scene·reframe·plan)은 기간·장면·데이터 닻이 있거나 보기 2개 이상이어야 한다.
 * - 척도는 양 끝을 말로 정하거나 보기로 준다. 「몇 년 뒤」는 묻지 않는다(초안 확인 때만 — propose).
 * - propose 는 내미는 초안(proposal 또는 보기)이 있어야 한다.
 */
export function checkAnswerable(r: Reply & { proposal?: string | null }, mode: TurnMode): string | null {
  const q = squash(`${r.question ?? ""}`);
  const whole = squash(`${r.lead ?? ""} ${q}`);
  const n = r.choices.length;
  if (mode === "propose") return n >= 1 || (r.proposal ?? "").trim() ? null : "초안 없이 물음(propose 에 보기·초안 없음)"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (mode === "gate" || mode === "reask" || mode === "more" || mode === "recap" || mode === "confirm") return null;
  // O-28 검토: 좋았던 건지 걸린 건지 흐린 말, 보기가 질문의 답이 아님(「뭐가 달랐어요?」에 날짜 보기), 고르기 + 설명을 한 번에
  if (/마음에\s*남/.test(q)) return "흐린 말(「마음에 남아요」 — 좋았던·아까웠던 쪽을 정해 묻기)"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (/(뭐가|무엇이|무엇을|뭘|어떤\s*점)/.test(q) && !/언제/.test(q) && n >= 2 && r.choices.every((c) => /^\s*\d{1,2}\s*[/월.]\s*\d{0,2}/.test(c.label)))
    return "보기가 질문의 답이 아님(무엇을 묻는데 날짜 보기)"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (/(골라|고르|어느\s*(쪽|날|것)|가운데)/.test(q) && /(그리고|왜|이유|까닭|뭐가\s*(좋|달)|어땠는지)/.test(q) && /[,，]|고\s/.test(q) && /(골라|고르|어느).*(그리고|왜|이유|까닭|뭐가|어땠는지)/.test(q))
    return "고르기와 설명을 한 질문에 묶음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (ABSTRACT_RE.test(q) && n < 2) return `맨손 추상 질문(「${ABSTRACT_RE.exec(q)![0]}」에 보기·닻 없음)`; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (FAR_RE.test(q) && !/(1\s*년|일\s*년|내년)/.test(q)) return "먼 미래를 물음(1년 뒤 어느 하루로)"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (SCALE_RE.test(q) && n < 2) return SCALE_ANCHOR_RE.test(whole) ? null : "척도 양 끝을 말로 정하지 않음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  if (n < 2 && !ANCHOR_RE.test(whole) && !EN_ANCHOR_RE.test(whole)) return "기간·장면·데이터 닻도 보기도 없음"; // i18n-ignore — 모델 답 검사 까닭: 기록·다시 쓰기 메모(사람에게 안 보임)
  return null;
}

// ── 지난번 그대로(O-28) ─────────────────────────────

const KEEP_RE =
  /^(그대로|이것도\s*그대로|그것도\s*그대로|이것도|그것도|이건\s*그대로|지난번(이랑|과|하고|처럼)?\s*(같|똑같|그대로)|지난번\s*거|전(이랑|과)\s*(같|똑같)|똑같|변함\s*없|변한\s*(거|게)\s*없|바뀐\s*(거|게)\s*없|안\s*바뀌|같아|같음|유지|그대로\s*둬|그대로\s*가)/;
/** 「그대로야」「이것도 그대로」「지난번이랑 같아」 — 지난 값이 있으면 묻지 않고 지킨다 */
export const isKeepText = (t: string): boolean => {
  const s = squash(t).replace(/^(음+|어+|응+|네|ㅇㅇ)[,.\s]*/, "");
  return coreLen(s) <= 20 && KEEP_RE.test(s) && !/[?？]/.test(s) && !/(말고|바꿀|바꾸|다르|아니)/.test(s) && !isControlWord(s);
};

/** 내민 초안을 받아들이는 말(「맞아」「좋아」「이대로」「그대로」) */
export const isAcceptText = (t: string): boolean =>
  isYesText(t) ||
  isKeepText(t) ||
  (/^(맞(아|아요|네|습니다)|좋(아|아요|네|습니다)|괜찮(아|아요|네)|그거(로|요|야)|그걸로|오케|ㅇㅋ|이대로\s*좋)/.test(squash(t)) && coreLen(t) <= 12 && !/[?？]/.test(t));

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

// 영역별 모습 힌트: 열쇠는 영역 이름(한국어 값), 글은 글 묶음(「이름|설명」 둘씩)
// i18n-ignore — 영역 이름(저장·비교 값)
const AREA_HINT_KEYS: Record<string, "planChatHintHealth" | "planChatHintWork" | "planChatHintFamily" | "planChatHintRelations" | "planChatHintMoney" | "planChatHintLearning" | "planChatHintMind" | "planChatHintHobby"> = {
  건강: "planChatHintHealth", // i18n-ignore — 영역 이름(저장·비교 값)
  일: "planChatHintWork", // i18n-ignore — 영역 이름(저장·비교 값)
  가족: "planChatHintFamily", // i18n-ignore — 영역 이름(저장·비교 값)
  관계: "planChatHintRelations", // i18n-ignore — 영역 이름(저장·비교 값)
  돈: "planChatHintMoney", // i18n-ignore — 영역 이름(저장·비교 값)
  배움: "planChatHintLearning", // i18n-ignore — 영역 이름(저장·비교 값)
  마음: "planChatHintMind", // i18n-ignore — 영역 이름(저장·비교 값)
  "취미·놀이": "planChatHintHobby", // i18n-ignore — 영역 이름(저장·비교 값)
};

/** 「이름|설명‖이름|설명」 글을 보기로 */
const hintChoices = (raw: string): Choice[] =>
  raw.split("‖").map((pair) => {
    const [label, description] = pair.split("|");
    return { label: label!, description: description! };
  });

function areaHints(area: string): Choice[] | undefined {
  const key = AREA_HINT_KEYS[area];
  return key ? hintChoices(t(`coreWork.${key}`)) : undefined;
}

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
  saved: {
    direction: string;
    areas: { name: string; vision: string }[];
    yearGoals: string[];
  };
  /** 목표 칸: 지금까지 적은 올해 목표 */
  goals: string[];
  /** 1부에서 보류한 칸 수(gate 보기) */
  heldInPhase1: number;
  /** 첫 칸에서 인터뷰 소개를 붙일지 */
  first?: boolean;
  /** O-28: 지금 영역의 데이터 사실(interview-brief) */
  facts?: { text: string; source: string; sensitive?: boolean }[];
  /** O-28: 지금 영역에서 들은 구체 답(질문·답) — explore 몇째인지와 초안 재료 */
  notes?: { q: string; a: string }[];
  /** O-28: 목표 칸에서 지금 후보를 낼 영역(남은 영역 맨 앞). 없으면 영역 없이 묻는다 */
  goalArea?: string | null;
}

// 사실 글(interview-brief)에서 숫자 꺼내기 — 한국어 꼴 | 영어 꼴. 갈래마다 잡는 무리 수·순서가 같다(groups 가 잡힌 것만 모은다)
const WEEKLY_RE = /주 ([\d.]+)회꼴|about ([\d.]+)\/week/;
const KG_RE = /→ [\d/]+ ([\d.]+)kg/;
const KM_RE = /([\d.]+)km/;
const SIDE_RE = /월급 밖 수입 (\d+)건|Non-salary income in the last 3 months: (\d+)/;
const HOBBY_RE = /지난 석 달 (\S+) (\d+)번|^(.+?) (\d+) times? in the last 3 months/;
/** [온 글, 잡힌 무리…] — 갈래가 둘인 정규식에서 잡힌 쪽만 */
const groups = (m: RegExpExecArray | null): string[] | null => (m ? [m[0], ...m.slice(1).filter((x): x is string => x !== undefined)] : null);

/** 운동 기록 「주 X회꼴」에서 한 칸 위 둘(플레이북 §4.3 — 기준선 + 한 칸). 주 7회는 내지 않는다(쉬는 날이 없는 목표) */
export function weeklySteps(rate: number): number[] {
  const up = [Math.floor(rate) + 1, Math.floor(rate) + 2].filter((n) => n <= 6);
  return up.length ? up : [Math.min(6, Math.max(1, Math.round(rate)))];
}

/**
 * 영역 하나의 올해 목표 후보(O-28, 플레이북 §4.3·C18 줄이기): 데이터 기준선이 있으면 「지금 → 목표」 설명을 붙이고,
 * 셀 수 있는 꼴(운동 횟수·체중 kg·월급 밖 수입·책·일기)을 먼저. 첫 후보가 추천(작게 시작 — Tiny Habits).
 */
export function areaGoalCandidates(area: string, facts: { text: string; source: string; sensitive?: boolean }[], year: number): Choice[] {
  const a = area.replace(/\s/g, "");
  const out: Choice[] = [];
  const fact = (re: RegExp) => facts.map((f) => groups(re.exec(f.text))).find((m): m is string[] => !!m);
  const weekly = (n: number) => ({ label: t("coreWork.planChatGoalWeeklyLabel", { n }), value: t("coreWork.planChatGoalWeeklyValue", { year, n }) });
  if (/건강|몸|운동/.test(a)) {
    const wk = fact(WEEKLY_RE);
    if (wk) {
      const r = Number(wk[1]);
      for (const n of weeklySteps(r)) out.push({ ...weekly(n), description: t("coreWork.planChatGoalWeeklyDesc", { rate: r, n }) });
    }
    const kg = fact(KG_RE);
    if (kg) {
      const now = Number(kg[1]);
      const goal = Math.round(now - 3);
      out.splice(1, 0, { label: t("coreWork.planChatGoalWeightLabel", { kg: goal }), value: t("coreWork.planChatGoalWeightValue", { year, kg: goal }), description: t("coreWork.planChatGoalWeightDesc", { now, kg: goal }) });
    }
    // 후보는 2~3개(O-28 평가: 「주 6회꼴」이면 후보가 하나뿐이었다) — 러닝 거리 기록이 있으면 10km 끝까지, 없으면 횟수
    const km = fact(KM_RE);
    if (out.length < 2 && km && Number(km[1]) < 10) out.push({ label: t("coreWork.planChatGoal10kLabel"), value: t("coreWork.planChatGoal10kValue", { year }), description: t("coreWork.planChatGoal10kDesc", { km: km[1]! }) });
    // 이미 주 6회꼴이면 더 올리지 않고 여유 있게 지키는 쪽을 둘째 후보로
    if (out.length < 2 && wk) {
      const lo = Math.max(1, Math.floor(Number(wk[1])) - 1);
      if (!out.some((c) => c.label === weekly(lo).label)) out.push({ ...weekly(lo), description: t("coreWork.planChatGoalWeeklyEasyDesc", { rate: wk[1]!, n: lo }) });
    }
    if (out.length < 2) out.push(weekly(2), { label: t("coreWork.planChatGoal100Label"), value: t("coreWork.planChatGoal100Value", { year }) });
  } else if (/돈|재정|경제|자산/.test(a)) {
    const side = fact(SIDE_RE);
    const n = side ? Math.max(4, Number(side[1]) * 4) : 4;
    out.push({ label: t("coreWork.planChatGoalSideLabel", { n }), value: t("coreWork.planChatGoalSideValue", { year, n }), ...(side ? { description: t("coreWork.planChatGoalSideDesc", { now: side[1]!, n }) } : {}) });
    out.push({ label: t("coreWork.planChatGoalSideLabel", { n: n * 2 }), value: t("coreWork.planChatGoalSideValue", { year, n: n * 2 }) });
  } else if (/배움|공부|학습|성장/.test(a)) {
    out.push(
      { label: t("coreWork.planChatGoalBooksLabel", { n: 12 }), value: t("coreWork.planChatGoalBooksValue", { year, n: 12 }) },
      { label: t("coreWork.planChatGoalBooksLabel", { n: 24 }), value: t("coreWork.planChatGoalBooksValue", { year, n: 24 }) },
    );
  } else if (/마음|정신|감정/.test(a)) {
    out.push(
      { label: t("coreWork.planChatGoalDiaryLabel", { n: 50 }), value: t("coreWork.planChatGoalDiaryValue", { year, n: 50 }) },
      { label: t("coreWork.planChatGoalDiaryLabel", { n: 100 }), value: t("coreWork.planChatGoalDiaryValue", { year, n: 100 }) },
    );
  } else if (/가족|부부|아이|육아/.test(a)) {
    out.push({ label: t("coreWork.planChatGoalOutingLabel"), value: t("coreWork.planChatGoalOutingValue", { year }) }, { label: t("coreWork.planChatGoalTripLabel"), value: t("coreWork.planChatGoalTripValue", { year }) });
  } else if (/취미|놀이|여가/.test(a)) {
    const h = fact(HOBBY_RE);
    if (h) out.push({ label: t("coreWork.planChatGoalHobbyLabel", { title: h[1]! }), value: t("coreWork.planChatGoalHobbyValue", { year, title: h[1]! }), description: t("coreWork.planChatGoalHobbyDesc", { n: h[2]! }) });
    out.push({ label: t("coreWork.planChatGoalContestLabel"), value: t("coreWork.planChatGoalContestValue", { year }) });
  } else if (/일|직장|커리어|업무/.test(a)) {
    out.push({ label: t("coreWork.planChatGoalWorkLabel"), value: t("coreWork.planChatGoalWorkValue", { year }) });
  }
  return out.filter((c) => validateGoal(c.value, year).ok).slice(0, 3).map((c) => (c.description ? c : withValueDescription(c)));
}

/** 보기 다듬기: 설명은 고르면 칸에 들어갈 글(value)과 같게 — 보기에 보이는 글과 적히는 글이 어긋나지 않게(O-26 보강) */
export const withValueDescription = (c: Choice): Choice => (c.value && c.value !== c.label ? { ...c, description: c.value } : { label: c.label, ...(c.value ? { value: c.value } : {}) });

/** 검사를 넘은 모습만(가설 칩 재료 — 「ㅇㅇ」 같은 말을 되쓰지 않게) */
const goodVisions = (ctx: ScriptContext) => ctx.visions.filter((v) => v.statement.trim() && validateVision(v.statement, v.area).ok);

/** 가설 칩(모델이 없을 때): 앞 답에서 끌어낸 것 먼저, 모자라면 영역 힌트. 값은 모두 그 칸 검사를 넘는 것만 */
export function scriptHypotheses(slot: SlotInfo, ctx: ScriptContext): Choice[] {
  if (slot.key.startsWith("vision:")) {
    const area = slot.area ?? "";
    const saved = ctx.saved.areas.find((a) => a.name === area && validateVision(a.vision, area).ok);
    const hints = (
      areaHints(area) ?? hintChoices(t("coreWork.planChatHintOther"))
    ).map((h) => ({ label: h.label, value: h.description ?? h.label }));
    return [...(saved ? [{ label: t("coreWork.planChatLastVision"), value: saved.vision }] : []), ...hints].slice(0, 3).map(withValueDescription);
  }
  if (slot.key === "direction") {
    const areaNames = ctx.visions.map((v) => v.area);
    const out: Choice[] = [];
    const vs = goodVisions(ctx);
    // 모습 글을 옮기지 않고 영역으로 묶는다(숫자·어색한 이음 없이): 「건강을 먼저 챙기며 산다」 · 둘이면 「건강과 가족을 함께 아끼며 산다」
    for (const v of vs.slice(0, 2)) {
      const area = pj(v.area, "을", "를"); // i18n-ignore — 한국어 조사
      out.push({
        label: t("coreWork.planChatDirFirstLabel", { area }),
        value: t("coreWork.planChatDirFirstValue", { area }),
      });
    }
    if (vs.length >= 2) {
      const [a1, a2] = [vs[0]!.area, vs[1]!.area];
      const first = pj(a1, "과", "와"); // i18n-ignore — 한국어 조사
      const second = pj(a2, "을", "를"); // i18n-ignore — 한국어 조사
      out.push({
        label: t("coreWork.planChatDirPairLabel", { first, second: areaLabel(a2) }),
        value: t("coreWork.planChatDirPairValue", { first, second }),
      });
    }
    // 지난번 방향은 지금 검사(1~2문장·숫자 없음)를 넘을 때만 — 고르면 같은 검사를 거친다
    if (ctx.saved.direction.trim() && validateDirection(ctx.saved.direction, areaNames).ok) out.unshift({ label: t("coreWork.planChatLastDirection"), value: ctx.saved.direction });
    const fill = [
      { label: t("coreWork.planChatDirFill1Label"), value: t("coreWork.planChatDirFill1Value") },
      {
        label: t("coreWork.planChatDirFill2Label"),
        value: t("coreWork.planChatDirFill2Value"),
      },
    ];
    for (const f of fill) if (out.length < 2) out.push(f);
    return out
      .filter((c) => validateDirection(c.value, areaNames).ok)
      .slice(0, 3)
      .map(withValueDescription);
  }
  if (slot.key === "goals") {
    // 기준선에서 한 칸 위(플레이북 §4.3): 운동 기록 「주 X회꼴」이 있으면 그 바로 위 둘
    const out: Choice[] = [];
    const wk = (ctx.facts ?? []).map((f) => groups(WEEKLY_RE.exec(f.text))).find((m): m is string[] => !!m);
    if (wk) {
      const r = Number(wk[1]);
      // 정수 기준선이면 「지금 주 6회꼴 → 주 6회」가 됐다(O-28 검토) — 늘 한 칸 위, 주 7회는 내지 않는다
      for (const n of weeklySteps(r))
        out.push({
          label: t("coreWork.planChatGoalWeeklyLabel", { n }),
          value: t("coreWork.planChatGoalWeeklyValue", { year: ctx.year, n }),
          description: t("coreWork.planChatGoalWeeklyDesc", { rate: r, n }),
        });
    }
    const fill = [
      { label: t("coreWork.planChatGoal100Label"), value: t("coreWork.planChatGoal100Value", { year: ctx.year }) },
      { label: t("coreWork.planChatGoalBooksLabel", { n: 12 }), value: t("coreWork.planChatGoalBooksValue", { year: ctx.year, n: 12 }) },
    ];
    for (const f of fill) if (out.length < 2) out.push(f);
    return out.filter((c) => validateGoal(c.value, ctx.year).ok).slice(0, 3);
  }
  return [];
}

/** 대본 질문 하나: {lead, question, choices}. 모델이 없거나 규칙을 어겼을 때 */
export function scriptTurn(slot: SlotInfo, mode: TurnMode, ctx: ScriptContext, userText = ""): Reply {
  const r = (lead: string | null, question: string, choices: Choice[] = []): Reply => ({ lead, question, target: slot.key, choices });
  const k = slot.key;
  const year = ctx.year;
  // 질문/메타: 반영 줄에 답 + 지금 칸 설명, 크게 보이는 질문은 다시 묻는 한 줄만
  if (mode === "reask") return r(t("coreWork.planChatReaskLead", { answer: reaskLead(userText), explain: slot.explain }), askLine(slot, ctx));
  if (mode === "gate") {
    const vs = ctx.visions.filter((v) => v.statement).length;
    // 다시 보일 때(gate 에서 답이 아닌 말): 2부가 무엇인지 한 문장 + 같은 보기
    const notBug = /(버그|버근|오류|에러|고장)|\b[Bb]ug\b|\b[Ee]rror\b/.test(userText) ? t("coreWork.planChatNotBug") : "";
    const again = squash(userText) ? t("coreWork.planChatGateAgain", { notBug, year }) : null;
    // 조작 낱말: 고르면 가는 값은 한국어 그대로(interview.ts gate 가 「2부」·「보류」·「여기까지」로 읽는다)
    return r(again ?? t("coreWork.planChatGateDone", { areas: ctx.visions.length, written: vs }), again ? t("coreWork.planChatGatePick") : t("coreWork.planChatGateNext"), [
      control(t("coreWork.planChatGateStart"), "2부 시작", t("coreWork.planChatGateStartDesc", { year })), // i18n-ignore — 조작 낱말(값)
      ...(ctx.heldInPhase1
        ? [
            control(t("coreWork.planChatGateHeld"), "보류한 칸 먼저", t("coreWork.planChatGateHeldDesc", { count: ctx.heldInPhase1 })), // i18n-ignore — 조작 낱말(값)
          ]
        : []),
      control(t("coreWork.planChatGatePause"), "오늘은 여기까지", t("coreWork.planChatGatePauseDesc")), // i18n-ignore — 조작 낱말(값)
    ]);
  }
  if (k === "areas") {
    // 맨손 「살펴볼 영역은 어디인가요?」 대신 기록 한 줄 + 보기(research-2 §5 「영역 고르기」). 보기는 decorate 가 붙인다
    const head = ctx.facts?.length ? ctx.facts.map((f) => f.text).join(" · ") : "";
    if (mode === "reframe" || mode === "hypotheses") return r(t("coreWork.planChatAreasReframeLead"), t("coreWork.planChatAreasReframeQ"));
    return r(
      [ctx.first ? t("coreWork.planChatIntro", { year }) : null, head ? t("coreWork.planChatAreasData", { facts: head }) : null].filter(Boolean).join(" ") || null,
      head ? t("coreWork.planChatAreasQData") : t("coreWork.planChatAreasQ"),
    );
  }
  if (k.startsWith("vision:")) {
    const area = slot.area ?? "";
    if (mode === "propose") {
      const st = scriptVision(ctx.notes ?? [], area);
      return st
        ? {
            ...r(t("coreWork.planChatVisionProposeLead"), t("coreWork.planChatVisionProposeQ", { area: areaLabel(area) }), [{ label: t("coreWork.planChatLooksGood"), value: st }]),
            proposal: st,
          }
        : r(null, t("coreWork.planChatVisionFutureQ", { area: areaLabel(area) }), areaSeq(area, ctx.facts ?? []).find((q) => FUTURE_Q_RE.test(q.question))?.choices ?? []);
    }
    if (mode === "reframe") {
      const seq = areaSeq(area, ctx.facts ?? []);
      const alt = seq[Math.min((ctx.notes?.length ?? 0) + 1, seq.length - 1)]!;
      return r(t("coreWork.planChatVisionReframeLead"), alt.question, alt.choices);
    }
    if (mode === "hypotheses") return r(null, t("coreWork.planChatAnyClose"), scriptHypotheses(slot, ctx));
    const seq = areaSeq(area, ctx.facts ?? []);
    const i = Math.min(ctx.notes?.length ?? 0, seq.length - 1);
    const one = seq[i]!;
    const saved = ctx.saved.areas.find((a) => a.name === area && a.vision.trim());
    // 지난 모습을 짚어도 데이터 줄은 남긴다(「그중 …」 질문이 데이터 줄을 가리킨다)
    const lead = i === 0 && saved ? [t("coreWork.planChatLastWrote", { text: shorten(saved.vision, 40) }), one.lead].filter(Boolean).join(" ") : (one.lead ?? null);
    return { ...r(lead, one.question, one.choices), ...(one.source ? { source: one.source } : {}) };
  }
  if (k === "direction") {
    if (mode === "reframe")
      return goodVisions(ctx).length >= 2
        ? r(
            t("coreWork.planChatDirReframeLead"),
            t("coreWork.planChatDirReframeQ"),
            goodVisions(ctx)
              .slice(0, 4)
              .map((v) => areaChoice(v.area)),
          )
        : r(t("coreWork.planChatDirReframeLead"), t("coreWork.planChatDirReframeQ2"), optsT(t("coreWork.planChatDirReframeQ2Opts")));
    const hyp = scriptHypotheses(slot, ctx);
    return r(goodVisions(ctx).length ? t("coreWork.planChatDirLead") : null, t("coreWork.planChatPickClose"), hyp);
  }
  if (k === "goals") {
    const ga = ctx.goalArea;
    const cands = ga ? areaGoalCandidates(ga, ctx.facts ?? [], ctx.year) : [];
    // 끝내기 보기: 값은 한국어 낱말 그대로(isFinishWord·interview.ts 가 읽는다)
    const finish: Choice = { label: t("coreWork.planChatEnough"), value: "이 정도면 돼요" }; // i18n-ignore — 조작 낱말(값)
    // 모르겠어요·귀찮아 뒤: 추천 하나를 내밀고 이대로·고치기·안 정하기(플레이북 C24-3) — 목표 칸을 닫지 않는다
    if (mode === "propose" && ga && cands[0])
      return {
        ...r(t("coreWork.planChatGoalProposeLead", { area: pj(ga, "은", "는") }), t("coreWork.planChatKeepThis"), [{ label: t("coreWork.planChatLooksGood"), value: cands[0].value! }]), // i18n-ignore — 한국어 조사
        proposal: cands[0].value!,
      };
    if (ga && cands.length && (mode === "ask" || mode === "more" || mode === "propose"))
      return r(
        mode === "ask" ? t("coreWork.planChatGoalAskLead", { year, area: pj(ga, "이에요", "예요") }) : t("coreWork.planChatGoalNextArea", { area: pj(ga, "이에요", "예요") }), // i18n-ignore — 한국어 조사
        t("coreWork.planChatGoalAskQ", { area: pj(ga, "은", "는"), year }), // i18n-ignore — 한국어 조사
        mode === "more" ? [...cands, finish] : cands,
      );
    if (mode === "more") return r(null, ctx.goals.length >= GOAL_SOFT_CAP - 1 ? t("coreWork.planChatGoalLastOne") : t("coreWork.planChatGoalOneMore"), [finish]);
    if (mode === "reframe")
      return r(
        t("coreWork.planChatGoalReframeLead"),
        goodVisions(ctx).length ? t("coreWork.planChatGoalReframeQ", { year }) : t("coreWork.planChatGoalReframeQ2", { year }),
        goodVisions(ctx)
          .slice(0, 4)
          .map((v) => areaChoice(v.area)),
      );
    const had = ctx.saved.yearGoals;
    return r(
      had.length ? t("coreWork.planChatGoalHadLead", { count: had.length, year }) : t("coreWork.planChatGoalFreshLead", { year }),
      t("coreWork.planChatGoalPickQ"),
      scriptHypotheses(slot, ctx),
    );
  }
  // 값은 한국어 낱말 그대로(interview.ts 가 「이대로 좋아요」로 읽는다)
  if (k === "measures") return r(t("coreWork.planChatMeasuresLead"), t("coreWork.planChatMeasuresQ"), [{ label: t("coreWork.planChatLooksGood"), value: "이대로 좋아요" }]); // i18n-ignore — 조작 낱말(값)
  // WOOP Outcome(O-28, 플레이북 C22): 장애물 앞에 바라는 결과를 그려 보기 — 한 번만
  if (k === "outcome") {
    const g = ctx.goals[0] ? t("coreWork.planChatOutcomeGoal", { goal: shorten(ctx.goals[0], 26) }) : t("coreWork.planChatOutcomeAnyGoal");
    return r(null, t("coreWork.planChatOutcomeQ", { goal: g, year }), optsT(t("coreWork.planChatOutcomeOpts")));
  }
  if (k.startsWith("obstacle:")) {
    const g = shorten(slot.goal ?? "", 30);
    if (mode === "plan") return r(null, t("coreWork.planChatPlanQ"), pairsT(t("coreWork.planChatPlanOpts")));
    if (mode === "reframe" || mode === "scene") return r(t("coreWork.planChatObstacleReframeLead"), t("coreWork.planChatObstacleReframeQ"));
    if (mode === "hypotheses") return r(null, t("coreWork.planChatObstacleHypQ"), pairsT(t("coreWork.planChatObstacleOpts")));
    // 한국어 조사(이/가)만 떼어 붙인다 — 영어는 빈 글
    const particle = language() === "ko" ? josa(g, "이", "가").slice(g.length) : ""; // i18n-ignore — 한국어 조사
    return r(null, t("coreWork.planChatObstacleQ", { goal: g, particle }), pairsT(t("coreWork.planChatObstacleOpts")));
  }
  return r(null, t("coreWork.planChatContinue"));
}

// ── 영역별 질문열(O-28, research-2 §5 — 구체 → 추상) ─────────────────────────────

interface SeqItem {
  lead?: string | null;
  question: string;
  choices: Choice[];
  /** 데이터로 짚은 질문이면 출처(화면의 작은 출처 줄) */
  source?: string;
}
/** 「가|나|다」 글을 보기로(이름만) */
const optsT = (raw: string): Choice[] => raw.split("|").map((x) => ({ label: x }));
/** 「이름|값‖이름|값」 글을 보기로 */
const pairsT = (raw: string): Choice[] =>
  raw.split("‖").map((pair) => {
    const [label, value] = pair.split("|");
    return { label: label!, value: value! };
  });
/** 사실 줄의 첫 마디(「지난 4주 운동 6번(…」 → 「지난 4주 운동 6번」) */
const head = (text: string): string => text.split(/[,(]/)[0]!.trim();
/** 질문열에서 척도·1년 뒤 장면 질문 찾기(한국어 꼴 | 영어 꼴) */
const SCALE_Q_RE = /10은|^If 10 is/;
const FUTURE_Q_RE = /(내년|1년 뒤)|next year|a year from now/;

/**
 * 영역 하나의 대본 질문열(플레이북 §3.1 깔때기): ① 최근 장면(데이터가 있으면 출처와 함께) ② 좋았던·힘들었던 때(C7·C8)
 * ③ 말로 끝을 정한 척도(C9) ④ 내년 이맘때 어느 하루(C10). 척도는 미래 장면보다 앞 — 마지막 답(미래 장면)이 모델 없는 초안의 재료.
 * 모델이 없을 때만 쓰는 바닥이고, 모델에는 같은 순서를 전략으로 준다. 「다른 것」 보기는 화면이 뺀다(글 칸이 늘 있다).
 */
export function areaSeq(area: string, facts: { text: string; source: string; sensitive?: boolean }[]): SeqItem[] {
  const f = facts.find((x) => !x.sensitive && !isEmptyFact(x.text));
  const seq = areaSeqRaw(area, facts).map((q) => (q.lead && f ? { ...q, source: f.source } : q));
  const scale = seq.findIndex((q) => SCALE_Q_RE.test(q.question));
  if (scale < 0) return seq;
  const [item] = seq.splice(scale, 1);
  const future = seq.findIndex((q) => FUTURE_Q_RE.test(q.question));
  seq.splice(future < 0 ? seq.length : future, 0, item!);
  return seq;
}

/** 질문열 한 칸: 글 묶음 열쇠의 질문 + 「|」로 나눈 보기(빈 글이면 보기 없음) */
const q = (question: string, choices = ""): SeqItem => ({ question, choices: choices ? optsT(choices) : [] });

function areaSeqRaw(area: string, facts: { text: string; source: string; sensitive?: boolean }[]): SeqItem[] {
  const f = facts.find((x) => !x.sensitive && !isEmptyFact(x.text));
  // 한국어 조사(을/를)는 한국어만 — 영어 글에는 자리표만 같고 조사가 없다
  const said = f ? t("coreWork.planChatSeqSaid", { source: language() === "ko" ? josa(f.source, "을", "를") : f.source.toLowerCase(), fact: head(f.text) }) : null; // i18n-ignore — 한국어 조사
  const a = area.replace(/\s/g, "");
  const scale = (question: string): SeqItem => q(question, t("coreWork.planChatSeqScaleOpts"));
  if (/건강|몸|운동/.test(a))
    return [
      f ? { lead: said, ...q(t("coreWork.planChatSeqHealthData")) } : q(t("coreWork.planChatSeqHealth1"), t("coreWork.planChatSeqHealth1Opts")),
      q(t("coreWork.planChatSeqHealth2"), t("coreWork.planChatSeqHealth2Opts")),
      q(t("coreWork.planChatSeqHealth3"), t("coreWork.planChatSeqHealth3Opts")),
      scale(t("coreWork.planChatSeqHealthScale")),
    ];
  if (/돈|재정|경제|자산/.test(a))
    return [
      // 평가하는 예/아니오(「잘 쓴 돈이었어요?」)가 아니라 하나를 꼽게(O-28 검토)
      f ? { lead: said, ...q(t("coreWork.planChatSeqMoneyData"), t("coreWork.planChatSeqMoneyDataOpts")) } : q(t("coreWork.planChatSeqMoney1"), t("coreWork.planChatSeqMoney1Opts")),
      q(t("coreWork.planChatSeqMoney2"), t("coreWork.planChatSeqMoney2Opts")),
      q(t("coreWork.planChatSeqMoney3"), t("coreWork.planChatSeqMoney3Opts")),
      scale(t("coreWork.planChatSeqMoneyScale")),
    ];
  if (/^일|직장|커리어|회사|업무/.test(a))
    return [
      f ? { lead: said, ...q(t("coreWork.planChatSeqWorkData")) } : q(t("coreWork.planChatSeqWork1"), t("coreWork.planChatSeqWork1Opts")),
      q(t("coreWork.planChatSeqWork2"), t("coreWork.planChatSeqWork2Opts")),
      q(t("coreWork.planChatSeqWork3"), t("coreWork.planChatSeqWork3Opts")),
    ];
  if (/가족|육아|집/.test(a))
    return [
      f ? { lead: said, ...q(t("coreWork.planChatSeqFamilyData")) } : q(t("coreWork.planChatSeqFamily1"), t("coreWork.planChatSeqFamily1Opts")),
      q(t("coreWork.planChatSeqFamily2"), t("coreWork.planChatSeqFamily2Opts")),
      q(t("coreWork.planChatSeqFamily3"), t("coreWork.planChatSeqFamily3Opts")),
    ];
  if (/배움|공부|학습|성장/.test(a))
    return [
      f ? { lead: said, ...q(t("coreWork.planChatSeqLearnData")) } : q(t("coreWork.planChatSeqLearn1"), t("coreWork.planChatSeqLearn1Opts")),
      q(t("coreWork.planChatSeqLearn2"), t("coreWork.planChatSeqLearn2Opts")),
      q(t("coreWork.planChatSeqLearn3"), t("coreWork.planChatSeqLearn3Opts")),
    ];
  if (/마음|정신|감정|스트레스/.test(a))
    return [
      q(t("coreWork.planChatSeqMind1"), t("coreWork.planChatSeqMind1Opts")),
      q(t("coreWork.planChatSeqMind2"), t("coreWork.planChatSeqMind2Opts")),
      q(t("coreWork.planChatSeqMind3"), t("coreWork.planChatSeqMind3Opts")),
      scale(t("coreWork.planChatSeqMindScale")),
    ];
  if (/취미|놀이|여가|운동/.test(a))
    return [
      f ? { lead: said, ...q(t("coreWork.planChatSeqHobbyData")) } : q(t("coreWork.planChatSeqHobby1"), t("coreWork.planChatSeqHobby1Opts")),
      q(t("coreWork.planChatSeqHobby2"), t("coreWork.planChatSeqHobby2Opts")),
      q(t("coreWork.planChatSeqHobby3"), t("coreWork.planChatSeqHobby3Opts")),
    ];
  const name = areaLabel(area);
  return [
    q(t("coreWork.planChatSeqOther1", { area: name })),
    q(t("coreWork.planChatSeqOther2", { area: name })),
    q(t("coreWork.planChatSeqOther3", { area: name }), t("coreWork.planChatSeqOther3Opts")),
  ];
}
/**
 * 모델 없이 쓰는 모습 초안: 1년 뒤 장면 답(있으면) 또는 들은 답 둘을 사용자 말 그대로 잇는다. 검사를 못 넘으면 null(그때는 한 번 더 묻는다).
 * 모델이 있을 때는 모델이 사용자 낱말로 2~3문장 초안을 쓴다(research-2 §6 ③).
 */
/**
 * 조각 답을 문장 끝으로(O-28 검토 — 「…찍혀 있으면.」이 초안이 됐다): 「있으면」→「있는 모습」, 「하면·되면」→「하는·되는 모습」,
 * 그 밖의 「~면」은 「~면 좋겠다」, 「~고·~서·~는데·~지만」으로 끊긴 말은 「~는 모습」으로 닫는다.
 */
// 한국어 어미 다듬기 — 한국어 글에만 맞는다(영어 글은 그대로 돌아온다)
export function asSentence(text: string): string {
  const x = text.trim();
  if (/있으면$/.test(x)) return x.replace(/있으면$/, "있는 모습"); // i18n-ignore — 한국어 어미 다듬기
  if (/없으면$/.test(x)) return x.replace(/없으면$/, "없는 모습"); // i18n-ignore — 한국어 어미 다듬기
  if (/(하|되)면$/.test(x)) return x.replace(/(하|되)면$/, "$1는 모습"); // i18n-ignore — 한국어 어미 다듬기
  if (/면$/.test(x)) return `${x} 좋겠다`; // i18n-ignore — 한국어 어미 다듬기
  if (/(고|서|는데|지만|도록)$/.test(x)) return `${neun(x.replace(/(고|서|는데|지만|도록)$/, ""))} 모습`; // i18n-ignore — 한국어 어미 다듬기
  return x;
}

/** 동사 줄기 + 「는」: ㄹ 받침은 떨어진다(놀 → 노는, 살 → 사는) */
function neun(stem: string): string {
  const ch = stem.slice(-1);
  const code = ch.charCodeAt(0) - 0xac00;
  if (code >= 0 && code <= 11171 && code % 28 === 8) return `${stem.slice(0, -1)}${String.fromCharCode(ch.charCodeAt(0) - 8)}는`; // i18n-ignore — 한국어 어미 다듬기
  return `${stem}는`; // i18n-ignore — 한국어 어미 다듬기
}

export function scriptVision(notes: { q: string; a: string }[], area: string): string | null {
  const answers = notes.map((n) => squash(n.a)).filter((a) => coreLen(a) >= 4 && !looksLikeNonAnswer(a));
  const scene = notes
    .filter((n) => /(내년|1년 뒤|이맘때)|next year|a year from now/.test(n.q))
    .map((n) => squash(n.a))
    .find((a) => coreLen(a) >= 4);
  const pick = scene ? [scene] : answers.slice(-2);
  const t = pick.map((a) => asSentence(a.replace(/[.!~]+$/, ""))).join(". ");
  if (!t) return null;
  const v = validateVision(`${t}.`, area);
  return v.ok ? v.value : null;
}

/** 질문/메타에 먼저 답하는 한 문장(대본) */
function reaskLead(userText: string): string {
  if (/(버그|버근|오류|에러|고장|이상|나한테 하는 말)|\b[Bb]ug\b|\b[Ee]rror\b/.test(userText)) return t("coreWork.planChatReaskBug");
  if (/(저장|어디에?\s*(들어|쓰))|\b[Ss]aved?\b/.test(userText)) return t("coreWork.planChatReaskSaved");
  if (/(추상|쉽게|어려|예(를|시))|\b(abstract|simpler|example|hard)\b/i.test(userText)) return t("coreWork.planChatReaskEasier");
  return t("coreWork.planChatReaskHard");
}

/** 지금 칸을 다시 묻는 한 줄(질문/메타 뒤) */
function askLine(slot: SlotInfo, ctx: ScriptContext): string {
  const k = slot.key;
  if (k === "areas") return t("coreWork.planChatAskAreas");
  if (k.startsWith("vision:")) return t("coreWork.planChatAskVision", { area: areaLabel(String(slot.area)) });
  if (k === "direction") return t("coreWork.planChatAskDirection");
  if (k === "goals") return t("coreWork.planChatAskGoals", { year: ctx.year });
  if (k === "measures") return t("coreWork.planChatAskMeasures");
  if (k.startsWith("obstacle:")) return t("coreWork.planChatAskObstacle");
  return t("coreWork.planChatAskContinue");
}

/** 단계 이름 */
export const yesNoGate = {
  isYes: isYesText,
  isPause: (t: string) => PAUSE_RE.test(t),
  isHeld: (t: string) => HELD_RE.test(t),
};
