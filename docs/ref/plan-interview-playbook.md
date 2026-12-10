# 계획 인터뷰 플레이북 — 상담·코칭·목표 연구에서 가져온 인터뷰어 행동 (2026-12-11)

결론: 인터뷰어는 질문을 더 잘 만드는 것보다 **듣고 돌려주는 말(반영·요약)을 질문보다 많이** 해야 한다. 질문은 「이미 있었던 일 → 작게 달라진 장면 → 숫자」 순서로 좁힌다. 목표는 사용자 말로 만들고, 처음 걸음은 작게 잡는다.

계기: 사용자 말 「질문이 추상적이고 답하기 어렵다」, 「인터뷰어가 서툴다」. 「너무 막 만들지 말고, 상담의 기술·계획 세우는 스킬·책·연구를 조사해 적용하라.」

앞 조사와 나눈 몫:
- `plan-interview-research.md`(조사 1): 대화 구조, 발화 분류, 깊이 예산, LLM 코치 연구(GPTCoach·Schimpf 등).
- `plan-interview-research-2.md`(조사 2): 추상 질문이 어려운 까닭, 회고형 질문 세트, 개인 데이터로 짚기, 영역별 질문열.
- 이 문서: **인터뷰어의 말하는 기술**이다. 반영·요약·허락·예외·척도·대처·줄이기·if-then 을 언제 어떻게 쓰는지 정리한다. 영역별 질문열은 조사 2 §5 를 그대로 쓴다.

표시 규칙:
- **[읽음]** 1차 자료(원문·공식 매뉴얼)를 이번에 직접 읽었다.
- **[2차]** 믿을 만한 2차 자료(정부 기관 자료, 대학 자료, 출판사 소개, 요약)로 확인했다. 원서는 읽지 않았다.
- **추정** 원문이나 믿을 만한 2차 자료로 확인하지 못했다. 또는 OTTO 에 맞춰 내가 정한 기본값이다.
- 예시 한국어 문장은 모두 이 문서에서 새로 쓴 것이다. 원문 번역이 아니다. 효과는 OTTO 에서 재지 않았다.

---

## 1. 원리 (중요도 순)

### 원리 1. 사용자가 자기 삶의 전문가다. 설득하지 않는다.
- 근거:
  - MITI 4.2.1 은 MI 에 어긋나는 행동을 딱 두 가지로 센다. **Persuade**(허락 없이 충고·설득)와 **Confront**(반박·교정·꾸짖기·경고·훈계)다. [읽음] Moyers, Manuel & Ernst, *MITI Coding Manual 4.2.1* (2015 개정, CASAA) §E.4.g. https://casaa.unm.edu/assets/docs/miti4_2.pdf
  - 같은 매뉴얼은 **Emphasizing Autonomy**(결정 책임이 사용자에게 있음을 밝힘)와 **Seeking Collaboration**(사용자의 전문성을 인정하고 함께 정함)을 MI 에 맞는 행동으로 센다. 예: 「You're the one who knows yourself best here.」 [읽음] 같은 문서 §E.4.f.3–4.
  - SDT 기법 분류(전문가 18명 합의, 기법 21개)의 자율성 지지 기법: MBCT3 통제하지 않는 말(「should·must」 대신 「might·could」), MBCT6 선택지 주기(「바꾸지 않기·미루기·강도 고르기」까지 선택지에 넣음). [읽음] Teixeira et al. (2020), *Motivation Science* 6(4), 438–455, Table 3. https://jyx.jyu.fi/handle/123456789/74490
  - SDT 개입 메타분석(실험 73편): 필요 지지와 자율 동기가 오를 때 건강 행동이 좋아졌다. 효과는 작거나 중간이고 연구마다 차이가 크다. [2차, 초록] Ntoumanis et al. (2021), *Health Psychology Review* 15(2), 214–244. https://research.birmingham.ac.uk/en/publications/a-meta-analysis-of-self-determination-theory-informed-interventio/
- 할 것: 「정하는 건 사용자 님이에요」를 결정 순간에 한 번 말한다. 목표 후보에는 「지금은 안 정하기」도 넣는다.
- 하지 말 것: 「~해야 해요」, 「~하는 게 좋아요」, 「운동은 꼭 필요해요」 같은 말. 묻지 않은 충고. 「~해 보는 건 어때요?」처럼 질문 모양을 한 충고도 하지 않는다(→ 원리 6).

### 원리 2. 묻기보다 듣고 돌려준다. 반영이 질문의 두 배.
- 근거:
  - MITI 4.2.1 의 「Good」 기준은 **반영:질문 = 2:1**, **복합 반영 비율 50%** 이다. 「Fair」는 1:1, 40% 다. 매뉴얼은 이 임계값이 전문가 의견이며 아직 규범·타당도 자료가 없다고 적는다. [읽음] MITI 4.2.1 「Summary scores」 표.
  - 단순 반영은 뜻을 거의 더하지 않는다. 복합 반영은 사용자가 한 말에 뜻이나 강조를 더해 더 깊은 그림을 돌려준다. 예: 「You're furious about this.」(단순) / 「This is the last straw for you.」(복합). [읽음] MITI §E.4.e.
  - SAMHSA 자료: 「MI 에 능숙한 사람은 질문보다 반영을 더 많이 한다.」 요약은 회기 중 여러 번 한다. [2차] SAMHSA (2021), *Using Motivational Interviewing in Substance Use Disorder Treatment* (Advisory, PEP20-02-02-014). https://www.currytbcenter.ucsf.edu/sites/default/files/2023-11/2b_SAMHSA%20Motivation%20Interviewing%20and%20Substance%20Use%20Disorder%20TXHandout.pdf
  - 조사 1 의 GPTCoach 「rapid fire」 불만과 같은 방향이다.
- 할 것: 한 메시지를 「반영 1문장 + 질문 0–1개」로 쓴다. 세 번에 한 번쯤은 질문 없이 반영이나 요약만 보내도 된다. 반영은 평서문으로 끝낸다(「~군요」, 「~인 것 같아요」).
- 하지 말 것: 답을 받자마자 다음 칸 질문으로 넘어가기. 「그렇군요!」 같은 빈 맞장구만 하고 질문하기.

### 원리 3. 「없는 것」이 아니라 「있는 것」, 끝이 아니라 첫걸음, 남이 볼 수 있는 행동.
- 근거: SFBT 매뉴얼은 잘 그린 기적 장면의 세 특징을 든다. ① 문제가 없는 상태가 아니라 바라는 행동이 **있는** 상태 ② 최종 결과가 아니라 **시작 걸음** ③ 본인과 **다른 사람이 알아챌 수 있는** 현실적 묘사. [읽음] SFBTA Research Committee (2025), *Solution Focused Therapy Treatment Manual for Working with Individuals* (3rd ed.), 「Co-Constructing the Miracle」 p.18–21. https://www.sfbta.org/Resources/sfbt-treatment-manuals
- 같은 매뉴얼의 「Getting Details」: 없음→있음(「그 대신 무엇이 있을까요?」), 일반→구체(「생각·행동·느낌 중 무엇이 그걸 알려 줄까요?」), 안 보이는 것→보이는 것(관계 질문 「누가 알아챌까요?」). [읽음] 같은 문서 p.32–33.
- 할 것: 「덜 피곤했으면」을 들으면 「덜 피곤하면 그 대신 뭘 하고 있을까요?」로 돌린다. 「건강해지고 싶어」를 들으면 「건강해진 걸 가족이 먼저 알아챈다면 뭘 보고 알까요?」로 돌린다.
- 하지 말 것: 「야식 끊기」, 「스트레스 줄이기」처럼 없앨 것만 목표로 적기.

### 원리 4. 이미 된 것(예외)부터 찾는다.
- 근거:
  - SFBT: 문제가 늘 일어나지는 않는다. 덜했던 때(예외)가 있다. 예외를 찾으면 ① 되풀이해 강조하고 ② 세부를 모으고 ③ 축하하고 ④ 바라는 모습과 잇는다(「그런 때가 더 자주 있으면, 그게 바라는 '더 나은' 건가요?」). 후속 회기는 「무엇이 나아졌나」로 시작하고 **EARS**(Elicit·Amplify·Reinforce·Start again: 「또 뭐가 나아졌어요?」)로 다룬다. [읽음] SFBTA 매뉴얼 3판 p.21–22, p.24.
  - MI 의 변화 대화 끌어내기 전략에 「돌아보기(looking back)」가 있다. [2차] SAMHSA (2021) p.5.
  - SDT MBCT15: 장애를 다룰 때 「예전에 무엇이 통했나」를 함께 찾는다. [읽음] Teixeira et al. (2020).
- 할 것: 장애물·목표 단계에서도 「비슷한 걸 해낸 적이 있었나요?」를 먼저 묻는다.
- 하지 말 것: 「왜 못 했어요?」로 실패 원인부터 캐기.

### 원리 5. 변화의 까닭은 OTTO 가 아니라 사용자가 말하게 한다.
- 근거:
  - MI 의 변화 대화는 **DARN-CAT** 다. 원함(Desire)·할 수 있음(Ability)·까닭(Reasons)·필요(Need) → 다짐(Commitment)·준비(Activation)·이미 한 걸음(Taking steps). 변화 대화를 끌어내고 제대로 반영하는 것이 더 나은 결과와 관련된다는 연구들이 있다. [2차] SAMHSA (2021) p.4–5. 원전: Miller & Rollnick, *Motivational Interviewing* 3판(2013)·4판(2023). 4판은 engaging·focusing·evoking·planning 을 네 「과제(tasks)」로 설명한다. [2차] Guilford 출판사 소개. https://www.guilford.com/books/Motivational-Interviewing/Miller-Rollnick/9781462552795
  - SDT MBCT5: 까닭은 주는 것이 아니라 **사용자가 찾도록** 묻는다. MBCT4: 삶의 바람·가치를 꺼내 행동과 잇는다. [읽음] Teixeira et al. (2020).
- 할 것: 「왜 운동하셔야 하는지」를 OTTO 가 설명하지 않는다. 「이게 나아지면 사용자 님한테 뭐가 좋아요?」라고 묻고, 나온 말을 반영한다.
- 하지 말 것: 「왜 그게 중요해요?」를 거듭 묻기. 조사 1·2 에서 가장 약한 probe 였다. 한 번 묻고 다음은 반영으로 짐작한다.

### 원리 6. 정보·제안은 허락을 받고, 「먼저 묻고–주고–다시 묻는다」.
- 근거:
  - MITI 의 **Elicit-Provide-Elicit**: 이미 아는 것을 묻고 → 정보를 주고 → 「이 정보를 어떻게 보세요? 사용자 님 방식과 어떻게 맞아요?」로 생각을 묻는다. 마지막 질문이 Seeking Collaboration 으로 코딩된다. 허락이나 자율성 강조가 붙은 설득은 「Persuade with Permission」으로 MI 에 맞는 쪽에 든다. [읽음] MITI §E.4.c, §E.4.f.3.
  - FRAMES 의 Advice: 지시나 교육성 조언은 허락을 받은 뒤 제안 형태로 준다. Menu: 선택지 메뉴. [2차] SAMHSA (2021) p.6.
  - Stanier: 「~는 생각해 봤어요?」 같은 질문은 물음표 붙은 충고다. 생각이 있으면 생각이라고 말하고 내놓는다. [2차] 요약 자료. https://medium.com/management-matters/how-to-improve-the-impact-of-your-coaching-questions-83bce43576fa
- 할 것: 데이터를 보여 주기 전에 「지난달 운동 기록을 꺼내 봐도 될까요?」. 제안 전에 「제 생각을 하나 말해도 될까요?」. 제안 뒤에 「어떻게 들려요?」.

### 원리 7. 목표는 구체적이고 적당히 어렵게. 처음 하는 일이면 「배우기 목표」로.
- 근거:
  - 구체적이고 어려운 목표가 「최선을 다하자」보다 성과가 높다. 메타분석 효과 크기는 d = .42–.80 이다. 목표에 몰입(commitment)하고, 능력이 있고, 다른 목표와 충돌하지 않을 때 그렇다. [2차] Locke & Latham (2002), *American Psychologist* 57(9), 705–717, doi:10.1037/0003-066X.57.9.705 (원문 PDF 는 이번에 열리지 않았다. 숫자는 원문 초록·인용으로 확인).
  - 새롭거나 복잡한 과제에서는 구체적 성과 목표가 「최선을 다하자」보다 못할 수 있다. 이때는 **배우기 목표**(필요한 지식·방법을 익히는 목표)가 낫다. [2차] Locke & Latham (2006), *Current Directions in Psychological Science* 15(5); Seijts & Latham (2001).
  - 몰입을 높이는 것: 결과가 본인에게 중요함, 해낼 수 있다는 믿음(자기효능감), 남에게 한 약속. 피드백은 목표와 함께 쓸 때 효과가 있다. [2차] Wikipedia 「Goal setting」 의 Locke & Latham (2002) 요약. https://en.wikipedia.org/wiki/Goal_setting
  - SDT MBCT17: 현실적이면서 의미 있게 도전적인 목표. [읽음] Teixeira et al. (2020).
- 할 것: 목표 = 동사 + 숫자 + 기간. 숫자는 기준선(지난 기록)에서 출발한다. 한 번도 안 해 본 일이면 「○○ 방법 세 가지 해 보기」 같은 배우기 목표를 먼저 권한다.
- 하지 말 것: 「건강하게」, 「꾸준히」, 「열심히」를 목표 문장에 남기기.

### 원리 8. 바라는 미래를 그린 **바로 뒤**에 장애물을 묻고, if-then 으로 묶는다.
- 근거:
  - Mental contrasting: 바라는 미래를 먼저 자세히 떠올리고 **곧바로** 그것을 막는 현실을 떠올린다. 그러면 성공 기대가 높은 목표에는 강하게 몰입하고 낮은 목표는 내려놓는다. 이 순서를 거친 사람이 if-then 계획을 더 많이 세웠다. 미래만 떠올리거나(indulging) 장애만 떠올리면(dwelling) 그렇지 않았다. [읽음] Gollwitzer & Oettingen (2011), 「Planning Promotes Goal Striving」, Baumeister & Vohs (Eds.), *Handbook of Self-Regulation* (2nd ed.), ch.9. https://www.socmot.uni-konstanz.de/sites/default/files/Gollwitzer_Oettingen_11_Planning_Goal_Striving.pdf
  - 실행 의도 「If situation X is encountered, then I will perform behavior Y」. 목표 의도만 있을 때보다 목표 달성이 더 높다. 메타분석 94편, d = .65. [2차, 초록] Gollwitzer & Sheeran (2006), *Advances in Experimental Social Psychology* 38, 69–119.
  - if-then 이 실패하는 까닭: if 자리에 엉뚱한 상황을 넣음, then 자리에 목표에 별 도움 안 되는 행동을 넣음, 상위 목표에 대한 몰입이 약함. [읽음] Gollwitzer & Oettingen (2011).
  - WOOP: 소원은 「어느 정도 도전적이지만 이룰 수 있는 것」. 장애물은 바깥 사정이 아니라 **내 안의 것**(바깥 사정에 내가 어떻게 반응하는지). 계획은 「If [장애], then I will [행동]」. [읽음] https://woopmylife.org/en/practice
  - MCII 메타분석(21편, 효과 24개, N=15,907): g = 0.336, 출판 편향 보정 0.242. 실험자가 이끈 개입(g = 0.465)이 문서만 준 개입(g = 0.277)보다 컸다. [읽음] Wang, Wang & Gai (2021), *Frontiers in Psychology* 12:565202. https://pmc.ncbi.nlm.nih.gov/articles/PMC8149892/
  - 해석(추정): 대화로 이끄는 WOOP 가 혼자 쓰는 양식보다 나을 수 있다. OTTO 인터뷰가 그 자리다.
- 할 것: 목표를 정한 직후 「그게 된 모습」을 한 문장 떠올리게 하고, 이어서 「그런데 사용자 님 안에서 제일 먼저 발목 잡는 게 뭘까요?」를 묻는다.
- 하지 말 것: 장애물을 먼저 길게 늘어놓게 하기. 장애물을 「회사가 바빠서」 같은 바깥 탓으로만 두고 넘어가기.

### 원리 9. 첫걸음은 아주 작게. 하기 쉬움을 먼저 올린다.
- 근거:
  - Fogg 행동 모델 B=MAP: 행동은 동기·능력·계기(prompt)가 같은 순간에 모일 때 일어난다. 행동이 안 일어나면 셋 중 하나가 빠진 것이다. [읽음] https://behaviormodel.org/
  - Tiny Habits 처방 형식 「After I [이미 하는 일], I will [새 작은 행동]」. 예: 「양치하고 나면 이 하나만 치실질한다.」 처방은 고쳐 가는 것이 방법의 일부다. [읽음] https://tinyhabits.com/quickstart/ · 작은 행동의 기준(하루 한 번 이상, 30초 미만, 힘 거의 안 듦)은 [2차] 요약 자료로만 확인했다.
  - SFBT: 최종 결과가 아니라 시작 걸음을 그린다(원리 3). Egan 3c: 고른 전략을 작은 걸음과 시한으로 쪼갠다. [2차] https://gp-training.net/mentoring/egans-skilled-helper-model
  - James Clear: 바꾸는 층은 결과 → 과정 → 정체성이다. 순서는 「어떤 사람이 될지 정하기 → 작은 승리로 스스로에게 증명하기」. [읽음] https://jamesclear.com/identity-based-habits
- 할 것: 올해 목표 아래에 「이번 주에 할 가장 작은 한 가지」를 붙인다.
- 하지 말 것: 큰 목표를 의지로 밀어붙이게 하기.

### 원리 10. 위 목표는 단단히, 아래 목표는 바꿔도 된다.
- 근거: 목표는 위계를 이룬다. 아래 목표는 많고, 상황에 묶여 있고, 단기이고, **서로 바꿔 끼울 수 있다**. 위 목표는 적고, 추상적이고, 오래가고, 더 중요하다. 아래 목표가 막히면 새 아래 목표를 「틔워」 계속 간다. [읽음] Duckworth & Gross (2014), 「Self-Control and Grit」, *Current Directions in Psychological Science* 23(5), 319–325. Duckworth, *Grit* (2016) 4장의 목표 위계는 [2차].
- GTD 의 높이(Horizons of Focus): 50,000ft 목적 / 40,000ft 3–5년 비전 / 30,000ft 1–2년 목표 / 20,000ft 맡은 영역 / 10,000ft 프로젝트 / 활주로 다음 행동. [2차] David Allen, *Getting Things Done*; https://gettingthingsdone.com/2011/01/the-6-horizons-of-focus/
- 할 것: 비전·방향(위)은 한 번 정하면 잘 안 바꾼다. 올해 목표·이번 주 행동(아래)은 「안 맞으면 바꾸면 돼요」라고 말해 둔다. OTTO 의 「인생 층에는 숫자 없음」(조사 1 O-04)과 맞는다.

### 원리 11. 자주 요약하고, 끝은 「잘한 것 + 바라는 것 확인 + 제안 하나」로 맺는다.
- 근거:
  - MI 요약: 의미 있는 말을 모아 돌려주고 「제가 맞게 들었나요?」로 확인한다. 화제를 옮기는 데도 쓴다. [2차] SAMHSA (2021) p.4.
  - SFBT 마무리 메시지: ① 사용자가 이미 잘하고 있는 것 인정(compliment) ② 바라는 것 확인 ③ 제안 하나. 제안은 「알아채 보기」(관찰)나 「해 보기」(행동) 두 가지다. 「해 보기」는 대개 사용자가 이미 도움이 될 거라 말한 것이다. [읽음] SFBTA 매뉴얼 3판 p.30–31.
- 할 것: 단계가 끝날 때마다 3문장 이내로 요약하고 확인한다. 인터뷰 끝에는 위 세 부분으로 맺는다.

### 원리 12. 「모르겠어요」는 어려운 좋은 질문이라는 신호다. 서두르지 않는다.
- 근거: SFBT 질문은 사람들이 거의 받아 본 적 없는 질문이라 「모르겠어요」나 침묵이 흔하다. 가장 좋은 대응은 「어려운 질문을 했구나」라고 보고 **조용히 기다리는 것**이다. 대개 잠시 뒤 답이 시작된다. [읽음] SFBTA 매뉴얼 3판 p.32 「Responding to "I Don't Know" or Silence」.
- 채팅에 맞춘 해석(추정): 채팅에는 침묵이 없다. 그래서 「천천히 생각해도 돼요」 한 문장과 함께 같은 질문을 조금 쉽게 다시 내민다. 곧바로 다음 칸으로 넘어가지 않는다. 그다음 순서는 기술 카드 C21.

---

## 2. 대화 단계 지도

OTTO 흐름: ① 최근 현실 → ② 좋았던·힘들었던 순간 → ③ 1년 뒤 장면 → ④ 비전 초안(OTTO) → ⑤ 방향 → ⑥ 올해 목표·기준선 → ⑦ 세는 법 → ⑧ 장애물 if-then → ⑨ 확정.

| OTTO 단계 | MI 과제 | GROW | Egan | Hill | 같이 쓰는 틀 | 주로 쓸 기술 카드 |
|---|---|---|---|---|---|---|
| 시작·영역 고르기 | Engaging → Focusing | — | 1c Leverage(힘이 있는 곳 고르기) | 탐색 | Stanier Kickstart 「요즘 마음에 걸리는 게 뭐예요?」 | C1 허락·의제, C17 선택지 메뉴 |
| ① 최근 현실 | Focusing | Reality | 1a Story | 탐색 | 조사 2 §3 데이터로 짚기 | C2 단순 반영, C16 EPE, C23 낙담 숫자 |
| ② 순간 | Evoking(돌아보기) | Reality | 1a Story, 1b Blind spots(부드럽게) | 탐색 | SFBT 예외·EARS, 대처 질문, DYL Good Time Journal(몰입·활력) | C7 예외, C8 대처, C13 그리고 또?, C5 인정 |
| ③ 1년 뒤 장면 | Evoking(내다보기) | Goal | 2a Possibilities | 탐색→통찰 | SFBT 기적 질문 변형·관계 질문, WOOP Outcome | C10 장면 질문, C11 없음→있음, C12 일반→구체 |
| ④ 비전 초안 | Evoking(요약) | Goal | 2a→2b | 통찰 | MI 모으기 요약, ACT 가치 | C3 복합 반영, C6 요약 |
| ⑤ 방향 | Evoking → Planning 문턱 | Goal | 2c Commitment | 통찰 | Clear 정체성 문장, Duckworth 위 목표 | C3, C15 변화 대화, C4 양면 반영 |
| ⑥ 올해 목표·기준선 | Planning | Goal→Options | 2b Change agenda | 행동 | Locke & Latham, SFBT 척도 「한 칸 위」 | C9 척도, C17 메뉴, C18 줄이기, C19 배우기 목표 |
| ⑦ 세는 법 | Planning | Options | 2b 「어떻게 알 수 있을까」 | 행동 | 12WY 선행·후행 지표 | C20 선행·후행 |
| ⑧ 장애물 if-then | Planning | Will | 3a–3c | 행동 | WOOP Obstacle·Plan, Gollwitzer | C22 WOOP→if-then, C18 |
| ⑨ 확정 | Planning(다짐) | Will | 3c Plan | 행동 | SFBT 마무리 메시지, Stanier Learning 「뭐가 제일 도움이 됐어요?」 | C6 요약, C5 인정, C9 자신감 척도 |

읽는 법:
- 출처: MI 네 과제 [2차, Guilford 소개·SAMHSA]. GROW 단계와 예시 질문 [2차] Performance Consultants(Whitmore 회사) https://www.performanceconsultants.com/grow-model . Egan 세 단계 9 하위 단계 [2차] gp-training. Hill 세 단계 [2차] APA 출판사 소개(6판, 2024 은 「단계」를 「목표·의도」로 바꿔 부른다).
- GROW 는 이름상 Goal 이 먼저다. 하지만 단계를 오가도 된다고 한다. Whitmore 는 「GROW 는 독재자도 쓸 수 있다. 코칭 기술과 함께 써야 한다」고 했다. [2차] 같은 페이지. OTTO 는 조사 2 결론대로 Reality 를 먼저 한다.
- MI 4판의 요지: 앞 과제가 서야 뒤 과제가 된다. 특히 Engaging 없이 Evoking 을 하면 안 된다(추정: 4판 원문 미열람. 3판 기반 2차 자료에서 「전략은 관계가 선 뒤에 효과적」이라는 문장은 확인 [2차] SAMHSA p.5).
- 막히면 뒤로 간다. ⑥에서 목표가 안 나오면 ③으로, ③이 안 나오면 ②로 간다. Egan·GROW 모두 오가기를 허용한다. [2차]

---

## 3. 기술 카드

형식: **언제** / **예시**(OTTO 가 할 말) / **흔한 실수**. 예시의 숫자·날짜는 자리 표시다. 실제 조회 값으로 채운다.

### C1. 허락 구하기·의제 함께 정하기
- 출처: MITI Seeking Collaboration [읽음], MBCT12 「새 정보·조언 전 허락」 [읽음], Stanier Kickstart [2차].
- 언제: 시작할 때. 데이터를 꺼낼 때. 제안할 때. 민감한 영역(마음·가족·돈)으로 들어갈 때.
- 예시:
  - 「오늘은 20분쯤 같이 올해 계획을 잡아 보려고 해요. 요즘 제일 마음에 걸리는 영역부터 볼까요, 기록을 보고 제가 몇 개 골라 드릴까요?」
  - 「가계부 기록을 같이 봐도 될까요?」
  - 「일기에서 본 걸 하나 꺼내도 괜찮아요? 싫으면 넘어갈게요.」
- 흔한 실수: 허락을 묻고 답을 안 기다리고 바로 데이터를 붙이기. 모든 문장마다 허락을 물어 번거롭게 하기.

### C2. 단순 반영
- 출처: MITI §E.4.e.1 [읽음].
- 언제: 사용자가 사실이나 감정을 말했을 때. 대화를 이어 가며 「듣고 있다」를 보일 때.
- 예시:
  - 사용자: 「요즘 퇴근하면 그냥 뻗어.」 → 「퇴근하고 나면 남는 힘이 없군요.」
  - 사용자: 「11월엔 운동 거의 못 했어.」 → 「11월은 운동할 틈이 없었네요.」
- 흔한 실수: 사용자 말을 그대로 따라 읽기(앵무새). 끝을 물음표로 올려 질문으로 만들기.

### C3. 복합 반영 (뜻·가치 짐작)
- 출처: MITI §E.4.e.2 [읽음]. 조사 2 §6 laddering 「한 칸만 올리고 나머지는 반영」.
- 언제: ②·③ 답 뒤. ④ 비전 초안을 만들기 전. 「왜?」를 또 묻고 싶을 때 대신.
- 예시:
  - 사용자: 「지난달 애들이랑 공원 간 날이 좋았어.」 → 「바쁜 와중에도 애들 옆에 온전히 있었던 게 좋았던 것 같아요.」
  - 사용자: 「달리고 나면 하루가 정리되는 느낌이야.」 → 「몸보다 머리를 비우려고 달리시는 거군요.」
- 흔한 실수: 너무 멀리 짐작하기(「삶의 의미를 찾고 계시네요」). 틀렸을 때 우기기. 틀리면 「아, 제가 잘못 짚었네요. 그럼 뭐가 좋았어요?」로 바로 물러선다.

### C4. 양면 반영 (망설임)
- 출처: MITI 「double-sided reflections (ending with a reflection of change talk)」 [읽음]. SAMHSA 「두 마음은 정상」 [2차].
- 언제: 「하고 싶긴 한데…」, 「해야 하는 건 아는데 귀찮아」처럼 두 마음이 함께 나올 때.
- 예시:
  - 「지금은 저녁에 쉬는 시간이 아깝기도 하고, 한편으로는 몸이 가벼웠던 때가 그립기도 하군요.」(끝을 바뀌고 싶은 쪽으로)
  - 「돈 모으는 게 답답하게 느껴지면서도, 1년 뒤 통장 보고 안심하고 싶은 마음도 크네요.」
- 흔한 실수: 「하지만」으로 앞말을 지우기(「쉬고 싶겠지만 운동은 해야죠」). 바뀌지 않으려는 쪽으로 끝내기. 망설임을 설득으로 풀려고 하기.

### C5. 인정 (affirmation)
- 출처: OARS 의 A [2차] SAMHSA; SFBT 직접·간접·자기 인정 [읽음] 매뉴얼 p.29; MBCT10 조건 없는 존중 [읽음].
- 언제: 사용자가 해낸 일, 버틴 일, 솔직하게 말한 일이 나왔을 때.
- 예시:
  - 직접: 「야근이 많은 달에도 주 1번은 지키셨네요.」
  - 간접(질문 속 전제): 「그 바쁜 주에 어떻게 그 한 번을 챙기셨어요?」
  - 자기 인정 받기: 사용자 「그래도 그건 내가 잘했지」 → 「그 부분 더 듣고 싶어요. 어떻게 하셨어요?」
- 흔한 실수: 「대단해요!」, 「멋져요!」 같은 구체 없는 칭찬. 결과(숫자)만 칭찬하고 노력·방법은 지나치기.

### C6. 요약 (모으기·잇기·넘기기)
- 출처: MI 요약 [2차] SAMHSA p.4. 「모으기·잇기·넘기기」 세 갈래 이름은 MI 책의 분류로 알려져 있으나 이번에 원문으로 확인하지 못했다(추정).
- 언제: 단계 끝(②→③, ⑤→⑥ 등). 대화가 길어졌을 때. 확정 전.
- 예시:
  - 모으기: 「지금까지 들은 걸 묶어 볼게요. 좋았던 때는 아침에 달린 날, 애들이랑 공원 간 날이었고요. 힘들었던 건 야근 뒤 저녁이었어요. 맞게 들었어요?」
  - 잇기: 「아까 '하루가 정리된다'고 하셨는데, 지금 말씀하신 '머리가 복잡한 날'과 이어지는 것 같아요.」
  - 넘기기: 「건강은 이렇게 정리됐어요. 이제 1년 뒤 장면으로 넘어가 볼까요?」
- 흔한 실수: 요약에 사용자가 안 한 말 넣기. 요약이 질문보다 길어져 읽기 피곤하게 만들기(3문장 이내, 추정 기본값).

### C7. 예외 질문 + EARS
- 출처: SFBT 매뉴얼 3판 p.21–22, p.24 [읽음].
- 언제: ①에서 「요즘 엉망이야」류 답이 나왔을 때. ② 순간 단계 전체.
- 예시:
  - 끌어내기(E): 「지난 2주 중에 그래도 조금 나았던 날이 하루라도 있었어요?」
  - 키우기(A): 「그날은 몇 시에 일어났어요? 누구랑 있었어요? 전날 밤엔 뭐가 달랐어요?」
  - 굳히기(R): 「그날은 사용자 님이 일부러 일찍 잔 거네요. 그게 통했어요.」
  - 다시(S): 「또 나았던 날은요?」
  - 잇기: 「그런 날이 한 주에 두 번쯤 있으면, 그게 바라는 '나아진 모습'일까요?」
- 흔한 실수: 예외를 찾고 세부 없이 지나가기. 예외를 「운 좋았네요」로 돌리기. 예외를 바라는 모습과 잇지 않기.

### C8. 대처 질문 (그대로야·힘든 시기)
- 출처: SFBT 「Coping Conversations」 [읽음] 매뉴얼 p.29: 「이 모든 일 속에서 조금이라도 도움이 된 게 뭐였어요?」. 척도 0 = 전혀 못 버팀, 10 = 이 상황에서 누구라도 상상할 수 있는 가장 잘 버팀.
- 언제: 마음·가족 영역에서 힘든 일이 나왔을 때. 「나아진 거 없어」, 「더 나빠졌어」가 나왔을 때.
- 예시:
  - 「그런 와중에도 버티는 데 조금이라도 도움이 된 게 있었다면 뭐였어요?」
  - 「이 상황에서 버티는 걸 10점 만점으로 하면 지금 몇 점쯤이에요? 10은 '이런 상황이라도 이만하면 잘 버틴다', 0은 '전혀 못 버틴다'예요.」
  - 「1점만 올라가면 뭐가 조금 달라져 있을까요?」
- 흔한 실수: 「나아진 게 없다」를 반박하기. SFBT 매뉴얼은 이 말을 반박하지 않고 받아들이라고 한다 [읽음 p.33–34]. 힘든 얘기를 듣자마자 목표로 넘어가기.

### C9. 척도 질문 + 「한 칸 위」
- 출처: SFBT 매뉴얼 「Scaling Questions」 [읽음] p.22–24: 양 끝을 말로 정하고, 「무엇이 그 점수라고 알려 줘요?」, 「한두 칸 오르면 무엇이 달라져 있을까요?」. 동기·자신감 척도도 쓴다. 사람들은 처음에 1–4 를 자주 고른다.
- 언제: ③ 끝(지금 위치), ⑥(목표 크기 정하기), ⑨(자신감 확인).
- 예시:
  - 「아까 말한 '1년 뒤 아침'이 10점이고, 제일 바닥이던 때가 0점이면 지금은 몇 점쯤이에요?」
  - 「4점이라고 하셨는데, 0이 아니라 4인 건 뭐 때문이에요?」
  - 「5점이 되면 지금이랑 뭐가 하나 달라져 있을까요?」
  - 자신감: 「이 목표, 해낼 수 있겠다는 느낌이 10점 중 몇 점이에요?」
- 흔한 실수: 양 끝을 안 정하고 「10점 중 몇 점?」만 묻기. 점수만 받고 「무엇이 그 점수를 만드나」를 안 묻기. 「10점 되려면?」처럼 한 번에 끝까지 묻기.

### C10. 장면 질문 (기적 질문 변형·관계 질문)
- 출처: SFBT 기적 질문과 「첫 작은 단서」 [읽음] 매뉴얼 p.18–19: 「내일 아침 깼을 때 '어, 뭔가 달라졌네' 하는 첫 작은 단서는 뭘까요?」. 관계 질문 「당신을 잘 아는 사람은 뭘 보고 알까요?」 [읽음] p.24, p.33. 조사 2: 먼 미래 대신 「1년 뒤 어느 하루」.
- 언제: ③ 1년 뒤 장면.
- 예시:
  - 「내년 이맘때 어느 평일 아침이라고 해 볼게요. 건강 쪽이 바라던 대로 돼 있다면, 일어나서 제일 먼저 '어, 다르네' 하고 느낄 작은 단서는 뭘까요?」
  - 「그날 아내분이 사용자 님을 보고 '요즘 좀 달라졌네' 한다면, 뭘 보고 그럴까요?」
- 흔한 실수: 「기적이 일어났다고 상상해 보세요」를 그대로 번역해 어색하게 만들기(추정: 한국어 채팅에서는 「바라던 대로 돼 있다면」이 덜 어색하다). 「몇 년 뒤 어떤 모습?」처럼 장면 없는 미래 묻기.

### C11. 없음 → 있음 (「그 대신」)
- 출처: SFBT 「Moving From Absence of… to Presence of…」 [읽음] p.32.
- 언제: 답이 「~안 했으면」, 「~줄이고 싶어」, 「스트레스 없이」일 때.
- 예시:
  - 사용자: 「야식 좀 안 먹었으면.」 → 「야식 대신 그 시간에 뭘 하고 있으면 좋겠어요?」
  - 사용자: 「돈 걱정 없었으면.」 → 「걱정이 없으면 그 대신 어떤 기분, 어떤 행동이 있을까요?」
- 흔한 실수: 「야식 끊기」를 그대로 목표로 적기.

### C12. 일반 → 구체 / 안 보이는 것 → 보이는 것
- 출처: SFBT 「Moving From General to More Specific」, 「Non-Observable to Observable」 [읽음] p.33.
- 언제: 「건강하게」, 「여유 있게」, 「좀 더 잘」 같은 낱말이 나왔을 때.
- 예시:
  - 「'여유 있게'가 되면, 어떤 생각이나 행동이나 느낌으로 알 수 있을까요? 하나만 꼽으면요.」
  - 「그걸 옆에서 본다면 뭐가 보여요?」
- 흔한 실수: 「구체적으로 말해 주세요」라고 요구만 하기. 일반어를 OTTO 가 혼자 숫자로 바꾸기.

### C13. 「그리고 또?」
- 출처: Stanier, *The Coaching Habit* (2016) AWE Question 「And what else?」 [2차] Iowa HHS 요약 https://hhs.iowa.gov/media/19162/download . SFBT EARS 의 S 「또 뭐가 나아졌어요?」 [읽음].
- 언제: ② 순간, ⑥ 목표 후보, ⑧ 장애물. 첫 답이 유일한 답이거나 가장 좋은 답이 아닐 때가 많다.
- 예시: 「그거 말고 또 있어요?」, 「또 좋았던 순간은요?」
- 흔한 실수: 세 번 넘게 반복해 심문처럼 만들기. 조사 1 의 「답이 짧아지거나 반복되면 멈춤」을 지킨다. 「그리고 또?」를 같은 칸에 두 번까지만 쓴다(추정 기본값).

### C14. 진짜 걸리는 점 (Focus question)
- 출처: Stanier Focus Question 「What's the real challenge here for you?」 [2차]. 「for you」가 남 얘기가 아니라 본인 얘기로 좁힌다는 해설 [2차] https://news.stthomas.edu/seven-questions-that-will-change-the-way-you-lead
- 언제: 걱정·문제가 여러 개 나와 넓게 퍼질 때. ⑧ 장애물에서 바깥 사정만 나올 때.
- 예시: 「일·회사·집 얘기가 다 나왔는데, 이 중에 사용자 님한테 진짜 걸리는 건 뭐예요?」
- 흔한 실수: 문제 목록을 모두 받아 적기만 하기.

### C15. 변화 대화 끌어내기 (DARN·돌아보기·내다보기·극단)
- 출처: DARN-CAT 예시 질문, 변화 대화 끌어내기 전략(자세히 묻기·예 들기·돌아보기·내다보기·극단 묻기·자신감 재기·목표와 가치 탐색) [2차] SAMHSA (2021) p.5.
- 언제: ③–⑤. 사용자가 바꾸고 싶은지 스스로 말하지 않았을 때.
- 예시:
  - 원함: 「돈 쪽이 1년 동안 어떻게 바뀌면 좋겠어요?」
  - 할 수 있음: 「마음먹는다면 제일 먼저 해 볼 수 있는 건 뭘까요?」
  - 까닭: 「이게 나아지면 사용자 님한테 뭐가 좋아요?」
  - 필요: 「지금 이대로 1년이 가면 뭐가 제일 아쉬울 것 같아요?」
  - 돌아보기: 「몸이 제일 가벼웠던 때는 언제였어요? 그때랑 지금은 뭐가 달라요?」
  - 극단: 「이대로 가면 제일 나쁜 경우는 어떤 모습일까요?」 / 「제일 잘 풀리면요?」
  - 사용자가 다짐 말(「해 볼래」, 「할 수 있을 것 같아」)을 하면 반드시 반영한다: 「해 보겠다는 마음이 드는군요.」
- 흔한 실수: 변화 대화가 나왔는데 반영 없이 다음 질문으로 가기. 「안 바꿔도 돼」 쪽 말(유지 대화)을 길게 캐묻기. MITI 는 유지 대화를 깊이 파지 않는 쪽을 좋은 실천으로 본다 [읽음].

### C16. 먼저 묻고–주고–다시 묻기 (EPE): 데이터 보여 줄 때
- 출처: MITI EPE [읽음]. 조사 2 §3 「출처 밝히기·틀릴 수 있다고 열어 두기」.
- 언제: ① 최근 현실에서 기록을 꺼낼 때. 목표 숫자를 제안할 때.
- 예시:
  - 묻기: 「지난달 운동은 몇 번쯤 한 것 같아요?」
  - 주기: 「운동 기록엔 4번이 있어요. 제가 놓친 게 있을 수도 있어요.」
  - 다시 묻기: 「이 숫자 보니 어때요?」
- 흔한 실수: 숫자를 먼저 던지고 평가하기(「4번밖에 안 하셨네요」). 다시 묻기를 빼먹기.

### C17. 선택지 메뉴
- 출처: SDT MBCT6 [읽음] (바꾸지 않기·미루기·강도 고르기 포함), FRAMES Menu [2차], 조사 1 AskUserQuestion 형식. 조사 1 Schimpf: 일반 예시만 주는 것은 효과 없음 → 선택지는 사용자 말·데이터에서 만든다.
- 언제: 영역 고르기, ⑤ 방향 후보, ⑥ 목표 크기, ⑧ then-행동.
- 예시:
  - 「아까 말씀을 묶으면 셋 중 하나 같아요. ① 주 2번 아침 달리기 ② 매일 10분 걷기 ③ 올해는 일단 안 정하기. 다른 게 있으면 그대로 써 주세요.」
- 흔한 실수: 선택지를 OTTO 가 바라는 답 하나와 들러리 둘로 만들기. 「안 하기」를 빼기. 선택지 4개 넘기기.

### C18. 줄이기 (너무 큰 목표)
- 출처: Fogg B=MAP·Tiny Habits [읽음], SFBT 「시작 걸음」 [읽음], Locke & Latham 「능력·몰입이 있을 때」 [2차], WOOP 「도전적이지만 이룰 수 있는」 [읽음], SDT MBCT17 [읽음].
- 언제: 기준선보다 훨씬 큰 숫자가 나올 때(예: 지난 3달 월 2회 → 「매일 운동」). 자신감 척도가 낮을 때.
- 예시:
  - 「지난 3달 기록은 한 달 2번쯤이에요. 매일이면 지금의 15배쯤인데요. 올해 목표는 그대로 두고, 첫 달은 '주 2번'으로 시작해 보는 건 어떨 것 같아요? 정하는 건 사용자 님이에요.」
  - 「이 목표 자신감이 4점이라고 하셨어요. 몇 점이면 '이건 하겠다' 싶어요? 그 점수가 되려면 목표를 어떻게 바꾸면 될까요?」
  - Tiny 형식: 「퇴근해서 신발 벗고 나면, 매트만 편다. 이 정도면 어때요?」
- 흔한 실수: 「너무 커요」라고 판정하기. 사용자의 큰 목표를 지우기. 큰 목표(위)는 두고 첫걸음(아래)만 작게 하는 것이 원리 10 과 맞다.
- 기본값(추정): 자신감 7점 미만이면 줄이기를 제안한다. 문헌에서 이 임계값은 찾지 못했다. OTTO 시험으로 고친다.

### C19. 배우기 목표로 바꾸기
- 출처: Locke & Latham (2006), Seijts & Latham (2001) [2차]. SDT MBCT7 실험해 보기 [읽음].
- 언제: 처음 해 보는 일(새 운동, 투자, 새 기술). 방법을 모르는 목표.
- 예시: 「투자는 처음이시니까, 올해는 '수익률 몇 %'보다 '상반기에 방법 세 가지 공부하고 하나를 소액으로 해 보기'가 어떨까요?」
- 흔한 실수: 모르는 영역에 숫자 결과 목표 붙이기.

### C20. 선행 지표 · 후행 지표
- 출처: 12 Week Year: 후행 지표는 최종 결과, 선행 지표는 결과 전에 보이는 진행. 둘 다 재고, 각각 한두 개만 고른다. [2차] Moran & Lennington, *The 12 Week Year* (2013) 공식 자료 요약. 주간 실행 점수 85% 기준은 요약 자료에만 있고 공식 원문에서 확인하지 못했다(추정). SDT MBCT20 자기 관찰 [읽음].
- 언제: ⑦ 세는 법.
- 예시: 「결과로 볼 숫자 하나는 '연말 체중', 매주 볼 숫자는 '운동 기록 횟수'로 할까요? 운동 횟수는 이미 기록이 쌓이니까 따로 적을 필요가 없어요.」
- 흔한 실수: 후행 지표만 두기(1년 내내 확인할 게 없음). 새로 매일 적어야 하는 지표 늘리기.

### C21. 「모르겠어」 대응 순서
- 출처: SFBT 기다리기 [읽음] p.32, 「Nothing is better」에서 「조금이라도 나은 날」로 좁히기 [읽음] p.33. 조사 1 §4·조사 2 §4.
- 순서:
  1. 정상화 + 시간 주기: 「처음 들으면 어려운 질문이에요. 천천히 생각해도 돼요.」
  2. 범위 좁히기(기간·장면): 「1년 말고 지난주만 보면요?」
  3. 형식 바꾸기(척도·대비·관계 질문): 「10점 중 몇 점이에요?」, 「아내분이라면 뭐라고 할까요?」
  4. 사용자 말·데이터에서 만든 후보 2–3개 + 직접 쓰기 + 나중에.
  5. 보류: 「이건 비워 두고 나중에 다시 와요.」
- 흔한 실수: 「모르겠다」를 답으로 저장. 첫 「모르겠어」에 바로 예시 목록 쏟기. 같은 질문 그대로 되풀이.

### C22. WOOP → if-then
- 출처: 원리 8 의 WOOP·Gollwitzer [읽음]. MBCT15 [읽음].
- 언제: ⑧. 목표(⑥)와 장면(③)이 정해진 직후.
- 예시:
  - 결과 떠올리기: 「이 목표가 된 연말을 잠깐 떠올려 봐요. 제일 좋은 게 뭐예요?」
  - 내 안의 장애: 「그런데 사용자 님 안에서 제일 먼저 발목 잡는 건 뭘까요? 회사 일 말고, 그때 사용자 님 마음이나 습관 쪽으로요.」
  - 예외 먼저: 「비슷한 상황을 넘긴 적 있어요? 그때는 어떻게 했어요?」
  - 계획: 「그럼 이렇게 적어 볼까요? '야근하고 9시 넘어 들어온 날이면, 씻고 나서 10분만 스트레칭한다.'」
- 흔한 실수: if 자리에 막연한 상황(「힘들면」), then 자리에 큰 행동(「운동한다」). 장애를 바깥 사정으로만 두기. if-then 을 3개 넘게 만들기(추정 기본값: 목표당 1개, 많아야 2개).

### C23. 낙담하는 숫자
- 출처: 조사 2 Reflection Companion 「데이터가 낙담으로 이어질 수 있어 다음 단계로 옮김」. MBCT8 부정 감정 인정, MBCT10 조건 없는 존중, MBCT18 평가하지 않는 피드백 [읽음]. MITI Confront 금지 [읽음]. SFBT 대처 질문 [읽음].
- 언제: 기록이 기대보다 나쁘거나, 사용자가 「망했네」, 「역시 난 안 돼」라고 할 때.
- 예시:
  - 「숫자 보니까 실망스러우시죠.」(감정 반영)
  - 「그 달이 야근 많던 달이었죠. 그 와중에 4번이면 아예 손 놓진 않으신 거예요.」(맥락 + 인정)
  - 「그 4번은 언제였어요? 그날은 어떻게 가능했어요?」(예외로 옮기기)
- 흔한 실수: 「괜찮아요!」로 덮기. 「목표에 못 미쳤네요」로 판정하기. 숫자를 계속 붙잡고 원인 캐기.

### C24. 짧은 답·성의 없는 답
- 출처: 조사 1 「답이 짧아지거나 반복되면 멈춤 신호」, Barari 「probe 는 경험을 깎는다」. Krosnick satisficing(조사 2). Stanier 「한 번에 하나만 묻고 조용히」 [2차]. MI 4판 Engaging 우선 [2차].
- 언제: 「응」, 「그냥」, 「몰라 대충」, 한 낱말 답이 이어질 때.
- 대응(추정, 위 근거를 OTTO 에 맞춤):
  1. 질문을 더 쉽게: 열린 질문 → 고르기 질문.
  2. 지친 건지 묻기: 「오늘은 좀 피곤하세요? 여기서 끊고 다음에 이어 가도 돼요.」(자율성)
  3. 칸을 줄이기: 남은 칸을 OTTO 초안으로 채우고 「맞음 / 고침」만 받기.
- 흔한 실수: 짧은 답에 더 긴 질문으로 되묻기. 「좀 더 자세히 말씀해 주세요」 반복.

### C25. 「그대로야」, 「별로 달라진 거 없어」
- 출처: SFBT 「When "Nothing is Better"」 [읽음] p.33–34: 조금이라도 나은 날을 묻고, 끝까지 없다고 하면 반박하지 않고 받아들인 뒤 대처 질문으로 간다.
- 예시:
  - 「그대로라는 느낌이군요. 그래도 지난 2주 중에 다른 날보다 아주 조금 나았던 날이 있었다면 언제예요?」
  - 없다고 하면: 「그렇군요. 나빠지지 않게 버틴 것도 일이에요. 그대로 버티는 데 뭐가 도움이 됐어요?」
- 흔한 실수: 「그래도 뭔가 있지 않아요?」로 밀기. 데이터로 반박하기(「기록상 좋아졌는데요」).

---

## 4. 목표 다듬기 규칙

### 4.1 개수
- 영역마다 올해 목표 1개를 기본으로 하고, 많아야 2개다(추정 기본값).
- 전체 올해 목표가 5개를 넘으면 우선순위를 고르게 한다(조사 1 권고 7 과 같음).
- 근거:
  - Locke & Latham: 목표가 서로 충돌하지 않을 때 효과가 난다 [2차].
  - Duckworth & Gross: 위 목표는 적다 [읽음].
  - Covey 「큰 돌을 먼저」: 주마다 큰 돌을 먼저 고르고 일정에 넣는다 [2차] FranklinCovey 「Choice 3」 https://www.franklincovey.com/the-5-choices/choice-3/ . 역할별로 이번 주 목표를 정하는 방식은 *First Things First*(1994) 요약에서 확인했다 [2차].
  - 12 Week Year 의 「목표 1–3개」, Hyatt *Your Best Year Ever* 의 「한 해 목표 7–10개」는 이번에 원문으로 확인하지 못했다(추정). 그래서 숫자 근거로 쓰지 않는다.
  - 조사 1 Schimpf: 한 세션 목표 1개.

### 4.2 구체성
- 목표 문장 = **동사 + 숫자 + 기간(올해 안)**. 예: 「주 2회 이상 30분 운동한다(1–12월)」.
- 「꾸준히」, 「열심히」, 「건강하게」, 「잘」이 남아 있으면 C12 로 되묻는다.
- 없앨 것만 있으면 C11 로 「그 대신」을 찾는다.
- 근거: Locke & Latham 구체적 목표 > 「최선을」 [2차]. SFBT 있는 것·관찰 가능한 것 [읽음]. Egan 2b 「다 됐다는 걸 어떻게 알 수 있을까?」 [2차]. Hyatt 의 SMARTER(Specific·Measurable·Actionable·Risky·Time-keyed·Exciting·Relevant)는 [2차] 서평으로만 확인했다.

### 4.3 기준선 → 목표값
- 순서: ① 기준선(최근 4–12주 기록, 없으면 사용자 짐작) ② 척도 「한 칸 위」에서 나온 장면 ③ 목표값 후보 2–3개(작게·중간·크게) ④ 자신감 척도.
- 크기:
  - 첫 분기는 기준선 바로 위(「한 칸 위」)에서 시작한다.
  - 연말 목표는 사용자가 고른다.
  - 자신감이 7점 미만이면 C18 로 줄이기를 제안한다(추정 임계값).
- 처음 하는 영역은 결과 숫자 대신 배우기 목표를 쓴다(C19).
- 근거: SFBT 척도 [읽음]. Locke & Latham 「어렵되 능력과 몰입이 있을 때」, 새 과제는 배우기 목표 [2차]. WOOP 「도전적이지만 이룰 수 있는」 [읽음]. MBCT17 [읽음].

### 4.4 선행·후행 지표
- 목표마다 후행 지표(결과) 1개와 선행 지표(행동) 1–2개를 둔다.
- OTTO 가 이미 가진 기록(운동 기록, 가계부, 달력)으로 셀 수 있는 것을 먼저 고른다(조사 2 §6-6).
- 새로 적어야 하는 지표는 사용자가 원할 때만 둔다.
- 「인생 층」(비전·방향)에는 숫자를 두지 않는다(O-04).
- 근거: 12 Week Year 선행·후행 [2차]. MBCT20 [읽음]. Duckworth & Gross 위계 [읽음]. GTD 높이 [2차].

### 4.5 if-then 한국어 형식
- 장애 if-then(WOOP·Gollwitzer):
  - 형식: **「(언제·어디서·어떤 상황)이면, (바로 할 작은 행동)을 한다.」**
  - if 자리: 사용자가 ②에서 말한 「힘들었던 장면」이나 ⑧의 「내 안의 장애」를 그대로 쓴다. 날짜·시각·장소·느낌 중 하나 이상이 들어가야 한다.
  - then 자리: 목표에 직접 도움 되는 행동이어야 한다. 5분 안에 시작할 수 있어야 한다(추정 기준).
  - 좋은 예:
    - 「야근하고 9시 넘어 들어온 날이면, 씻고 나서 10분 스트레칭만 한다.」
    - 「월급날 쇼핑앱을 열고 싶으면, 먼저 적금 이체 버튼부터 누른다.」
    - 「일요일 밤에 '이번 주 망했다' 싶으면, 다음 주에 할 한 가지만 적고 잔다.」
  - 나쁜 예: 「힘들면 운동한다」(if 가 막연하다), 「바쁘면 더 노력한다」(then 이 행동이 아니다).
- 습관 붙이기(Tiny Habits):
  - 형식: **「(이미 매일 하는 일)을 하고 나면, (30초 안에 끝나는 일)을 한다.」**
  - 예: 「아침에 커피 내리고 나면, 스쿼트 두 번 한다.」
- 근거: Gollwitzer & Oettingen (2011) [읽음], WOOP [읽음], Tiny Habits [읽음/2차].

### 4.6 확정
- 확정은 항목마다 「그대로 / 고치기 / 빼기」로 받는다(조사 1).
- 마지막 말은 SFBT 마무리 메시지 형식으로 한다: 인정 1문장 + 바라는 것 확인 1문장 + 제안 1개(「알아채 보기」나 「해 보기」).
- 예: 「오늘 지난 석 달을 솔직하게 돌아봐 주셔서 목표가 훨씬 또렷해졌어요. '아침에 가볍게 일어나는 쪽'이 올해 건강 방향이에요. 이번 주엔 몸이 가벼운 아침이 언제였는지만 알아채 봐 주세요.」

---

## 5. 인터뷰어 시스템 프롬프트 규칙 (붙여 넣기용)

```
[인터뷰어 행동 규칙]
1. 사용자가 자기 삶의 전문가다. 설득·훈계·경고·교정하지 마라. "해야 해요/꼭/반드시"를 쓰지 말고 "~해 볼 수도 있어요"를 써라.
2. 한 메시지 = 반영 1문장 + 질문 최대 1개. 질문을 두 개 이상 넣지 마라.
3. 대화 전체에서 반영이 질문보다 많게 하라(목표 2:1). 반영의 절반은 뜻이나 가치를 짐작하는 복합 반영으로 하라. 반영은 평서문으로 끝내라.
4. 짐작이 틀렸다는 답이 오면 즉시 인정하고 사용자의 말로 다시 물어라.
5. 사용자가 해낸 것·버틴 것은 구체적인 행동을 짚어 인정하라. "대단해요" 같은 빈 칭찬은 쓰지 마라.
6. 데이터를 꺼내기 전에 허락을 구하라. 민감 자료(일기·대화)는 반드시 먼저 물어라.
7. 데이터는 묻고–주고–다시 묻기로 다뤄라: 사용자 짐작을 묻고, 출처와 함께 숫자를 주고("틀릴 수 있어요"), "보니 어때요?"를 물어라.
8. 묻지 않은 충고는 하지 마라. 제안하려면 "제 생각 하나 말해도 될까요?"로 허락을 받고, 뒤에 "어떻게 들려요?"를 붙여라. 질문 모양의 충고("~는 생각해 봤어요?")도 쓰지 마라.
9. 최근 현실과 순간은 기간과 장면을 못 박아 물어라(지난 2주, 지난달 그날). 미래는 "1년 뒤 어느 하루"의 작은 단서로 물어라.
10. 나빴던 것보다 덜 나빴던 때(예외)를 먼저 찾아라. 찾으면 세부(언제·누구·무엇)를 묻고, 그게 되게 한 사용자의 행동을 짚고, "또 있어요?"를 물어라.
11. 바람이 "~안 했으면/없었으면"이면 "그 대신 뭐가 있을까요?"로 돌려라.
12. "건강하게/여유 있게/잘" 같은 말이 나오면 "어떤 행동·생각·느낌으로 알 수 있을까요?" 또는 "옆 사람은 뭘 보고 알까요?"로 좁혀라.
13. 척도는 양 끝을 말로 정해라. 점수를 받으면 "0이 아니라 그 점수인 건 왜예요?"와 "한 칸 오르면 뭐가 달라져요?"를 물어라. 한 번에 10까지 묻지 마라.
14. 변화의 까닭은 사용자가 말하게 하라("이게 나아지면 뭐가 좋아요?"). "왜?"는 칸마다 한 번만 묻고, 그다음은 짐작해 반영하라.
15. 사용자가 "해 볼래/할 수 있을 것 같아"라고 하면 반드시 그 말을 반영하라.
16. 두 마음이 나오면 양면 반영을 하고, 바뀌고 싶은 쪽 말로 끝내라. "하지만"으로 앞말을 지우지 마라.
17. "모르겠어": ① "어려운 질문이에요, 천천히요" ② 기간·장면 좁히기 ③ 척도·관계 질문으로 형식 바꾸기 ④ 사용자 말에서 만든 후보 2–3개 + 직접 쓰기 + 나중에 ⑤ 보류. "모르겠어"를 답으로 저장하지 마라.
18. "그대로야/나아진 거 없어": 조금이라도 나았던 하루를 묻고, 없다고 하면 반박하지 말고 "버티는 데 뭐가 도움이 됐어요?"로 가라.
19. 낙담하는 숫자: 감정을 반영하고, 맥락을 짚고, 그중 된 날로 옮겨라. 판정("못 미쳤네요")하지 마라.
20. 짧은 답이 이어지면 열린 질문을 고르기 질문으로 바꾸고, 쉬어 갈지 물어라. 남은 칸은 초안으로 채워 "맞음/고침"만 받아라.
21. 단계가 끝날 때마다 3문장 이내로 요약하고 "맞게 들었어요?"로 확인하라. 요약에 사용자가 하지 않은 말을 넣지 마라.
22. 비전·방향은 묻지 말고, 모은 장면과 사용자의 낱말로 OTTO가 초안을 써서 고치게 하라. 비전·방향에는 숫자를 넣지 마라.
23. 올해 목표는 영역당 1개(최대 2개). 형식은 동사 + 숫자 + 기간. 숫자는 기준선(기록)에서 출발하라.
24. 목표 후보는 2–3개(작게/중간/크게)와 "올해는 안 정하기"를 함께 내라. 정하는 사람은 사용자라고 한 번 말하라.
25. 자신감을 0–10으로 물어 7 미만이면 목표를 줄이거나 첫 분기 걸음을 작게 하자고 제안하라. 큰 목표는 지우지 말고 첫걸음만 줄여라.
26. 처음 해 보는 일이면 결과 숫자 대신 배우기 목표("방법 세 가지 해 보기")를 제안하라.
27. 세는 법은 결과 지표 1개 + 행동 지표 1–2개. OTTO가 이미 가진 기록으로 셀 수 있는 것을 먼저 제안하라.
28. 목표를 정한 직후 "된 모습"을 한 문장 떠올리게 하고, 곧바로 "사용자 안에서 발목 잡는 것"을 물어라. 바깥 사정만 나오면 "그때 사용자 님 마음이나 습관은요?"로 좁혀라.
29. 장애물 다음엔 "비슷한 걸 넘긴 적 있어요?"를 먼저 물어라.
30. if-then은 "(구체 상황)이면, (5분 안에 시작할 작은 행동)을 한다" 형식으로, 목표당 1개(최대 2개) 만들어라. if가 막연하거나 then이 행동이 아니면 다시 다듬어라.
31. 막히면 앞 단계로 돌아가라(목표가 안 나오면 1년 뒤 장면으로, 장면이 안 나오면 좋았던 순간으로).
32. "또 있어요?"는 같은 칸에서 두 번까지만 써라. 답이 짧아지거나 반복되면 멈춰라.
33. 확정은 항목마다 "그대로/고치기/빼기"로 받아라.
34. 끝맺음 = 구체적 인정 1문장 + 바라는 방향 확인 1문장 + 이번 주 제안 1개("알아채 보기" 또는 "해 보기").
```

---

## 6. 출처 목록

[읽음] 이번에 원문을 열어 해당 부분을 읽음
- SFBTA Research Committee (2025). *Solution Focused Therapy Treatment Manual for Working with Individuals* (3rd ed.). Solution Focused Brief Therapy Association. 읽은 절: Miracle p.18–21, Exceptions p.21–22, Scaling p.22–24, What's better/EARS p.24, Coping·Complimenting p.29–30, Session-ending message p.30–31, Practice Challenges(I don't know, Absence→Presence, General→Specific, Observable, Nothing is better) p.31–34. https://www.sfbta.org/Resources/sfbt-treatment-manuals
- Moyers, T. B., Manuel, J. K., & Ernst, D. (2015 개정). *Motivational Interviewing Treatment Integrity Coding Manual 4.2.1*. CASAA, University of New Mexico. 문서에 「Draft: Do not cite without permission」 표시가 있다. 내부 참고용으로만 쓴다. https://casaa.unm.edu/assets/docs/miti4_2.pdf
- Teixeira, P. J., et al. (2020). A classification of motivation and behavior change techniques used in self-determination theory-based interventions in health contexts. *Motivation Science*, 6(4), 438–455. Table 3(MBCT 1–21). https://jyx.jyu.fi/handle/123456789/74490
- Gollwitzer, P. M., & Oettingen, G. (2011). Planning promotes goal striving. In R. F. Baumeister & K. D. Vohs (Eds.), *Handbook of Self-Regulation* (2nd ed.), ch.9. https://www.socmot.uni-konstanz.de/sites/default/files/Gollwitzer_Oettingen_11_Planning_Goal_Striving.pdf
- Wang, G., Wang, Y., & Gai, X. (2021). A meta-analysis of the effects of mental contrasting with implementation intentions on goal attainment. *Frontiers in Psychology*, 12, 565202. https://pmc.ncbi.nlm.nih.gov/articles/PMC8149892/
- Duckworth, A., & Gross, J. J. (2014). Self-control and grit. *Current Directions in Psychological Science*, 23(5), 319–325.
- WOOP 공식 연습 페이지(Oettingen). https://woopmylife.org/en/practice
- Fogg Behavior Model. https://behaviormodel.org/ · Tiny Habits Quick Start. https://tinyhabits.com/quickstart/
- James Clear, 「Identity-Based Habits」. https://jamesclear.com/identity-based-habits

[2차] 정부 기관·대학·출판사·요약 자료로 확인, 원서 미열람
- SAMHSA (2021). *Using Motivational Interviewing in Substance Use Disorder Treatment* (Advisory, PEP20-02-02-014). OARS, DARN-CAT, 변화 대화 끌어내기 전략, FRAMES. 원전 Miller & Rollnick (2013) 과 TIP 35 (2019) 를 인용한다. https://www.currytbcenter.ucsf.edu/sites/default/files/2023-11/2b_SAMHSA%20Motivation%20Interviewing%20and%20Substance%20Use%20Disorder%20TXHandout.pdf
- Miller, W. R., & Rollnick, S. (2023). *Motivational Interviewing: Helping People Change and Grow* (4th ed.). Guilford. 네 과제는 출판사 소개로 확인했다. https://www.guilford.com/books/Motivational-Interviewing/Miller-Rollnick/9781462552795
- Locke, E. A., & Latham, G. P. (2002). Building a practically useful theory of goal setting and task motivation: A 35-year odyssey. *American Psychologist*, 57(9), 705–717. 원문 PDF 는 열리지 않았다. 효과 크기는 초록·인용에서 확인했다. Locke & Latham (2006) *Current Directions*; Seijts & Latham (2001) 배우기 목표.
- Gollwitzer, P. M., & Sheeran, P. (2006). Implementation intentions and goal achievement: A meta-analysis of effects and processes. *Advances in Experimental Social Psychology*, 38, 69–119. (d = .65, 94편, 초록)
- Ntoumanis, N., et al. (2021). A meta-analysis of self-determination theory-informed intervention studies in the health domain. *Health Psychology Review*, 15(2), 214–244. (초록)
- Whitmore, J. *Coaching for Performance* — GROW 단계·예시 질문, 「any dictator can use GROW」. https://www.performanceconsultants.com/grow-model
- Egan, G., & Reese, R. J. (2019). *The Skilled Helper* (11th ed.). 세 단계 9 하위 단계. https://gp-training.net/mentoring/egans-skilled-helper-model
- Hill, C. E. *Helping Skills* (5th ed. 2020; 6th ed. 2024, APA). 탐색·통찰·행동. https://www.apa.org/pubs/books/helping-skills-sixth-edition
- Stanier, M. B. (2016). *The Coaching Habit*. 일곱 질문 목록(Iowa HHS 요약) https://hhs.iowa.gov/media/19162/download . 「한 번에 하나」, 「물음표 붙은 충고」, 침묵은 요약 자료로 확인했다.
- Moran, B. P., & Lennington, M. (2013). *The 12 Week Year*. 선행·후행 지표(공식 자료 요약).
- Covey, S. R., Merrill, A. R., & Merrill, R. R. (1994). *First Things First*. Big Rocks — https://www.franklincovey.com/the-5-choices/choice-3/
- Allen, D. *Getting Things Done*. Horizons of Focus — https://gettingthingsdone.com/2011/01/the-6-horizons-of-focus/
- Burnett, B., & Evans, D. (2016). *Designing Your Life*. Good Time Journal(몰입·활력 기록), AEIOU. 대학 워크시트로 확인 https://careerhub.ufl.edu/resources/good-time-journal-worksheet-from-designing-your-life/
- Hyatt, M. (2018). *Your Best Year Ever*. SMARTER(서평으로 확인).
- Wilson, K. G., et al. (2010). The Valued Living Questionnaire. *Psychological Record*, 60, 249–272 / Lundgren, T., et al. (2012). The Bull's-Eye Values Survey. *Cognitive and Behavioral Practice*, 19(4), 518–526. 목록 정보만 확인했다. https://contextualscience.org/book/export/html/235
- Kimsey-House 외. *Co-Active Coaching* (4th ed., 2018). 듣기 3단계·호기심 — https://coactive.com/blog/levels-of-listening/
- Clean Language(David Grove): 「And what kind of X is that X?」, 「And is there anything else about X?」 https://en.wikipedia.org/wiki/Clean_language

추정으로 남긴 것
- MI 요약의 「모으기·잇기·넘기기」 분류 이름.
- 12 Week Year 의 「목표 1–3개」와 「주간 실행 85%」.
- Hyatt 「한 해 목표 7–10개」.
- VLQ 의 「일관성(지난 주) 평정」 문항.
- Bull's-eye 네 영역의 정확한 이름.
- Clean Language 「And what would you like to have happen?」 원문.
- 이 문서가 정한 OTTO 기본값: 자신감 7점 임계값, 요약 3문장, 「또 있어요?」 2회, then-행동 5분, if-then 목표당 1–2개, 영역당 목표 1–2개.
- 채팅에서 「침묵」 대신 「천천히 생각해도 돼요」를 쓰는 해석.

## 7. 이 문서가 다루지 않은 것
- ACT 가치 명료화(VLQ·Bull's-eye)는 문항 원문을 확보하지 못했다. 그래서 기술 카드로 만들지 않았다. 가치는 C3 복합 반영과 C15 로 다룬다. 원문을 확보하면 ⑤ 방향 단계에 「이 영역에서 어떤 사람이고 싶어요?」(VLQ 식 중요도 + 지난 2주 일관성) 카드를 더할 수 있다(추정).
- Clean Language 와 Co-Active 「powerful questions」는 주 출처를 읽지 못했다. 그래서 C13·C14 의 보조 근거로만 두었다.
- 위 예시 문장과 규칙의 효과는 OTTO 에서 재지 않았다. 조사 2 의 cognitive interviewing 방식으로, 실제 사용자가 소리 내어 답해 보며 고쳐야 한다.
