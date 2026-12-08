# CURRENT

## 요약
U05 Google 연결을 끝냈다: 모모 connectors/google 전부와 core 커넥터·연결 API·일정 고르기를 옮기고, 도구 34개를 비서 레지스트리에 등록하고, 승인된 쓰기 행동이 U03 승인 API 를 거쳐 실제 GoogleConnector 로 실행되게 이었다(core 시험 233개·connector 135개·typecheck 통과). OAuth 콜백은 otto-api(machine) 주소이므로 GCP 콘솔 리디렉션 URI 를 바꿔야 한다. 다음은 U06. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U05 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: U04 완료(비서 런타임·도구 레지스트리·기억·소식 줄·대화/기억/소식 API·OTTO 성격 지시)
- 다음: U05 Google 연결(도구를 레지스트리에 등록)
- 자세히: docs/open-items.md U04 칸, apps/core/src/modules/agent.ts, apps/core/src/agent/registry.ts
