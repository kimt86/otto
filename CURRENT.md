# CURRENT

## 요약
병렬 묶음 F1-1(F1-1~F1-6: 계획 탭 고치기·다가오는 해 목표, 세는 법 규칙, 비서 계획·후보함·기록 도구, 하루 대화 화면 정리, 카드 명령 결과 되비치기·「오토야 취소」 30분, 알림 주소 OTTO 꼴)을 master 에 합쳤다(충돌 없음, 전체 시험·typecheck 통과). 실제 바꿔치기는 여전히 사용자가 docs/cutover.md 대로 실행한다. 사용자가 지금 답할 것은 0개다(기본값은 docs/open-items.md F1-1~F1-6 칸, advisor 검토 대상).

## 진행 중
### OTTO 구현 · 단위별 빌드
- 지금: F1-1 묶음 합침 완료. open-items 에 F1-1~F1-6 칸을 옮기고 닫힌 앞 줄(U43·U44 대화 목록·할 일로 올리기, 알림 주소 줄)에 「닫음」 표시, NOTES.md 는 50줄 그대로(새 줄은 관련 줄에 합침). modules/index.ts talks 주석을 F1-4 열림대로 고침
- 다음: 사용자 바꿔치기 실행(docs/cutover.md). 열린 줄: F1-4 의 App.tsx talk.card_updated 이벤트·google connector press 걷기·카드 css 걷기, 안경 첫 연결 4자리 번호 확인, apps/g2 의 모모 이름(VITE_MOMO_G2_URL) 정리
- 자세히: docs/open-items.md F1-1~F1-6 칸, NOTES.md, docs/cutover.md
