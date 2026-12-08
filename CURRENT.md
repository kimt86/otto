# CURRENT

## 요약
병렬 묶음 W3(U18 대화 시트·승인 카드·받아쓰기 · U26 계획 core · U27 후보함·들은 것 개편 core · U15 G2 플러그인 · U43 들은 것 탭 화면 · U47 나날로그 Google 기록 가져오기)를 master 에 합쳤다(전체 시험 2,826개·typecheck 통과). 겹친 마이그레이션은 v32 계획(goals 등), v33 후보함·회의(candidates·listen_meetings)로 줄 세웠다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U15·U18·U26·U27·U43·U47 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W3 합침 완료(U18·U26·U27·U15·U43·U47). 합친 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서)
- 자세히: docs/open-items.md U15~U47 칸, apps/core/src/db/db.ts(v32~v33), apps/core/src/modules/index.ts
