# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1(토큰·글꼴·공통 부품)에 이어 D1-F2(앱 뼈대: 데스크(OTTO 줄 + 자리 줄)·넓은 화면 세 단·시트·줄 하나로 모든 길)를 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 각 자리 화면(오늘·기록장·작업실 등)을 하나씩 새로 짜 바로 배포한다. 시험 4,237개 통과(pnpm -r test 9개 패키지 합). 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D1-F2 합침
- 지금: 옛 탭바·레일·사이드 내비를 지우고 새 셸(apps/web/src/shell/) — 데스크·목차 단·여백 단·시트 — 합침. 각 자리 화면 안은 아직 옛 모양
- 다음: 화면 단위(오늘·기록장·작업실 …) 차례로 교체·배포
- 자세히: docs/design.md §4, docs/open-items.md 「디자인 개편」 칸(D1-F1·D1-F2)

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
