# CURRENT

## 요약
구현 계획을 advisor 검토대로 고쳤다: 의존이 끊기게 단위를 나누고 순서를 바꿔 55개(heavy 30·light 25)가 됐고, 뒤 작업 끔 스위치·launchctl 허용 한 곳·기록 공통 칸(source_line_id·ext_id)을 넣었다. 다음은 U01 모노레포 뼈대부터 차례로 구현한다. 묻지 않고 기본값으로 정한 것은 docs/open-items.md 에 있고, 사용자가 지금 답할 것은 0개다(최종 검토 때 본다).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: 계획 고침 끝(docs/migration.md §7 단위 표 55개)
- 다음: U01 모노레포 뼈대 + 시험·typecheck·check-secrets
- 자세히: docs/migration.md, docs/open-items.md
