# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1(토큰·부품)·D1-F2(앱 뼈대)에 이어 D2-8(OTTO 대화 경험: 말풍선 없는 대화·영수증 줄·시트 멈춤 자리·여백 단·찾기)을 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 자리 화면(오늘·기록장·작업실 등) D2 단위를 하나씩 합쳐 바로 배포한다. 시험 4,231개 통과(pnpm -r test 9개 패키지 합). 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-8 합침
- 지금: 옛 side-conversation·command-palette·chat-sheet 를 지우고 apps/web/src/otto/(대화·영수증·찾기) 합침. 다른 자리 화면 안은 아직 일부 옛 모양
- 다음: 나머지 D2 화면 단위 차례로 합침·배포
- 자세히: docs/design.md §5.6, docs/open-items.md 「디자인 개편」 칸(D1-F1·D1-F2·D2-8)

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
