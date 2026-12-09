# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2 단위를 모두 합쳤고, 다듬기 J1 줄을 하나씩 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 바로 배포한다. 방금 J1-4(사용량·승인함·세션 목록 머리 줄을 같은 낱말 줄·지면 말투로 새로 씀)를 합쳤다.
다음은 남은 J1 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J1-4 합침
- 지금: 코드 칸 세 화면(사용량·승인함·세션 목록)이 같은 낱말 줄(다섯 낱말, 승인함 기다림 수는 인주 숫자)과 같은 머리(눈썹 글 → 표제 → 한 줄)를 씀. 사용량은 0–100 한 눈금 진척 선·먹색 날마다 막대, 승인 단추는 「허락」. 미리 보기에 30일치 지어낸 사용량
- 다음: 남은 J1 단위 합치기, advisor 검토 뒤 다듬기
- 자세히: docs/design.md, docs/open-items.md 「디자인 개편」 칸(J1-4 포함), 합침 커밋 J1-4

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
