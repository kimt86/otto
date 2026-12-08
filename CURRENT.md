# CURRENT

## 요약
병렬 묶음 W9(U44 들은 것 탭 첫 화면·명령 결과 되돌리기·회의록 권함·후보함·푸시 단추 · U36b 계획 탭 돌아보기 화면)를 master 에 합쳤다(충돌 없음, 전체 시험·typecheck 통과). 합치며 core 시험이 실제 ~/video-blog 를 읽어 reviews.test 가 깨지던 것을 시험 준비 파일로 가둬 고쳤다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U44·U36b 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W9 합침 완료(U44·U36b, 웹 중심 — 마이그레이션 없음, core 는 command.run 자료에 threadId·createdAt 만 더함). 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김(50줄 맞추려 U36b 는 U31/U32 줄, workshop.test 함정은 U41 줄에 합침)
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서). U44 열림 줄(iOS 알림 단추 실기기 확인·대화 상세 「할 일로 올리기」 지우기)
- 자세히: docs/open-items.md U44·U36b 칸, apps/web/src/heard/heard-home.tsx, apps/web/src/plan/review-view.tsx, apps/core/src/test-setup.ts
