# CURRENT

## 요약
U03 core 서버 틀을 끝냈다: 세 리스너(127.0.0.1)·Access·정책·승인·푸시·SSE·공개 페이지를 옮기고, main 을 모듈 등록 목록과 안전 스위치(OTTO_BACKGROUND=off·OTTO_SECRETS=memory·Access 끔은 시험 모드만)로 짰다(core 시험 105개·typecheck 통과). 다음은 U04(에이전트·대화·기억). 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: U03 완료(core 서버 틀·모듈 등록·안전 스위치·launchd 템플릿 파일)
- 다음: U04 에이전트·대화·기억
- 자세히: docs/migration.md, docs/open-items.md U03 칸, apps/core/src/core.ts
