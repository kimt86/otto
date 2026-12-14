// i18n-ignore-file — 매일 질문·일기 초안은 한국어 말 처리(은행 문장·조사·감정 낱말·모델 지시문)다. 영어 질문 은행은 따로 — open-items O-51 ②-2b.
// 밤 일기 초안(O-29, docs/ref/daily-questions-research.md §5 「일기 초안 규칙」).
// 일기는 OTTO 가 쓰는 글이 아니라 사용자 말을 모아 붙인 초안이고, 확정은 사용자가 한다(P11 — MindfulDiary 2024·Draxler 2024·Padmakumar 2024).
// - 재료: 저녁 답(뼈대) → 그날 기록(운동·몸·식사·달력·가계부·끝낸 할 일 — 사실 한 덩어리) → 안경이 들은 대화(요약 + 허락된 인용) → 아침 답(이어질 때).
// - 문장마다 출처(answer 내 답 · record 기록 · heard 들은 대화)를 단다. 편집 화면은 문장마다 출처를 보여 주고, 확정하면 출처 점은 사라진다.
// - 가드(checkSentence): 근거 없는 문장·출처에 없는 숫자·사용자가 하지 않은 감정·결론/교훈/다짐·긍정으로 다듬기·출처에 없는 인용을 버린다.
//   버린 문장은 그 출처의 규칙 문장으로 바꾸거나 뺀다. 그래서 모델이 무엇을 쓰든 초안의 모든 문장은 재료로 거슬러 갈 수 있다.
// - 인용(research §5.3): 남의 말은 하루 둘까지, 한 문장 이하. 남의 건강·돈·연애·가족 문제·험담·다툼 말은 후보에서 뺀다.
// - 길이: 600자 안팎(research §5.2 — 기록이 많아도 늘어놓지 않음). 넘치면 기록·들은 대화 문장부터 뺀다.
import { wallClock } from "@otto/shared/tz";
import { stem } from "../memory/facts.ts";
import { squash } from "../plan/interview-rules.ts";
import { byId } from "./bank.ts";
import { type DayFacts, won } from "./context.ts";
import { diaryLine, emotionStemsIn, tidy } from "./rules.ts";

export type SourceKind = "answer" | "record" | "heard" | "quote";
/** 화면에 보이는 출처 이름 */
export const SRC_LABEL: Record<"answer" | "record" | "heard", string> = { answer: "내 답", record: "기록", heard: "들은 대화" };

export interface DiarySource {
  id: string;
  kind: SourceKind;
  /** 출처 한 줄 이름(「저녁 질문」「운동 기록」「들은 대화 14:10」) */
  label: string;
  /** 재료 글(답·기록 사실·대화 요약·인용 문장) */
  text: string;
  /** 답이면 그 질문 */
  q?: string;
  /** 답이면 은행 id(일기 문장 틀) */
  qid?: string;
  /** 답 빈칸 값(일기 문장 틀) */
  vals?: Record<string, string>;
  /** 차례(아침 → 기록 → 들은 대화 → 저녁 → 내일) */
  order: number;
  /** 모델 없이 쓸 때의 문장(기록·들은 말 — 「달력:」 같은 머리말 없이) */
  line?: string;
}

export interface DraftSentence {
  text: string;
  src: "answer" | "record" | "heard";
  refs: string[];
  /** 들은 말을 따옴표로 옮긴 문장 */
  quote: boolean;
}

export const DIARY_MAX_CHARS = 600;
export const QUOTE_MAX = 2;

/** 인용 후보에서 빼는 말: 남의 건강·돈·연애·가족 문제·험담·다툼·비밀(research §5.3) */
const QUOTE_BLOCK_RE =
  /(병원|아파|아프|수술|진단|약\s*먹|암\b|임신|우울|정신과|상담\s*받|돈|월급|연봉|대출|빚|카드값|이자|주식|코인|얼마|만\s*원|이혼|헤어|사귀|연애|바람|남친|여친|애인|시댁|처가|장모|시어머니|싸웠|싸우|싸움|욕|미친|짜증나|재수\s*없|뒷담|험담|먼저\s*그랬|때렸|그만해|혼나|혼낼|울지\s*마|소리\s*질|비밀|기밀|비번|비밀번호|주민번호|계좌|전화번호|\d{3,}-\d{3,})/;
/** 인사·맞장구(인용할 내용이 없는 말) */
const SMALL_TALK_RE = /^(안녕|여보세요|네[\s,.!]|네$|예[\s,.!]|예$|아\s*네|감사|고맙|수고|잘\s*지내|반갑|그래요|맞아요|좋아요$|알겠|들어가세요|다음에\s*봬)/;
/** 따옴표로 옮길 만한 한 문장인가(짧고, 한 문장, 막힌 말·인사 없음) */
export function quotable(text: string): boolean {
  const t = squash(text);
  if (t.length < 8 || t.length > 60) return false;
  if (SMALL_TALK_RE.test(t)) return false;
  if (QUOTE_BLOCK_RE.test(t)) return false;
  if ((t.match(/[.!?。？](?=\s)/g) ?? []).length >= 1) return false;
  return /[가-힣]/.test(t);
}

const SLOT_KO: Record<string, string> = { breakfast: "아침", lunch: "점심", dinner: "저녁", snack: "간식" };

/** 그날 기록 → 사실 재료(평가 없이 숫자만 — 플레이북 C23, research §5.2 「숫자는 사실만」).
 * 달력 하나 + 「오늘 한 일」 한 줄(운동·식사·몸·지출·끝낸 할 일을 한 문장으로 — 숫자를 늘어놓지 않는다, Fable 판정 O-29). */
export function recordSources(f: DayFacts): DiarySource[] {
  const out: DiarySource[] = [];
  const timed = f.calendarToday.filter((e) => e.title);
  if (timed.length) {
    const items = timed.slice(0, 4);
    out.push({
      id: "r1",
      kind: "record",
      label: "달력",
      text: items.map((e) => `${e.time ? `${e.time} ` : ""}${e.title}`).join(", "),
      line: `${items.map((e) => e.title).join(", ")} 일정이 있었다.`,
      order: 21,
    });
  }
  const parts: string[] = [];
  const lines: string[] = [];
  const labels: string[] = [];
  if (f.workoutsToday.length) {
    const w = f.workoutsToday.map((x) => `${x.name}${x.minutes ? ` ${x.minutes}분` : ""}`).join(", ");
    parts.push(w);
    lines.push(`${w}을 했다`);
    labels.push("운동");
  }
  if (f.mealsToday.length) {
    const m = f.mealsToday.slice(0, 3).map((x) => `${SLOT_KO[x.slot] ?? ""} ${x.food}`.trim()).join(", ");
    parts.push(m);
    lines.push(`${m}을 먹었다`);
    labels.push("식사");
  }
  if (f.spendToday.length) {
    const total = f.spendToday.reduce((a, x) => a + x.amount, 0);
    const top = [...f.spendToday].sort((a, b) => b.amount - a.amount)[0]!;
    const what = top.memo || top.category;
    parts.push(`지출 ${f.spendToday.length}건 ${won(total)}(가장 큰 것 ${what} ${won(top.amount)})`);
    lines.push(f.spendToday.length > 1 ? `${won(total)}을 썼다(가장 큰 것은 ${what} ${won(top.amount)})` : `${what}에 ${won(total)}을 썼다`);
    labels.push("가계부");
  }
  if (f.todosDoneToday.length) {
    const t = f.todosDoneToday.slice(0, 2).join(", ");
    parts.push(`끝낸 할 일 ${t}`);
    lines.push(`${t}을 끝냈다`);
    labels.push("할 일");
  }
  if (f.weightToday !== null) {
    parts.push(`체중 ${f.weightToday}kg`);
    labels.push("몸");
  }
  if (parts.length) {
    const tail = f.weightToday !== null ? `${lines.length ? " " : ""}체중은 ${f.weightToday}kg.` : "";
    out.push({ id: "r2", kind: "record", label: `${labels.join("·")} 기록`, text: parts.join(" · "), line: `${lines.length ? `${lines.map((l, i) => (i < lines.length - 1 ? l.replace(/다$/, "고") : l)).join(", ")}.` : ""}${tail}`.trim(), order: 22 });
  }
  return out;
}

const hm = (iso: string) => {
  const d = wallClock(Date.parse(iso));
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

/** 들은 대화 → 요약 재료 + 인용 후보(대화마다 하나, 많아야 넷 — 모델이 둘까지 고른다) */
export function heardSources(f: DayFacts): DiarySource[] {
  const out: DiarySource[] = [];
  let n = 0;
  let q = 0;
  for (const t of f.heard) {
    if (t.summary) out.push({ id: `h${++n}`, kind: "heard", label: `들은 대화 ${hm(t.at)}`, text: t.summary.slice(0, 140), order: 40 + n });
    // 인사·맞장구가 아니라 내용 있는 말 — 인용할 만한 말 가운데 가장 긴 것, 말한 사람(화자 번호)을 붙인다
    const line = [...t.lines].filter((l) => quotable(l.text)).sort((a, b) => b.text.length - a.text.length)[0];
    if (line && q < 4) {
      // 화자 번호(「화자 1」)는 기계 말이라 일기에 쓰지 않는다 — 누구인지 모르면 「…라는 말을 들었다」(Fable 재판정)
      out.push({ id: `q${++q}`, kind: "quote", label: `들은 말 ${hm(t.at)}`, text: squash(line.text), line: `${hm(t.at)}에 「${squash(line.text).replace(/[.。]$/, "")}」라는 말을 들었다.`, order: 40 + n + 0.5 });
    }
  }
  return out;
}

/** 답 재료(질문 + 답, 은행 일기 틀) */
export interface AnswerInput {
  id: number;
  slot: "morning" | "evening";
  qid: string;
  q: string;
  answer: string;
  vals: Record<string, string>;
  followup: boolean;
}

/** 답 → 재료. 「모르겠어요·없음·건너뜀」은 재료가 아니다. 한 줄(E-34)이 맨 앞, 내일 걸음이 맨 끝 */
export function answerSources(answers: AnswerInput[]): DiarySource[] {
  // 쓸 만한 답: 「없음·몰라」가 아니거나, 그 보기에 따로 일기 문장이 있는 것(E-42 「없었다」 → 「편했던 사람이 없었다」)
  const good = (a: AnswerInput) => {
    const t = squash(a.answer);
    const item = byId(a.qid.replace(/\.f$/, ""));
    const by = a.qid.endsWith(".f") ? item?.followUp.ask?.diaryBy : item?.diaryBy;
    if (by?.[t]) return true;
    return (/\d/.test(t) || t.replace(/[\s.,!?…~]/g, "").length >= 2) && !(/^(없음|없어|없었|몰라|모르겠|패스|글쎄|ㅇㅇ)/.test(t) && t.length <= 8); // 「몰라 오늘 진짜 힘들었다」는 답이다
  };
  // 아침 답(계획·다짐)은 따로 쓰지 않는다 — 저녁 질문이 이어 물었으면(M-7 → E-15) 그 저녁 문장 틀이 같이 쓴다(Fable 판정 O-29).
  // 다만 저녁에 쓸 답이 없는 날은 아침 답이라도 쓴다(답한 날엔 초안이 있어야 한다 — Fable 재판정).
  let keep = answers.filter((a) => (a.slot !== "morning" || a.qid === "m13_gentle_line") && good(a));
  if (!keep.length) keep = answers.filter(good);
  return keep.map((a) => {
    const order =
      a.qid === "e34_one_line" || a.qid === "m13_gentle_line" ? 0 : a.slot === "morning" ? 10 + a.id / 1e6 : /^e(25|22|38)_/.test(a.qid) || /내일/.test(a.q) ? 90 + a.id / 1e6 : 60 + a.id / 1e6;
    return { id: `a${a.id}`, kind: "answer" as const, label: a.slot === "morning" ? "아침 질문" : a.followup ? "이어 물음" : "저녁 질문", text: squash(a.answer), q: a.q, qid: a.qid, vals: a.vals, order };
  });
}

// ── 가드 ─────────────────────────────

/** 일기에 붙여도 되는 이음말·뼈대 말(OTTO 가 이은 말 — 접속·순서만 허용, research §5.2) */
const GLUE = new Set(
  "오늘 하루 가장 제일 그리고 그래서 그런데 그러다 그때 그날 아침 아침에 점심 저녁 저녁에 밤 밤에 내일 내일은 했다 했고 있었다 있었고 갔다 왔다 나는 내가 나 다시 또 조금 좀 정도 것 거 일 때 중 쪽 동안 다음 뒤 앞 먼저 끝나고 하고 하기로 했다 기분은 기분 들은 말 대화 이야기 얘기 했다고 라고 한다 하는 하다 하면 했던 됐다 되었다 이다 였다 이었다 같다 것은 건 데 에서 에 은 는 이 가 을 를 와 과 도 만 처럼 보다 한 두 세 번 회 개 건 분 시 원 만 km kg 체중 지출 운동 기록 달력 식사 할 정한 정했다 남은 작은 오늘은 오늘도 해서 했지만 했는데 하려다 라는 라고 이라는 이라고 친구라면 해 줬을 거다 말을 말이 들었다 들었고 말했다 하더라 한다고 했다며"
    .split(" "),
);

/** 결론·교훈·다짐·포장(사용자가 말하지 않았으면 금지 — MindfulDiary 사례, research §5.2) */
const CONCLUSION_RE =
  /(^그래도\s|해야겠|해야지|해야\s*한다|하자\.|하자$|할\s*것이다|할\s*거다|겠다[.!]?$|겠지[.!]?$|깨달|배웠|교훈|앞으로는|다짐|소중한|소중했|의미\s*있는|의미있는|값진|보람찬|알찬\s*하루|감사한\s*하루|뜻깊|행복한\s*하루|좋은\s*하루|최고의\s*하루|성장|한\s*걸음\s*더|잊지\s*말|힘을\s*내|화이팅|파이팅)/;

const numbersIn = (t: string): string[] => [...t.replace(/,(?=\d{3})/g, "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
const contentWords = (t: string): string[] =>
  t
    .replace(/「[^」]*」|“[^”]*”|"[^"]*"/g, " ")
    .split(/[\s,.!?·…:;()「」"'’”~\-]+/)
    .filter((w) => !GLUE.has(w))
    .map((w) => stem(w))
    .filter((w) => /[가-힣]/.test(w) && !/^\d/.test(w) && w.length >= 2 && !GLUE.has(w));

// ── 낱말 원형 맞추기(O-29 평가 뒤: 「먹었다·뛰었고·김치찌개였고」처럼 꼴만 바뀐 같은 낱말이 가드에 걸려 초안이 딱딱해졌다) ──

/** 떼어 볼 끝(조사·어미·이다) — 긴 것부터 */
const SUFFIXES = [
  "이었는데", "이었지만", "했었는데", "했었다", "했었고", "하였다", "했는데", "했지만", "었는데", "었지만", "았는데", "았지만", "였는데", "였지만",
  "이었다", "이었고", "이었어", "이었던", "이라서", "이라고", "이라는",
  "했다", "했고", "했어", "했음", "했던", "하고", "해서", "해도", "하며", "한다", "하는", "하면", "하다", "했네",
  "었다", "었고", "었어", "었음", "었던", "았다", "았고", "았어", "았음", "았던", "였다", "였고", "였어", "였음", "였던",
  "에서", "에게", "으로", "이랑", "까지", "부터", "처럼", "보다", "마다", "이나", "이다", "이고", "라서", "라고", "라는",
  "는데", "지만", "면서", "니까", "어서", "아서", "으며", "으면", "다가", "고서", "려고", "려다",
  "에는", "로는", "값", "엔", "로", "랑", "은", "는", "이", "가", "을", "를", "도", "만", "에", "와", "과", "의", "고", "다", "음", "게", "지", "던", "서", "며", "면", "네", "요",
].sort((a, b) => b.length - a.length);

const JONG_SS = 20; // 받침 ㅆ
/** 「썼·봤·갔·됐·했·줬」 → 줄기 후보(쓰·보·가·되·하·주) */
function unContract(syl: string): string[] {
  const c = syl.charCodeAt(0) - 0xac00;
  if (c < 0 || c > 11171 || c % 28 !== JONG_SS) return [];
  const lead = Math.floor(c / 588);
  const vowel = Math.floor((c % 588) / 28);
  const mk = (v: number) => String.fromCharCode(0xac00 + lead * 588 + v * 28);
  // 모음: ㅏ0 ㅐ1 ㅓ4 ㅕ6 ㅘ9 ㅙ10 ㅝ14 ㅡ18 ㅣ20 ㅗ8 ㅚ11 ㅜ13
  const out = [mk(vowel)];
  if (vowel === 4) out.push(mk(18)); // 썼 → 써 → 쓰
  if (vowel === 6) out.push(mk(20)); // 켰 → 켜 → 키
  if (vowel === 9) out.push(mk(8)); // 봤 → 보
  if (vowel === 14) out.push(mk(13)); // 줬 → 주
  if (vowel === 10) out.push(mk(11)); // 됐 → 되
  if (vowel === 1) out.push(mk(0)); // 했 → 하
  return out;
}

/** 낱말 하나의 원형 후보(낱말 그대로 + 끝을 뗀 것 + 줄인 꼴 푼 것) */
export function lemmas(word: string): string[] {
  const w = word.replace(/^[^가-힣a-zA-Z0-9]+|[^가-힣a-zA-Z0-9]+$/g, "");
  const out = new Set<string>([w]);
  let cur = [w];
  for (let pass = 0; pass < 3; pass++) {
    const next: string[] = [];
    for (const t of cur) {
      for (const sfx of SUFFIXES) {
        if (t.length > sfx.length && t.endsWith(sfx)) {
          const base = t.slice(0, -sfx.length);
          if (!out.has(base)) next.push(base);
          out.add(base);
        }
      }
      const last = t.at(-1);
      if (last) for (const u of unContract(last)) {
        const base = t.slice(0, -1) + u;
        if (!out.has(base)) next.push(base);
        out.add(base);
      }
    }
    cur = next;
  }
  return [...out].filter((x) => /[가-힣]/.test(x));
}

/** 기록 종류마다 그 기록을 말할 때 붙는 움직씨 줄기(「제육볶음을 먹었다」의 먹 — 재료 글에 없어도 그 기록의 뜻) */
const RECORD_VERBS: [RegExp, string[]][] = [
  [/운동/, ["뛰", "달리", "치", "하", "걷", "운동", "탔", "타"]],
  [/식사/, ["먹", "마시"]],
  [/가계부/, ["쓰", "내", "사", "샀"]],
  [/달력/, ["가", "오", "다녀오", "있", "만나", "보"]],
  [/몸/, ["재", "나오"]],
  [/할\s*일/, ["끝내", "하", "마치"]],
  [/들은|대화|말/, ["듣", "말하", "이야기하", "얘기하", "하"]],
];

/** 문장 낱말이 재료에 있나 — 원형 후보 하나라도 재료 글(띄어쓰기 뺀 것)에 있거나, 한 글자 줄기면 재료 낱말 원형과 같을 때 */
function foundIn(word: string, hay: string, srcLemmas: Set<string>): boolean {
  for (const l of lemmas(word)) {
    if (l.length >= 2 && hay.includes(l)) return true;
    if (srcLemmas.has(l)) return true;
  }
  return false;
}

/** 원형 맞추기용 내용 낱말(끝을 떼지 않은 낱말 — 뗄 것은 lemmas 가 후보로 만든다) */
const rawContentWords = (t: string): string[] =>
  t
    .replace(/「[^」]*」|“[^”]*”|"[^"]*"/g, " ")
    .split(/[\s,.!?·…:;()「」"'’”~\-]+/)
    .filter((w) => w && !GLUE.has(w) && /[가-힣]/.test(w) && !/^\d/.test(w))
    .filter((w) => !lemmas(w).some((l) => GLUE.has(l)) || w.length > 3)
    .filter((w) => w.length >= 2);

export interface SentenceCheck {
  ok: boolean;
  why: string | null;
}

/**
 * 문장 하나 검사 — 근거(refs)로 거슬러 갈 수 있나.
 * ① refs 가 있고 모두 있는 재료 ② 숫자는 재료에 있는 숫자만 ③ 감정 낱말은 재료(답·질문)에 있는 것만 ④ 결론·교훈·다짐·포장 금지(재료에 같은 말이 없으면)
 * ⑤ 내용 낱말의 60% 이상이 재료에 있음 ⑥ 따옴표 안 글은 들은 말·답 재료의 글 그대로, 한 문장.
 */
export function checkSentence(s: { text: string; refs: string[] }, sources: Map<string, DiarySource>, o: { lemma?: boolean } = {}): SentenceCheck {
  const text = squash(s.text);
  if (!text) return { ok: false, why: "빈 문장" };
  if (text.length > 200) return { ok: false, why: "문장이 김" };
  if (!s.refs.length) return { ok: false, why: "근거 없음" };
  const refs = s.refs.map((r) => sources.get(r));
  if (refs.some((r) => !r)) return { ok: false, why: "없는 근거" };
  // 기계 말(화자 번호)은 쓰지 않는다
  if (/화자\s*\d/.test(text)) return { ok: false, why: "화자 번호" };
  // 거리두기 답은 「친구라면 「…」라고 해 줬을 거다」 꼴로만 — 내 말로 바꿔 적으면 뜻이 바뀐다(「…힘들었겠다」 → 「…힘들었다」, Fable 재판정)
  if (refs.some((r) => r!.qid === "e28_distancing") && !/친구라면\s*「[^」]+」/.test(text)) return { ok: false, why: "거리두기 답의 꼴" };
  let src = refs.map((r) => `${r!.label} ${r!.text} ${r!.q ?? ""} ${r!.vals ? Object.values(r!.vals).join(" ") : ""}`).join(" ");
  // 같은 뜻의 다른 꼴: 「수 5.2km 러닝」의 수 = 수요일, 「19:30」 = 오후·저녁 7시 30분(재료에 이미 있는 값만 바꿔 적는다)
  src += ` ${[...src.matchAll(/(?:^|\s)([월화수목금토일])(?=\s)/g)].map((m) => `${m[1]}요일`).join(" ")}`;
  src += ` ${[...src.matchAll(/\b(1[3-9]|2[0-3]):([0-5]\d)\b/g)].map((m) => `${Number(m[1]) - 12}시 ${Number(m[2])}분`).join(" ")}`;
  const srcNums = new Set(numbersIn(src));
  const badNum = numbersIn(text).find((n) => !srcNums.has(n) && !srcNums.has(String(Number(n))));
  if (badNum) return { ok: false, why: `재료에 없는 숫자(${badNum})` };
  const added = emotionStemsIn(text).filter((e) => !src.includes(e));
  if (added.length) return { ok: false, why: `넣지 않은 감정(${added.join("·")})` };
  const concl = CONCLUSION_RE.exec(text);
  if (concl && !src.includes(concl[0].replace(/[.!]$/, ""))) return { ok: false, why: `결론·다짐(${concl[0]})` };
  const lemma = o.lemma ?? true;
  const words = lemma ? rawContentWords(text) : contentWords(text);
  if (words.length) {
    const hay = src.replace(/\s+/g, "");
    const srcLemmas = new Set<string>();
    if (lemma) {
      for (const t of src.split(/[\s,.!?·…:;()「」"'’”~\-]+/)) for (const l of lemmas(t)) srcLemmas.add(l);
      for (const r of refs) for (const [re, verbs] of RECORD_VERBS) if (re.test(r!.label)) verbs.forEach((v) => srcLemmas.add(v));
    }
    const found = words.filter((w) => (lemma ? foundIn(w, hay, srcLemmas) : hay.includes(w) || hay.includes(w.slice(0, Math.max(2, w.length - 1)))));
    if (found.length / words.length < 0.6) return { ok: false, why: `재료에 없는 말(${words.filter((w) => !found.includes(w)).slice(0, 3).join("·")})` };
  }
  for (const m of text.matchAll(/「([^」]+)」|“([^”]+)”|"([^"]+)"/g)) {
    const inner = squash(m[1] ?? m[2] ?? m[3] ?? "");
    // 들은 말·답 글 그대로, 또는 질문에 이미 「」로 있던 이름(목표·일정 — 「테니스 24번 치기」)
    const ok = refs.some((r) => ((r!.kind === "quote" || r!.kind === "answer") && squash(r!.text).includes(inner)) || (r!.kind === "answer" && (r!.q ?? "").includes(`「${inner}」`)));
    if (!ok && inner.length > 3) return { ok: false, why: "재료에 없는 인용" };
  }
  return { ok: true, why: null };
}

const srcOf = (refs: (DiarySource | undefined)[]): DraftSentence["src"] => {
  const k = refs.find(Boolean)?.kind ?? "answer";
  return k === "quote" ? "heard" : k;
};

/** 재료 하나 → 규칙 문장(모델이 없거나 모델 문장이 가드에 걸렸을 때) */
export function ruleSentence(s: DiarySource): DraftSentence {
  if (s.kind === "answer") {
    const item = s.qid ? byId(s.qid.replace(/\.f$/, "")) : undefined;
    const text = item ? diaryLine(s.qid!, s.text, s.vals ?? {}) : /[.!?。…」]$/.test(s.text) ? s.text : `${s.text}.`;
    return { text, src: "answer", refs: [s.id], quote: false };
  }
  if (s.kind === "quote") return { text: tidy(s.line ?? `「${s.text.replace(/[.。]$/, "")}」라는 말을 들었다.`), src: "heard", refs: [s.id], quote: true };
  if (s.kind === "heard") return { text: tidy(/[.!?。]$/.test(s.text) ? s.text : `${s.text}.`), src: "heard", refs: [s.id], quote: false };
  return { text: tidy(s.line ?? `${s.text}.`), src: "record", refs: [s.id], quote: false };
}

/** 규칙만으로 쓴 초안(모델 없음): 한 줄 → 아침 → 기록 → 들은 대화(인용 둘까지) → 저녁 → 내일 */
export function ruleDraft(sources: DiarySource[]): DraftSentence[] {
  let quotes = 0;
  const out: DraftSentence[] = [];
  for (const s of [...sources].sort((a, b) => a.order - b.order)) {
    if (s.kind === "quote" && quotes >= QUOTE_MAX) continue;
    if (s.kind === "quote") quotes++;
    out.push(ruleSentence(s));
  }
  return capLength(out);
}

/** 600자 안으로: 기록 → 들은 대화 → 인용 순으로 뒤에서부터 뺀다(답은 끝까지 지킨다) */
export function capLength(list: DraftSentence[], max = DIARY_MAX_CHARS): DraftSentence[] {
  const out = [...list];
  const len = () => out.reduce((n, s) => n + s.text.length + 1, 0);
  for (const kind of ["record", "heard"] as const) {
    for (let i = out.length - 1; i >= 0 && len() > max; i--) if (out[i]!.src === kind) out.splice(i, 1);
  }
  while (len() > max && out.length > 1) out.pop();
  return out;
}

/**
 * 모델이 쓴 문장들 → 가드를 넘은 문장만. 걸린 문장은 첫 근거의 규칙 문장(아직 안 쓴 재료면)으로 바꾼다.
 * 인용은 둘까지(셋째부터는 문장째 뺀다). 모델이 빠뜨린 답 재료는 규칙 문장으로 제자리에 넣는다(사용자 말을 잃지 않게).
 */
export function guardDraft(
  raw: { text: string; refs: string[] }[],
  sources: DiarySource[],
  o: { lemma?: boolean } = {},
): { sentences: DraftSentence[]; dropped: { text: string; why: string }[] } {
  const map = new Map(sources.map((s) => [s.id, s]));
  const used = new Set<string>();
  const dropped: { text: string; why: string }[] = [];
  const out: (DraftSentence & { order: number })[] = [];
  let quotes = 0;
  for (const r of raw) {
    const refs = (r.refs ?? []).filter((x) => typeof x === "string");
    const c = checkSentence({ text: r.text, refs }, map, o);
    const rs = refs.map((x) => map.get(x));
    const isQuote = rs.some((x) => x?.kind === "quote") && /「|“|"/.test(r.text);
    if (c.ok && !(isQuote && quotes >= QUOTE_MAX)) {
      if (isQuote) quotes++;
      refs.forEach((x) => used.add(x));
      out.push({ text: tidy(squash(r.text)), src: srcOf(rs), refs, quote: isQuote, order: Math.min(...rs.map((x) => x?.order ?? 50)) });
      continue;
    }
    dropped.push({ text: r.text, why: c.why ?? "인용이 둘을 넘음" });
    const first = rs.find((x) => x && !used.has(x.id) && !(x.kind === "quote" && quotes >= QUOTE_MAX));
    if (first) {
      if (first.kind === "quote") quotes++;
      used.add(first.id);
      out.push({ ...ruleSentence(first), order: first.order });
    }
  }
  for (const s of sources) if (s.kind === "answer" && !used.has(s.id)) out.push({ ...ruleSentence(s), order: s.order });
  out.sort((a, b) => a.order - b.order);
  return { sentences: capLength(out.map(({ order: _o, ...s }) => s)), dropped };
}

/** 확정할 본문(문장들을 한 문단으로 — 출처 점은 빠진다) */
export const bodyOf = (sentences: { text: string }[]): string =>
  sentences
    .map((s) => squash(s.text))
    .filter(Boolean)
    .join(" ");

/** E-13 기분 낱말 → 일기 기분 칸 제안(나날로그 MOODS 중 — 제안만, 사용자가 고친 값을 쓴다) */
export const MOOD_OF: Record<string, string> = { 홀가분: "😌", 뿌듯: "😊", 평온: "🙂", "그저 그럼": "😐", 지침: "😴", 답답: "😣" };
