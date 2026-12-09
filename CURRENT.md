# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1(토큰·부품)·D1-F2(앱 뼈대)·D2-8(OTTO 대화)·D2-1(오늘호)에 이어 D2-4(기록 렌즈 A — 돈·몸·먹은 것: 나날로그 가계부·운동·식사 화면을 지우고 기록장 렌즈로 새로 짬)를 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 자리 화면(계획·기록장 틀·작업실 등) D2 단위를 하나씩 합쳐 바로 배포한다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-4 합침
- 지금: 옛 records/ledger·workout·meal 화면을 지우고 records/lenses/money·body·food(렌즈 = 대표 자리 + 줄 + 펼친 고치기) 합침. 기록장 틀(D2-3)이 서기 전이라 렌즈는 견본 지면과 옛 기록 공간의 공통 목록으로 보인다
- 다음: 나머지 D2 화면 단위(기록장 틀 D2-3 등) 차례로 합침·배포
- 자세히: docs/design.md §5.3, docs/open-items.md 「디자인 개편」 칸(D1-F1·D1-F2·D2-8·D2-1·D2-4)

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
