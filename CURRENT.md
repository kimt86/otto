# CURRENT

## 요약
병렬 묶음 W6(U31 아침 브리핑·저녁 정리 · U29 「오토야」 명령 바로 실행·되돌리기 · U37b 기록 앱 화면 · U42b 작업실 프로젝트 화면·시키기 · U46 모모 이어받기 스크립트)을 master 에 합쳤다(전체 시험 3,632개·typecheck 통과). 합치며 v35 를 같이 쓴 마이그레이션을 줄 세웠다(v35 briefings, v36 command_runs). 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U31~U46 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W6 합침 완료(U31·U29·U37b·U42b·U46). runtime SendOptions 는 push(U31)·wake(U29) 둘 다 살림. 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김(50줄 맞추려 U28·U34·U40·U45·U07·U15 줄을 빼고, U46·U37b 는 있던 줄에 합침)
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서)
- 자세히: docs/open-items.md U31·U29·U37b·U42b·U46 칸, apps/core/src/db/db.ts(v35·v36), apps/core/src/agent/runtime.ts
