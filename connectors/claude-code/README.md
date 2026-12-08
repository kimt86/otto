# connectors/claude-code

core 쪽 Claude Code 판단 로직(순수 함수). 결정 근거는 docs/DECISIONS.md D-07, D-08, D-13.

- `permission-policy.ts`: 권한 요청 판단(자동 허용 / 사람에게). 정책 파일은 `config/cc-policy.yaml`.
- `session-state.ts`: herdr 상태와 hooks 이벤트를 합쳐 세션 상태를 계산.

relay(각 호스트의 데몬)는 `apps/relay`, 둘 사이 프로토콜은 `packages/shared/src/relay.ts`.
