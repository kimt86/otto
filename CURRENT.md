# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2·J1~J4 단위와 J5-1을 합쳤고, 방금 J5-4(넓은 화면 세션 머리를 작업실 목록과 같은 자리·크기로 맞추고, 빈 OTTO 줄에 커서가 두 겹으로 깜빡이던 것을 없앰)를 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 배포했다.
다음은 남은 J5 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J5-4 합침
- 지금: 넓은 화면 세션 머리 = 눈썹 글(프로젝트·상태) + 명조 표제. 빈 OTTO 줄은 숨쉬는 점만, 글자를 치면 인주 세로선
- 다음: 남은 J5 단위 합치기. 머리가 111→약 180px 로 커진 것이 답답하면 굴릴 때 접는 안(가설)
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1·J5-4), 합침 커밋 3a3ce10

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
