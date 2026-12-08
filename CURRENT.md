# CURRENT

## 요약
병렬 묶음 W10(U49 바꿔치기 runbook docs/cutover.md·dry-run 스크립트·모모 소스 대조)을 master 에 합쳤다(충돌 없음, 전체 시험·typecheck 통과). 실제 바꿔치기는 사용자가 runbook 대로 실행한다 — 미리 해 보기는 node scripts/cutover/dry-run.mjs. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U49 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W10 합침 완료(U49 — 문서·스크립트만, 앱 코드 변경 없음). dry-run 시험은 OTTO_DRYRUN_TEST_PORTS 로 받은 포트 칸만 쓰게 함. 기본값은 docs/open-items.md, 함정·사용법은 NOTES.md(50줄 맞추려 U47 가져오기 줄·launchctl 함정 줄에 합침)
- 다음: 사용자 바꿔치기 실행(docs/cutover.md). 열린 줄: 안경 첫 연결 4자리 번호 확인, apps/g2 의 모모 이름(VITE_MOMO_G2_URL) 정리, U44 열림 줄
- 자세히: docs/cutover.md, docs/open-items.md U49 칸, scripts/cutover/dry-run.mjs·momo-coverage.mjs
