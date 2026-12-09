# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1(토큰·부품)·D1-F2(앱 뼈대)·D2-8(OTTO 대화)·D2-1(오늘호)·D2-4(기록 렌즈 A)에 이어 D2-6(작업실 — 목록·프로젝트 방·세션 얼굴)을 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 D2 단위(기록장 틀 D2-3 등)를 하나씩 합쳐 바로 배포한다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-6 합침
- 지금: 옛 projects-view·dispatch-sheet 를 지우고 작업실 목록(내 차례·움직이는 것·조용한 것)·프로젝트 방(room.tsx)·보내기 카운트다운·세션 얼굴(어두운 판, 머리 한 줄, 입력 줄 위로 올라오는 승인 지면) 합침
- 다음: 나머지 D2 화면 단위(기록장 틀 D2-3 등) 차례로 합침·배포
- 자세히: docs/design.md §5.4, docs/open-items.md 「디자인 개편」 칸(D1-F1·D1-F2·D2-8·D2-1·D2-4·D2-6)

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
