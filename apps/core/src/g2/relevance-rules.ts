// 상시 청취 ④ 폐기 판단 — 규칙 단계(모델 호출 없음). Omi(MIT) backend/utils/conversations/relevance_rules.py(커밋 e983fef)를 옮기고 한국어를 더했다.
// i18n-ignore-file — 한국어 말 처리(낱말 목록·정규식·조사)뿐(O-51 ②-2b).
// 결과: "keep" | "discard" | null(모델이 판단). 원칙(Omi 그대로, 우선순위 순):
//   1. 잘못 버리면 사용자가 되찾을 게 사라진다 → discard 는 "되찾을 내용이 확실히 없을 때"만(추임새·맞장구·인사·마이크 시험).
//      내용어·숫자·시간 표현·할 일 말·이름으로 보이는 대문자·규칙이 못 읽는 글자가 하나라도 있으면 막는다. 애매하면 null.
//      "네/예/아니요/yes/no" 단독은 추임새가 아니라 대답 → 모델로.
//   2. 길이(말한 시간)는 버릴 이유가 아니다("엄마한테 5시 전에 전화" 같은 짧은 말도 중요).
//   3. 글만 보는 순수 함수.
// 한국어: 어절은 조사·어미가 붙어 "기능어만"을 가려내기 어렵다 → 추임새만으로 된 경우만 규칙으로 버리고, 나머지는 모델로.
// Omi 실측(영어 286개): keep 오폐기 0, 쓰레기 94개 중 44개를 모델 없이. 한국어 사전은 사용자 실기록으로 검증할 것.

export type Verdict = "keep" | "discard";

/** 규칙이 바뀌면 올린다(저장된 판단이 어느 규칙인지 알게) */
export const RULES_VERSION = 1;

const words = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

// ── 영어(Omi 그대로) ──
const FILLER_WORDS = words(`
  mm mmm mhm mmhm hmm hm hmmm hmmh mmh hmmmh hmmmmm uh uhh um umm huh ah ahh
  oh ohh ooh eh er erm ha haha hahaha heh hehe lol aha whoa wow ugh oops ow
  yeah yea ya yah yep yup yeh okay ok k kay alright allright
  aight right sure cool nice great good fine wow hey hi hello yo bye goodbye
  thanks thank ty sorry pardon please bro dude man guys exactly totally
  absolutely definitely indeed perfect awesome amazing true correct`);

const MULTILINGUAL_FILLER_WORDS = words(`
  ừ ờ ừm ừa dạ vâng ja jo ne nee oui ouais si sí vale bueno da ага угу да
  нет ну ок окей`);

const FUNCTION_WORDS = words(`
  i me my mine myself you your yours yourself he him his she her hers it its
  itself we us our ours they them their theirs this that these those there
  here someone something anything everything nothing anyone everyone somebody
  anybody everybody nobody somewhere anywhere
  i'm i've i'll i'd you're you've you'll you'd he's she's it's it'll we're
  we've we'll they're they've they'll that's there's here's what's who's
  where's how's let's don't doesn't didn't can't cannot won't wouldn't
  couldn't shouldn't isn't aren't wasn't weren't haven't hasn't hadn't ain't
  gonna wanna gotta kinda sorta dunno lemme gimme y'all 're 's 'm 've 'll 'd
  a an the is am are was were be been being do does did doing done have has
  had having will would can could shall may might not
  and or but so if then because cause cuz than as though although while
  of to in on at for with about from by into onto over under up down out off
  after
  back through around away along
  just like really actually basically literally honestly seriously well also
  too very only even still again already maybe probably perhaps kind sort
  quite pretty rather anyway anyways whatever whenever however somehow
  what why how where who whom whose which when
  all some any more most much many few little lot lots bit both each every
  other another same different else such own enough
  get gets got gotten getting go goes going went gone come comes coming came
  know knew known think thinking thought mean means meant guess say says
  saying said tell told see sees seeing saw seen look looking looked want
  wants wanted let make makes made take takes took taken give gave put feel
  felt try trying tried keep kept stay wait hold stop mind gives giving given
  talk talks talking talked agree agreed one ones
  thing things stuff way time times
  bad wrong crazy weird fun funny interesting easy hard better best worse
  worst big small real sad happy boring
  now yet ever never always sometimes often
  oh god gosh jeez geez`);

const MIC_CHECK_WORDS = words(`
  test testing tested check checking mic microphone hear me can you one two
  three four five 1 2 3 4 5 hello is this a it working works on`);
const MIC_CHECK_MAX_TOKENS = 20;

const EXPLICIT_REMINDER_RE =
  /\b(?:remind me|don'?t forget|do not forget|remember to|note to self|make a note|take a note|set (?:a|an) (?:reminder|alarm|timer)|add (?:it |this |that )?to (?:my|the) (?:list|calendar|to-?do))\b/i;

/** 한자·가나 맞장구 글자(한글은 따로) */
const CJK_FILLER_CHARS = new Set([..."嗯啊哦噢喔呃额恩唉哎诶欸嘿喂哈呵呀吧嘛呢啦了的对好是行", ..."はいええうんあそうね"]);
const CAPITALISED_HOMOGRAPHS = new Set(["May", "Will", "Bill", "Mark", "Sue", "Pat"]);

const FUNCTION_ONLY_MAX_TOKENS = 25;
/** 이보다 많으면 모델에 묻지 않고 남긴다(한국어는 어절, 영어는 낱말) */
export const KEEP_WORD_COUNT = 100;
const CJK_CHARS_PER_WORD = 1.5;

const ELONGATED_FILLER_RE = /^(?:m+|h+m+|m+h+m+|u+h+|u+m+|a+h+|o+h+|e+h+|h?(?:a+h+)+a*|(?:ha)+h?|(?:he)+h?)$/;

// ── 한국어(새로) ──
/**
 * 추임새·맞장구·인사·감탄만(어절 하나 그대로). "네·예·아니요"는 대답이라 넣지 않는다(Omi: yes/no 단독은 모델로).
 * 사용자 실기록으로 다듬을 것.
 */
const KO_FILLER_WORDS = words(`
  응 웅 엉 어 음 으음 흠 아 오 와 우와 헐 헉 허 하 호 에이 아이고 어머 어머나 앗 아하 오호 이야 우와아
  그래 그래요 그래그래 그렇지 그렇죠 그치 그쵸 맞아 맞아요 맞네 맞네요 맞지 맞죠 그럼 그럼요 당연하지 당연하죠
  진짜 진짜요 정말 정말요 대박 와우 오케이 오키 좋아 좋아요 좋네 좋네요 좋지 좋죠 알겠어 알겠어요 알겠습니다 알았어 알았어요
  안녕 안녕하세요 안녕히 안녕히가세요 안녕히계세요 반가워 반가워요 반갑습니다 수고 수고하세요 수고하셨습니다
  고마워 고마워요 고맙습니다 감사 감사해요 감사합니다 미안 미안해 미안해요 죄송 죄송해요 죄송합니다 실례합니다
  어어 음음 아아 오오 네네네 예예 그래그래요 됐어 됐어요 그러네 그러네요 그러게 그러게요 그죠 글쎄 글쎄요`);
/** 대답(단독이면 모델로, 추임새와 섞이면 추임새처럼 본다) */
const KO_ANSWER_WORDS = words(`네 예 넵 넹 네네 아니 아니요 아니오 아뇨 yes no nope`);
/** 웃음·울음 자모, 늘인 감탄("아아아", "음음음", "하하하"). NFKC 가 ㅋ(호환 자모)을 ᄏ(첫소리 자모)로 바꾸므로 둘 다 */
const KO_ELONGATED_RE = /^(?:[ㅋㅎㅠㅜ\u110f\u1112\u1172\u116e]+|아+|어+|음+|으+음*|흠+|오+|와+|헐+|(?:하)+|(?:허)+|(?:호)+|(?:헤)+|(?:히)+|(?:크)+|(?:흐)+)$/;
const KO_MIC_WORDS = words(`마이크 테스트 테스트중 시험 들려 들려요 들리세요 들리나 들리니 하나 둘 셋 넷 일 이 삼 아 아아 아아아 잘`);
const KO_REMINDER_RE =
  /(?:잊지\s*말|까먹지\s*말|기억해\s*(?:둬|줘|놔)|메모해|적어\s*(?:둬|놔|줘)|리마인드|알림\s*(?:맞춰|설정|해\s*줘)|알람\s*(?:맞춰|설정)|일정에\s*(?:넣|추가)|캘린더에|할\s*일에\s*(?:넣|추가))/;

const TOKEN_RE = /[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*|'(?:re|s|m|ve|ll|d)\b/gu;
const SENTENCE_BREAK_RE = /[.!?。！？…]+/;

const isHangul = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  return (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0x3131 && cp <= 0x318e) || (cp >= 0x1100 && cp <= 0x11ff);
};
const isCjk = (ch: string) => {
  const cp = ch.codePointAt(0)!;
  return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0xf900 && cp <= 0xfaff);
};
const normalise = (t: string) => t.normalize("NFKC").replace(/[’‘`]/g, "'");
const isAscii = (t: string) => /^[\x00-\x7f]*$/.test(t);

const isFiller = (t: string) => FILLER_WORDS.has(t) || MULTILINGUAL_FILLER_WORDS.has(t) || ELONGATED_FILLER_RE.test(t);
const isKoFiller = (t: string) => KO_FILLER_WORDS.has(t) || KO_ELONGATED_RE.test(t);

interface Tokens {
  latin: string[];
  korean: string[];
  /** 한글·라틴이 아닌 글자 낱말(러시아어 등) */
  foreign: string[];
  /** 한자·가나 글자 */
  cjk: string[];
}

function tokenise(texts: readonly string[]): Tokens {
  const out: Tokens = { latin: [], korean: [], foreign: [], cjk: [] };
  for (const raw of texts) {
    const text = normalise(raw);
    out.cjk.push(...[...text].filter(isCjk));
    const stripped = [...text].map((ch) => (isCjk(ch) ? " " : ch)).join("").toLowerCase();
    for (const tok of stripped.match(TOKEN_RE) ?? []) {
      if ([...tok].some(isHangul)) out.korean.push(tok);
      else if (isAscii(tok)) out.latin.push(tok);
      else out.foreign.push(tok);
    }
  }
  return out;
}

function hasMidSentenceCapital(texts: readonly string[]): boolean {
  for (const text of texts) {
    for (const sentence of text.split(SENTENCE_BREAK_RE)) {
      const ws = sentence.match(/[A-Za-z]+(?:'[A-Za-z]+)*/g) ?? [];
      if (ws.some((w) => CAPITALISED_HOMOGRAPHS.has(w))) return true;
      for (const w of ws.slice(1)) {
        if (/^[A-Z]/.test(w) && !["I", "I'm", "I've", "I'll", "I'd", "OK", "Okay"].includes(w)) return true;
      }
    }
  }
  return false;
}

function isMicCheck(t: Tokens): boolean {
  const all = [...t.latin, ...t.korean];
  if (!all.length || all.length > MIC_CHECK_MAX_TOKENS || t.foreign.length || t.cjk.length) return false;
  const en = t.latin;
  const enMic = en.some((x) => ["test", "testing", "mic", "microphone"].includes(x));
  const enCount = en.filter((x) => ["one", "two", "three", "1", "2", "3"].includes(x)).length >= 2;
  const enHear = en.some((x, i) => x === "hear" && en[i + 1] === "me");
  const koMic = t.korean.some((x) => /^(?:마이크|테스트|시험)/.test(x));
  const koCount = t.korean.filter((x) => ["하나", "둘", "셋", "일", "이", "삼"].includes(x)).length >= 2 || t.latin.filter((x) => ["1", "2", "3"].includes(x)).length >= 2;
  const koHear = t.korean.some((x) => x.startsWith("들려") || x.startsWith("들리"));
  if (!((enMic && (enCount || enHear)) || (koMic && (koCount || koHear || enCount)))) return false;
  const leftovers = [
    ...en.filter((x) => !MIC_CHECK_WORDS.has(x) && !isFiller(x) && !FUNCTION_WORDS.has(x)),
    ...t.korean.filter((x) => !KO_MIC_WORDS.has(x) && !isKoFiller(x) && !/^(?:마이크|테스트)/.test(x)),
  ];
  return leftovers.length === 0;
}

/** 모델 단계와 같은 낱말 수: 한국어·영어는 띄어쓰기 단위, 한자·가나는 1.5글자에 한 낱말 */
export function wordCount(texts: readonly string[]): number {
  const t = tokenise(texts);
  return Math.round(t.latin.length + t.korean.length + t.foreign.length + t.cjk.length / CJK_CHARS_PER_WORD);
}

/** [판단, 규칙 이름]. 판단이 null 이면 모델이 정한다. */
export function ruleVerdict(texts: readonly string[]): [Verdict | null, string] {
  const t = tokenise(texts);
  if (!t.latin.length && !t.korean.length && !t.foreign.length && !t.cjk.length) return ["discard", "empty_transcript"];

  const joined = texts.map(normalise).join(" ");
  const hasDigit = /\p{N}/u.test(joined);
  const cjkContent = t.cjk.filter((ch) => !CJK_FILLER_CHARS.has(ch));
  const unreadable = cjkContent.length > 0 || t.foreign.some((x) => !isFiller(x));

  // 1. 분명한 "기억해·알려 줘"는 무엇이 섞였든 남긴다
  if (EXPLICIT_REMINDER_RE.test(joined) || KO_REMINDER_RE.test(joined)) return ["keep", "explicit_reminder"];

  // 2. 추임새뿐(길이와 상관없이) — 대답(네·예)만 있으면 모델로, 추임새와 섞였으면 추임새로 본다
  const koAllFiller = t.korean.every((x) => isKoFiller(x) || KO_ANSWER_WORDS.has(x));
  const enAllFiller = t.latin.every((x) => isFiller(x) || (t.korean.length > 0 && KO_ANSWER_WORDS.has(x)));
  const said = [...t.korean, ...t.latin];
  const onlyAnswers = said.length > 0 && said.every((x) => KO_ANSWER_WORDS.has(x));
  if (!unreadable && !hasDigit && koAllFiller && enAllFiller && !onlyAnswers) return ["discard", "filler_only"];

  // 3. 길면 남긴다
  if (wordCount(texts) > KEEP_WORD_COUNT) return ["keep", "substantial_length"];

  // 4. 규칙이 못 읽는 글자는 규칙으로 버리지 않는다
  if (unreadable) return [null, "non_latin_content"];

  // 5. 짧은 말: 숫자·이름은 늘 막는다
  if (hasDigit && !isMicCheck(t)) return [null, "ambiguous"];
  const protectedByName = hasMidSentenceCapital(texts);
  if (!protectedByName && isMicCheck(t)) return ["discard", "mic_check"];
  // 한국어 내용어는 어미·조사 때문에 규칙으로 못 가린다 → 모델로
  if (t.korean.some((x) => !isKoFiller(x))) return [null, "korean_content"];
  if (!protectedByName && t.latin.length <= FUNCTION_ONLY_MAX_TOKENS && t.latin.every((x) => isFiller(x) || FUNCTION_WORDS.has(x)))
    return ["discard", "no_content_words"];

  return [null, "ambiguous"];
}
