// 실시간 비서 새 장면 "궁금증 답"(docs/hint-tuning.md §7): 확정 자막 한 문장이 혼잣말로 궁금해하는 말인가 — 1차 규칙(맥북 안, 모델 없음).
// i18n-ignore-file — 한국어 말 처리(낱말 목록·정규식·조사)뿐(O-51 ②-2b).
// 여기 걸린 문장만 2차(haiku)로 간다 — 걸리지 않은 문장은 밖으로 나가지 않는다. 실녹음(10-19·10-20) 질문 400여 개는 대부분 남에게 묻는 말이라
// "물음 끝"이 아니라 "궁금해하는 꼴"만 넓게 받고, 남에게 묻는 꼴·실시간 정보는 여기서 먼저 뺀다:
//   - 받는 꼴: 뭐더라·뭐였지·누구였더라(떠올리기), 무슨 뜻이지·뭘까·왜 그럴까·왜 ~지?(혼자 묻기), ~가 뭔데·~가 뭐야(낱말 뜻),
//     뭔지 모르겠·왜 그런지·궁금하다, 영어 I wonder·what does ~ mean·what was ~ again
//   - 빼는 꼴: 존댓말로 묻기(~요?·~니까?), 이름·호칭 부르기(유준아, 선배님), 너·당신, 제안·의논(뭐 먹을까·뭐 하지),
//     눈앞 물건만 가리킴(이게 뭐야·뭐지 이거), 실시간 정보(시각·날짜·날씨·뉴스·시세·경기 결과)
// 남 이야기·퀴즈·TV 소리처럼 규칙으로 못 가리는 것은 2차가 none 으로. 글만 보는 순수 함수.
// v2(2026-10-24 지시문 S): 옆 사람에게 묻는 낱말·사실 물음도 받는다 — 존댓말 낱말 뜻(「온더버더가 뭐예요?」, term)과
//   「~하는 업체도 있어?」 같은 있나 없나 물음(fact)은 존댓말·반말 물음 끝이어도 남긴다. 상대 사정(「이름이 뭐예요?」·「밥 먹었어?」),
//   이름 부르기, 눈앞 물건, 실시간 정보는 그대로 뺀다.
import { type RuleHit } from "./suggest-rules.ts";

/** 규칙이 바뀌면 올린다(저장된 기록의 rule 이 q1: 처럼 어느 규칙에 걸렸는지 알게) */
export const CURIOUS_RULES_VERSION = 3;

/** 물음말 — 군말(뭐, …·뭐나·뭔가·왜냐면·뭐냐면·언제든)은 뺀다 */
const WH =
  "(?:뭐(?=[가-힣])(?!나|든|라도|랄|래|냐면|냐하면)|뭘|뭔(?!가)|무엇|무슨|누구(?!든|나)|누가|누군(?!가)|언제(?!든|나)|어디(?!든|나)|어떻게|어떤|어째서|왜(?!냐)|몇|얼마)";
/** 문장 끝(뒤에 문장부호만) */
const END = "\\s*[?.!~…]*\\s*$";

/** 떠올리기: 물음말 … 더라·였지·었지·였나·던가로 끝남 — "뭐더라", "이름이 뭐였지", "언제였더라", "어디서 봤더라" */
const RECALL_RE = new RegExp(`${WH}[^.?!]{0,20}?(?:더라|였지|이었지|었지|았지|했지|였나|이었나|던가)${END}`);
/** 혼자 묻기(물음표): 물음말 … ~지?/~까? — "무슨 뜻이지?", "왜 이렇게 뜨지?", "몇이지?" */
const WONDER_Q_RE = new RegExp(`${WH}[^.?!]{0,24}?[가-힣](?:지|까)\\s*\\?`);
/** 혼자 묻기(~ㄹ까로 끝남): "누가 만들었을까.", "왜 그럴까", "뭘까" */
const WONDER_KKA_RE = new RegExp(`${WH}[^.?!]{0,24}?[가-힣]까${END}`);
/** 혼자 묻기(물음표 없이 ~지로 끝남): 왜·무슨·누가·어떻게 된 … 거지/~지 — "어떻게 된 거지.", "무슨 책이길래 내놓은 거지." */
const WONDER_PLAIN_RE = new RegExp(`(?:왜(?!냐)|무슨|누가|어떻게\\s*된)[^.?!]{0,30}?[가-힣]지${END}`);
/** 낱말 뜻: ~가/이/란/는 뭔데·뭐야·뭐냐·뭐더라·무슨 뜻으로 끝남 — "MCP가 뭔데", "드링크가 뭐야?", "T-u-m 이 무슨 뜻이지?" */
const TERM_RE = new RegExp(
  `[A-Za-z0-9가-힣-]+\\s*(?:가|이|란|이란|라는\\s*게|이라는\\s*게|는|은)\\s*(?:뭔데|뭐야|뭐냐|뭐지|뭐더라|뭐였지|뭐였더라|무슨\\s*뜻[가-힣]*)${END}`,
);
/** 낱말 뜻(존댓말로 남에게): ~가/이/란/는 뭐예요·뭐죠·뭔가요·무슨 뜻이에요 — "온더버더가 뭐예요?", "Them이 뭐예요?" */
const TERM_POLITE_RE = new RegExp(
  `[A-Za-z0-9가-힣-]+\\s*(?:가|이|란|이란|라는\\s*게|이라는\\s*게|는|은)\\s*(?:뭐예요|뭐에요|뭐죠|뭔가요|뭐였죠|뭐니|무슨\\s*뜻이에요|무슨\\s*뜻이죠|무슨\\s*뜻인가요|무슨\\s*뜻이야)${END}`,
);
/** 상대 사정·눈앞 일을 묻는 "~가 뭐야"(꾸밈말 없이 문장 첫머리) — 낱말 뜻이 아니다("이름이 뭐예요?", "문제가 뭔데?"). "그 영화 이름이 뭐였지?"는 남김 */
const PERSONAL_TERM_RE =
  /^(?:[아어음그럼근데,\s]*)(?:이름|성함|직업|전공|취미|나이|연세|생일|번호|전화번호|주소|계획|메뉴|목표|꿈|문제|용건|사유|이유|정답|답|비밀번호)(?:이|가|은|는)\s*(?:뭐|뭔|무슨)/;
/** 있나 없나 사실 물음: ~하는/~주는 업체·곳·서비스…도 있어? — "가정용 UPS 대여해주는 업체도 있어?" */
const FACT_RE =
  /[가-힣]+(?:는|은)\s+(?:업체|회사|곳|가게|서비스|제품|앱|어플|사이트|브랜드|방법|기계|장비|병원|기관|제도)(?:도|가|이|는|은)?\s*(?:있어|있나|있을까|있어요|있나요|있습니까|있대|있지|있냐|있니|있는지)\s*[?.!~…]*\s*$/;

/** 모르겠다·궁금하다 — "컵이 어떤 건지 모르겠어", "왜 그런지 궁금하네", "나는 너무 궁금하다" */
const UNSURE_RE = new RegExp(
  `(?:${WH}(?:[^.?!]{0,16}?[가-힣])?지\\s*(?:모르겠|모르겄|궁금|알고\\s*싶)[가-힣]*${END}|궁금(?:하다|하네|하긴|한데|해(?=$|[\\s.,!~…])))`,
);
/** 낯선 말을 모른다고 함(존댓말이어도) — 「TARA가 뭔지도 모르고」(회의 속 약어, 11-04 힌트 쓸모 조사 후보 7) */
const TERM_UNKNOWN_RE = /[A-Za-z0-9가-힣]+(?:가|이)\s*뭔지도?\s*모르/;
const EN_RE =
  /\b(?:i\s+wonder\b|what(?:'s| is| was| were)\s+[^?.!]{1,40}?\s+again\b|who\s+(?:is|was)\s+[^?.!]{1,40}?\s+again\b|what\s+does\s+[^?.!]{1,30}?\s+(?:mean|stand\s+for)\b|what\s+do\s+(?:you|they)\s+call\b)/i;

/** "~지?/~까" 가 이 말이면 궁금증이 아니라 할 일 고민·제안("오늘 뭐 먹지", "뭐 하지", "어디 갈까", "뭘 시킬까") */
const DELIBERATE_RE =
  /(?:(?:먹|하|입|사|보|시키|가|놀|쓰|고르|정하|만나|챙기|부르)지|(?:할|갈|볼|살|줄|쓸|탈|올|놀|드릴|시킬|챙길|만날|부를|고를|정할|먹을|입을|읽을)까|해야\s*(?:되|돼|하)지|어떡하지|어쩌지)(?=$|[\s?.,!~…])/;
/** 할 일 고민에 따라오는 "뭐/어디/언제" — 끝말이 위 꼴일 때만 뺀다(왜 ~지 는 남김) */
const WHY_RE = /(?:^|[\s,])(?:왜|어째서|누가|무슨\s*뜻|뜻이)/;

/** 남에게 묻는 꼴: 존댓말 물음 끝(~요?·~니까?·~세요?·~죠?) */
const POLITE_END_RE = /(?:요|니까|세요|죠|지요|나요|가요|까요)\s*[?.!~…]*\s*$/;
/** 반말로 남에게 묻는 끝(~어?·~야?·~니?·~냐?·~래?·~게?) — 단 "뭐야/뭐냐/뭔데"로 끝나는 낱말 뜻 물음은 남긴다 */
const ASK_END_RE = /(?:[아어해와워봐줘돼래니냐게]|있어|없어|했어|됐어|알아|몰라)\s*\?+\s*$/;
/** 이름·호칭 부르기·너/당신 */
const ADDRESS_RE =
  /(?:(?:^|[\s,])(?:너|넌|니가|네가|니는|너는|너도|니도|당신|자네|여러분|여보|자기야)(?=$|[\s,?.!])|(?:선배|선배님|선생님|팀장님|부장님|사장님|대표님|과장님|님|씨|엄마|아빠|형|누나|언니|오빠)\s*[,?]|,\s*[가-힣]{2,3}[아야]\s*[.?!]*\s*$|^[가-힣]{2,3}[아야]\s*,)/;
/** 눈앞 물건만 가리킴(보여야 아는 것) — "이게 뭐야", "뭐지, 이거?", "이건 뭐예요" */
const DEICTIC_RE = /^(?:[아어음자그럼근데,\s]*)(?:이거|이게|이건|저거|저게|저건|그거|그게|그건|이것|저것)(?:는|은)?\s*(?:뭐|뭔|뭘)[가-힣]*\s*[?.!]*$|(?:뭐|뭔)[가-힣]*\s*[,.]?\s*(?:이거|저거|이게|저게)\s*[?.!]*$/;
/** 실시간 정보 — 모델이 알 수 없고 답하면 안 되는 것 */
const REALTIME_RE =
  /(?:몇\s*시|몇\s*분\s*남|시간\s*(?:이|은)?\s*(?:몇|얼마)|며칠이|몇\s*일이|무슨\s*요일|날씨|기온|비\s*(?:오|와|올)|눈\s*(?:오|와|올)|미세\s*먼지|주가|주식|시세|환율|코인|비트코인|시장\s*상황|증시|코스피|나스닥|뉴스|속보|경기\s*결과|스코어|몇\s*대\s*몇|누가\s*이겼|교통|막히|도착\s*시간|배송)/;
const EN_REALTIME_RE = /\b(?:what\s+time|weather|temperature|stock|price|exchange\s+rate|score|news|traffic)\b/i;

const SENTENCE_RE = /[^.!?。！？…\n]+[.!?。！？…]*/g;

/** 한 문장이 혼잣말 궁금증 꼴이면 걸린 규칙 이름들, 아니면 null */
function sentenceRule(s: string): string[] | null {
  const t = s.trim();
  if (!t || t.length < 3) return null;
  if (REALTIME_RE.test(t) || EN_REALTIME_RE.test(t)) return null;
  if (ADDRESS_RE.test(t) || DEICTIC_RE.test(t) || PERSONAL_TERM_RE.test(t)) return null;
  // 옆 사람에게 묻는 낱말 뜻·있나 없나 물음은 존댓말 끝이어도 남긴다(v2)
  const politeTerm = TERM_POLITE_RE.test(t);
  const fact = FACT_RE.test(t);
  const unknownTerm = TERM_UNKNOWN_RE.test(t);
  if (POLITE_END_RE.test(t) && !politeTerm && !fact && !unknownTerm) return null;
  const rules: string[] = [];
  if (RECALL_RE.test(t)) rules.push("recall");
  const wonder = WONDER_Q_RE.test(t) || WONDER_KKA_RE.test(t) || WONDER_PLAIN_RE.test(t);
  if (wonder && !(DELIBERATE_RE.test(t) && !WHY_RE.test(t))) rules.push("wonder");
  if (TERM_RE.test(t) || politeTerm || unknownTerm) rules.push("term");
  if (fact) rules.push("fact");
  if (UNSURE_RE.test(t)) rules.push("unsure");
  if (EN_RE.test(t)) rules.push("en");
  if (!rules.length) return null;
  // 반말로 상대에게 묻는 끝(~했어? ~알아?)은 낱말 뜻 물음이 아니면 뺀다
  if (ASK_END_RE.test(t) && !rules.includes("term") && !rules.includes("fact")) return null;
  return rules.sort();
}

/** 글(받아쓴 한 덩어리)에서 혼잣말 궁금증 문장을 찾는다 — 처음 걸린 문장의 자리와 규칙 이름 */
export function curiousRule(text: string): RuleHit | null {
  const s = text.normalize("NFKC");
  for (const m of s.matchAll(SENTENCE_RE)) {
    const rules = sentenceRule(m[0]);
    if (rules) return { rules, at: m.index! + (m[0].length - m[0].trimStart().length) };
  }
  return null;
}
