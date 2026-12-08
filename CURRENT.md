# CURRENT

## 요약
U07 relay 전체(core 연결·버퍼·hook·herdr·설치·세션·명령·셸 등 모모 relay 26개 시험 파일)를 옮겼다(relay 시험 287개 통과 — 모모 265, 전체 typecheck 통과). 설치는 기본이 파일만이고 launchd 는 --load 를 줄 때만 부른다. 다음은 U09(옛 U08 은 U07 에 합쳐짐). 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U07 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: U07 완료(relay 전체, 설치는 파일만·--load 때만 launchd)
- 다음: U09 cc(docs/migration.md §7)
- 자세히: docs/open-items.md U07 칸, apps/relay/README.md, apps/relay/src/install.ts
