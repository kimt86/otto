# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2 단위를 모두 합쳤고, 다듬기 J1 줄을 하나씩 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 바로 배포한다. 방금 J1-3(세션 문서·메모·아티팩트 지면 새로 짜기)를 합쳤다.
다음은 남은 J1 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J1-3 합침
- 지금: 세션 옆 판 「문서」는 목차(지금 · 기준 문서 · 작업 일지 · 조사 · 그 밖)와 우리말 이름(CURRENT.md → 「지금 상태」), CURRENT 보기는 인용 요약 + 「내 차례 · 답할 것」. 「메모」는 밑줄 탭 + 명조 쓰기 칸 + 낱말 서식 줄. 「아티팩트」는 프로젝트마다 덮개 격자(견본 페이지는 줄인 미리 보기)
- 다음: 남은 J1 단위 합치기, advisor 검토 뒤 다듬기
- 자세히: docs/open-items.md 「디자인 개편」 칸(J1-3 포함), 합침 커밋 J1-3

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
