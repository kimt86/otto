# CURRENT

## 요약
병렬 묶음 W5(U30 알림 정책·스케줄러 · U37a 기록 탭 1 · U41 작업실 세션 화면 조립 · U42a 프로젝트에 시키기 core · U45 MCP 서버 · U48 할 일 가져오기)를 master 에 합쳤다(전체 시험 3,542개·typecheck 통과). 합치며 모듈 등록(rhythm → dispatch → mcp)과 폰 목록 시트(작업실 옆 목록 + 기록 앱 목록)를 두 쪽 다 살렸다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U30~U48 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W5 합침 완료(U30·U37a·U41·U42a·U45·U48). 합친 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김(50줄 맞추려 U13·U19·U21·U26·U27·U33 줄과 이름 줄을 빼고 가져오기 줄 셋을 하나로)
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서)
- 자세히: docs/open-items.md U30·U37a·U41·U42a·U45·U48 칸, apps/core/src/modules/index.ts, apps/web/src/App.tsx
