# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1(디자인 토큰·글꼴·공통 부품, 낡은 전역 CSS 걷어내기)을 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포했다.
다음은 화면 단위(데스크·목차·기록장 등)를 하나씩 바꿔 바로 배포한다. 시험 4,237개 통과. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D1-F1 합침
- 지금: 토큰·글꼴·공통 부품(apps/web/src/design/) 합침, 낡은 화면은 legacy 다리로 유지
- 다음: 화면 단위 차례로 교체·배포
- 자세히: docs/design.md, docs/open-items.md 「디자인 개편」 칸

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
