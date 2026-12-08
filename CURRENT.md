# CURRENT

## 요약
U11 들은 것 core 1(소리·받아쓰기·번역·asr·로컬 받아쓰기 서버)을 옮기고 advisor 고칠 점 5개(apps/asr 포트 8808·.venv 무시·근거 문서·OTTO_G2_VAD·NOTES 줄)를 반영했다(core 전체 708개·typecheck 통과). whisper·qwen 은 8803(+1·+2·+5)에서 뒤 작업이 켜졌을 때만 띄우고, 소리 거르기 1.6배·500, 번역 기본 켬. 다음은 U12. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md U11 칸).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: U11 완료 + advisor 고침 반영(g2 소리·받아쓰기·번역·dictate·apps/asr — modules/asr.ts 가 whisper·qwen·소리 분류를 background 로만 띄움)
- 다음: U12 g2 대화 묶음·보관·실시간 메모(docs/migration.md §7)
- 자세히: docs/open-items.md U11 칸, apps/core/src/modules/asr.ts·asr.test.ts
