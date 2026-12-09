# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2·J1~J4 단위와 J5-1·J5-3·J5-4를 합쳤고, 방금 J5-5(미리 보기 가짜 자료의 어색한 줄 — 명령 줄에 제목이 보이고, 찾기에 같은 제목이 되풀이되지 않게)를 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 배포했다.
다음은 남은 J5 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J5-5 합침
- 지금: 가짜 자료의 일기·워치 운동·지난 일정 제목을 겹치지 않게 뽑는다. 명령 줄 알림 글을 core 실제 꼴로 넣어 제목이 보이고, 오늘 안경으로 시킨 일 둘이 선다
- 다음: 남은 J5 단위 합치기. core 할 일 알림 글 꼴을 receiptText 가 읽게 하는 것, 일정 넣기 행동의 종류 칸(아직 안 함)
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1·J5-3·J5-4·J5-5), 합침 커밋 90c621c

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
