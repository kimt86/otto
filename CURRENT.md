# CURRENT

## 요약
병렬 묶음 W2(U14b 안경 서비스 · U17 5탭 앱 틀 · U21 할 일 core · U23 운동·직접 만드는 앱 · U24 보관함·사진 · U25 영상 글)를 master 에 합쳤다(전체 시험 2,284개·typecheck 통과). 겹친 마이그레이션은 v29 todos, v30 운동·직접 만드는 앱, v31 보관함·사진으로 줄 세웠다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U14b·U17·U21·U23·U24·U25 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W2 합침 완료(U14b·U17·U21·U23·U24·U25). 합친 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서)
- 자세히: docs/open-items.md U14b~U25 칸, apps/core/src/db/db.ts(v29~v31), apps/core/src/modules/index.ts
