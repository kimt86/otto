# CURRENT

## 요약
U06 shared cc·relay·g2 규약과 connector claude-code 를 옮겼다(shared 시험 149개·connector 71개 통과, 전체 typecheck 통과). relay 규약은 hello 모르는 칸을 버리고 caps 로 알린 것만 받으며, 권한 정책은 읽기·시험 명령만 자동 허용한다. 다음은 U07(relay). 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U06 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: U06 완료(shared cc·relay·g2 규약, connector claude-code)
- 다음: U07 relay
- 자세히: docs/open-items.md U04 칸, apps/core/src/modules/agent.ts, apps/core/src/agent/registry.ts
