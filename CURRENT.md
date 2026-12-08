# CURRENT

## 요약
완성도 검토 반복(G1~G4)이 끝났고, 이번 advisor 확인에서 기본값 전부를 그대로 두기로 했다(O-01~O-19 와 맞음). 시험 4,113개·typecheck·check-secrets·coverage·dry-run·직접 띄우기 모두 통과, 찾은 문제 둘(H1-1 목표 셈 부풀림·H1-2 안경 HUD 기록 일정)은 아직 master 에 안 들어와 남은 문제다.
사용자가 지금 답할 것은 0개이고, 바꿔치기 날 실기기·실제 Google·실제 모모 DB 확인만 남았다.

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝(G1~G4 합침), advisor 기본값 판단 반영, H1-1·H1-2 합치기 대기, 사용자 검토 대기
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md, docs/cutover.md, NOTES.md
