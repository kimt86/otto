# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1·D1-F2·D2-8·D2-1·D2-4·D2-6·D2-3 에 이어 D2-7(들은 것 — 쉬는 중 화면·듣는 중 자막 판·곁 지면·대화 지면·듣기 설정 시트)을 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 D2 단위(D2-2·D2-5·D2-9)를 하나씩 합쳐 바로 배포한다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-7 합침
- 지금: 모모 G2 화면·대화 목록·하루 대화 꼴(g2-*·talks-*·phone-mic-button)을 지우고 들은 것을 apps/web/src/heard/ 로 새로 짬 — 인주 듣기 단추·기기 낱말·오늘 대화 줄·듣는 중 어두운 자막 판·대화 지면·듣기 설정 시트
- 다음: 나머지 D2 화면 단위(D2-2·D2-5·D2-9) 차례로 합침·배포
- 자세히: docs/design.md §5.5, docs/open-items.md 「디자인 개편」 칸(D2-3·D2-7 포함), docs/migration.md §2.1(D2-7 줄)

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
