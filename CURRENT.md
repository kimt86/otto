# CURRENT

## 요약
병렬 묶음 W7(U32 주 중반 점검·일정 전 준비·주/월 돌아보기 · U35a 오늘 탭 /api/today·오늘 화면 · U38 운동·식사·독서·여행·영상 글 화면 · U39 보관함·사진·직접 만드는 앱 화면)을 master 에 합쳤다(전체 시험 3,759개·typecheck 통과). 합치며 기록 공간 시험(영상 글·보관함 「준비 중」 기대)과 오늘 탭 시험의 목표 모양(U32 goals.source·fromId)을 맞췄다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U32~U39 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W7 합침 완료(U32·U35a·U38·U39). 마이그레이션은 U32 v37 하나라 줄 세움 없음. 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김(50줄 맞추려 U47 ext_id·Keychain 스크립트 줄을 빼고, U32·U38·U39 는 있던 줄에 합침)
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서)
- 자세히: docs/open-items.md U32·U35a·U38·U39 칸, apps/core/src/db/db.ts(v37), apps/web/src/records/space.tsx
