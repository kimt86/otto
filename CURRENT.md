# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2·J1~J4 단위를 합쳤고, 이제 J5 줄을 하나씩 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 바로 배포한다. 방금 J5-1(OTTO 줄에 「이번 주 러닝 몇 번 했어?」 같은 물음을 치면 기록으로 들어가지 않고 대화로 가서 답이 나옴)을 합쳤다.
다음은 남은 J5 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J5-1 합침
- 지금: OTTO 줄에 친 물음은 화면·core 두 겹에서 명령 규칙을 건너뛰고 대화 시트로 간다. 기록·할 일·일정이 만들어지지 않는다
- 다음: 남은 J5 단위 합치기, /api/records/line 쪽 물음 가리기 검토, advisor 검토 뒤 다듬기
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1 포함), 합침 커밋 J5-1

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
