# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D2·J1 단위를 합쳤고, J2 줄을 하나씩 합쳐 미리 보기(otto.akadia.app, 가짜 데이터)에 바로 배포한다. 방금 J2-4(폰 세션 화면에서 승인 지면을 한 줄로 접기)를 합쳤다.
다음은 남은 J2 단위를 이어 합치고 fable advisor 판정에 따라 다듬는다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · J2-4 합침
- 지금: 폰 세션 화면에서 대화를 위로 굴리거나 다른 보기(문서·터미널 등)로 가면 승인 지면이 한 줄로 접혀 본문이 화면을 다시 쓴다. 접힌 줄에서 바로 「허락」(위험 명령은 두 번), 질문·폴더 신뢰는 「답하기」로 펼친다. 넓은 화면은 그대로
- 다음: 남은 J2 단위 합치기, advisor 검토 뒤 다듬기
- 자세히: docs/open-items.md 「디자인 개편」 칸(J2-4 포함), 합침 커밋 J2-4

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
