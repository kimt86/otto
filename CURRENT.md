# CURRENT

## 요약
병렬 묶음 W4(U19 설정·기억·사용량 화면 · U28 한 줄 → 기록 갈라 넣기 · U33 계획 인터뷰 core · U34 Aside 맡긴 일 · U40 작업실 잎·탭·아티팩트 core · U47b 나날로그 보관함·사진 가져오기)를 master 에 합쳤다(전체 시험 3,209개·typecheck 통과). 합치며 core.test 모듈 목록(record-lines·aside·drafts)을 하나로 모으고, tasks.css 직접 값 셋을 토큰으로 바꿨다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U19~U47b 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: W4 합침 완료(U19·U28·U33·U34·U40·U47b). 합친 기본값은 docs/open-items.md, 함정은 NOTES.md 로 옮김
- 다음: 다음 병렬 묶음(docs/migration.md §7 표 순서)
- 자세히: docs/open-items.md U19·U28·U33·U34·U40·U47b 칸, apps/core/src/modules/index.ts
