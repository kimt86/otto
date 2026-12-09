# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1·D1-F2·D2-8·D2-1·D2-4·D2-6·D2-3·D2-7 에 이어 D2-2(계획 — 「고도」 한 장 지면·줄기·진척의 결·돌아보기 편지·인터뷰 지면)를 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 D2 단위(D2-5·D2-9)를 하나씩 합쳐 바로 배포한다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-2 합침
- 지금: 옛 계획 탭·접이식 카드·review.css 를 지우고 계획을 「고도」 한 장 지면으로 새로 짬 — 인생→해→달→주 층, 고도 눈금, 목표를 잇는 줄기, 요일 점 줄·열두 달 띠(core `GET /api/plan/beats` 추가), 네 걸음 돌아보기 편지, 전체 화면 인터뷰
- 다음: 나머지 D2 화면 단위(D2-5·D2-9) 차례로 합침·배포
- 자세히: docs/design.md §5.2·§6-3, docs/open-items.md 「디자인 개편」 칸(D2-2·D2-3·D2-7 포함)

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
