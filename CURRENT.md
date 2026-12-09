# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2·J1~J4 단위와 J5-1·J5-3·J5-4·J5-5를 합쳤고, 방금 J5-2(자리 바꿈 교차 페이드 중간에 뜨는 네모 얼룩 — 본문 단이 한 장의 지면으로 넘어가고, 판 색이 바뀌면 느린 제자리 페이드)를 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 J5 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J5-2 합침
- 지금: 자리 바꿈 때 본문 단이 제 바탕을 칠해 네모 얼룩이 사라졌다. 저녁판↔종이처럼 판 색이 바뀌면 --m-turn(700ms) 제자리 교차 페이드
- 다음: 남은 J5 단위 합치기. turn 곡선 앞이 굼뜬지 보기, core 할 일 알림 글 꼴을 receiptText 가 읽게 하는 것
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1~J5-5), 합침 커밋 e58cb13

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
