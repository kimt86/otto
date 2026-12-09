# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2·J1 단위를 합쳤고, J2 줄을 하나씩 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 바로 배포한다. 방금 J2-5(데스크 영수증 틈과 찾기 결과 다듬기)를 합쳤다.
다음은 남은 J2 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J2-5 합침
- 지금: 영수증과 데스크가 틈 없이 한 장으로 붙고, 영수증은 데스크에서 올라오듯 펼쳐진다. 폰에서는 데스크 뒤에 종이색 페이드를 깐다. 찾기 「지난 대화」는 이름 없는 대화를 첫 내 말로 부르고, 「최근」 줄 오른쪽에 어디(렌즈·프로젝트·세션 등)인지 적는다
- 다음: 남은 J2 단위 합치기, advisor 검토 뒤 다듬기
- 자세히: docs/open-items.md 「디자인 개편」 칸(J2-5 포함), 합침 커밋 J2-5

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
