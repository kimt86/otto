// 실시간 비서 1단계(docs/realtime-assistant-design.md §3.5): 확정 자막 한 문장에 약속·기한·할 일 말이 있나 — 1차 규칙(맥북 안, 모델 없음).
// i18n-ignore-file — 한국어 말 처리(낱말 목록·정규식·조사)뿐(O-51 ②-2b).
// 여기 걸린 문장만 2차(haiku)로 간다 — 걸리지 않은 문장은 밖으로 나가지 않는다. 그래서 넓게 거르되 잡담은 거른다:
//   - 기한: 때 말 + "까지·안에·전에"(목요일까지, 3시 전에), 마감·데드라인
//   - 약속: "~기로 했", "~ㄹ게(요)"(드릴게요·보낼게), 잊지 마·메모해·챙겨·일정에 넣어(relevance-rules 의 "기억해" 말과 같은 결)
//   - 할 일 말(보내·연락·제출·예약…)·"해야 돼"는 때 말(내일·다음 주·n시…)과 함께일 때만 — "메일 보냈어" 같은 잡담은 거른다
// 지난 일·가정·TV 소리 같은 건 규칙으로 못 가린다 → 2차가 none 으로. 글만 보는 순수 함수.

/** 규칙이 바뀌면 올린다(저장된 판단이 어느 규칙에 걸렸는지 알게) */
export const SUGGEST_RULES_VERSION = 1;

/** 때 말(한국어·영어) */
const WHEN =
  "(?:오늘|내일|모레|글피|이따가?|이번\\s*주|다음\\s*주|담주|다다음\\s*주|주말|주중|월말|연말|월초|[월화수목금토일]요일|\\d+\\s*(?:시|일|월|분)|\\d+\\s*/\\s*\\d+|오전|오후|아침|점심|저녁|밤|낮|새벽|퇴근|출근|회의)";
const WHEN_RE = new RegExp(WHEN);
const EN_WHEN_RE = /\b(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|this week|weekend|eod|\d{1,2}\s*(?:am|pm))\b/i;

/** 기한: 때 말 + 까지·안에·전에 */
const DEADLINE_RE = new RegExp(`${WHEN}\\s*(?:까지|안에|안으로|내로|전에|전까지)`);
const DUE_WORD_RE = /(?:마감|데드라인|기한|납기|제출일)/;
const EN_DEADLINE_RE = /\b(?:by|before|until|due)\s+(?:the\s+)?(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|end of|eod|\d)/i;

/** 약속: ~기로 했/함, 약속했·하자고 했 */
const PROMISE_RE = /(?:기로\s*(?:했|하였|함|해|합|한|된|됐|되었)|약속(?:했|해|한|잡|있)|하자고\s*했)/;
const EN_PROMISE_RE = /\b(?:i'?ll|i will|we'?ll|we will|i promise|let'?s)\s+(?:send|call|email|finish|submit|book|check|do|get|bring|pay|meet|follow up)\b/i;
/** 분명한 "챙겨 줘" */
const REMIND_RE =
  /(?:잊지\s*말|까먹지\s*말|메모해|적어\s*(?:둬|놔|줘)|기억해\s*(?:둬|줘|놔)|챙겨|리마인드|알림\s*(?:맞춰|설정|해\s*줘)|알람\s*(?:맞춰|설정)|일정에\s*(?:넣|추가)|캘린더에|할\s*일에\s*(?:넣|추가))/;
const EN_REMIND_RE = /\b(?:remind me|don'?t forget|do not forget|remember to|note to self|add (?:it |this |that )?to (?:my|the) (?:list|calendar|to-?do))\b/i;

/** 할 일 말(때 말과 함께일 때만) */
const ACTION_RE =
  /(?:보내|보낼|전달|연락|전화|문자|메일|제출|올리|올려|정리|준비|예약|확인|검토|결제|입금|송금|가져|갖다|챙기|만나|미팅|방문|들르|사\s*와|사\s*오|해\s*줘|해\s*주세요|부탁|해야\s*(?:돼|되|해|함|한다|합니다|겠))/;
const EN_ACTION_RE = /\b(?:send|call|email|submit|finish|book|pay|meet|bring|buy|pick up|need to|have to|must)\b/i;

/** 받침 ㄹ 다음 "게/께" — 드릴게요·보낼게·할께 같은 약속 꼴 */
function hasWillForm(s: string): number {
  const re = /([가-힣])(?:게|께)(?:요|용)?(?=$|[\s.,!?~…])/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const cp = m[1]!.codePointAt(0)! - 0xac00;
    if (cp % 28 === 8) return m.index;
  }
  return -1;
}

export interface RuleHit {
  /** 걸린 규칙 이름(정렬) */
  rules: string[];
  /** 처음 걸린 곳(인용할 문장을 고를 때) */
  at: number;
}

/** 걸리면 규칙 이름들, 아니면 null */
export function commitmentRule(text: string): RuleHit | null {
  const s = text.normalize("NFKC");
  const found = new Map<string, number>();
  const test = (name: string, re: RegExp) => {
    const m = re.exec(s);
    if (m && !found.has(name)) found.set(name, m.index);
  };
  test("deadline", DEADLINE_RE);
  test("deadline", DUE_WORD_RE);
  test("deadline", EN_DEADLINE_RE);
  test("promise", PROMISE_RE);
  test("promise", EN_PROMISE_RE);
  const will = hasWillForm(s);
  if (will >= 0 && !found.has("promise")) found.set("promise", will);
  test("remind", REMIND_RE);
  test("remind", EN_REMIND_RE);
  // 할 일 말은 때 말이 있을 때만
  if (WHEN_RE.test(s) || EN_WHEN_RE.test(s)) {
    test("todo", ACTION_RE);
    test("todo", EN_ACTION_RE);
  }
  if (!found.size) return null;
  return { rules: [...found.keys()].sort(), at: Math.min(...found.values()) };
}

const SENTENCE_RE = /[^.!?。！？…\n]+[.!?。！？…]*/g;

/** 글에서 at 자리를 품은 한 문장(받아쓴 글 하나에 문장이 여럿일 수 있다) */
export function sentenceAt(text: string, at: number): string {
  for (const m of text.matchAll(SENTENCE_RE)) {
    if (at >= m.index! && at < m.index! + m[0].length) return m[0].trim();
  }
  return text.trim();
}
