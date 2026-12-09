# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2 단위 열 개(D1-F1·D1-F2·D2-1~D2-9)를 모두 master 에 합쳤고, 마지막 D2-9(설정 「나와 OTTO」·로그인 문·하루 접기·옛 설정 화면 걷어내기)를 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 fable advisor 판정에 따라 다듬기를 이어 간다(남은 걷어내기: legacy-vars.css 옛 변수 참조). 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-9 합침
- 지금: 설정을 「나와 OTTO」 한 장(리듬·연결·기억·버전 줄 펼치기, 큰 숫자 시각 조작)으로 바꾸고 옛 설정·계정 메뉴 코드를 지움. 로그인 끝남은 화면을 덮는 문, 저녁판 「오늘 닫기」로 하루 접기
- 다음: advisor 검토 뒤 다듬기 단위, legacy-vars.css 걷어내기
- 자세히: docs/design.md, docs/open-items.md 「디자인 개편」 칸(D2-9 포함), 커밋 7ba67aa

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
