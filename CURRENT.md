# CURRENT

## 요약
디자인 개편 「오늘호」 끝 — Fable advisor 가 6차 판정에서 짱짱맨(새로움 9·고급 9·유려 9·편함 9·일관 9·기록 9.5)으로 판정했다(master 77302d0). https://otto.akadia.app 미리 보기(가짜 데이터)에 모두 배포돼 있다.
남은 것은 막지 않는 다듬기 몇 줄(docs/open-items.md 끝 칸)과 본 바꿔치기(docs/cutover.md). 사용자가 지금 답할 것은 0개.

## 디자인 개편 · J5-2 합침
- 지금: 자리 바꿈 때 본문 단이 제 바탕을 칠해 네모 얼룩이 사라졌다. 저녁판↔종이처럼 판 색이 바뀌면 --m-turn(700ms) 제자리 교차 페이드
- 다음: 남은 J5 단위 합치기. turn 곡선 앞이 굼뜬지 보기, core 할 일 알림 글 꼴을 receiptText 가 읽게 하는 것
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1~J5-5), 합침 커밋 e58cb13

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
