# CURRENT

## 요약
2026-12-11 아래 자리 여섯째 「심부름」(O-31)을 만들어 master 에 올렸다(배포는 안 함). Aside 에게 「무엇을 시킬까요?」로 시키고, 확인 필요 → 하는 중 → 끝남으로 보며, 확인 필요·끝남은 푸시로 돌아온다. 사용자가 볼 것 1개: 미리 보기 스크린숏을 보고 운영에 올릴지.
2026-12-11 04:43 매일 질문(O-29)을 운영에 올렸다(0c57f19, migration v38 적용, 백업 ~/otto-cutover/otto-before-v38-20261211-0439.db). Fable 재판정 PASS. 사용자가 볼 것: 위기 안내 문구 네 줄, 질문 시각이 07:30·21:30 으로 당겨진 것.
2026-12-10 00:21 모모 → OTTO 바꿔치기 끝 — OTTO 가 실제 데이터(모모 DB·나날로그 기록 12,615줄·사진 379장·보관함 14줄)로 운영 중이고, Fable advisor 가 4차 판정에서 완성으로 판정했다(막는 문제 0, master 3e79200).
모모 core·relay 는 멈췄고 되돌리기용 plist·data·DNS·백업(~/otto-cutover)은 한 주 둔다. Google 연결과 안경 앱(12-10 Even Hub app.akadia.otto 0.5.3 Beta, 번호 없이 바로 연결)은 끝났다. 사용자가 할 것 4개: 보관함 복구 문구, 웹 푸시 다시 구독, MCP 주소, 대화 한 번 보내 보기.

## 디자인 개편 · J5-2 합침
- 지금: 자리 바꿈 때 본문 단이 제 바탕을 칠해 네모 얼룩이 사라졌다. 저녁판↔종이처럼 판 색이 바뀌면 --m-turn(700ms) 제자리 교차 페이드
- 다음: 남은 J5 단위 합치기. turn 곡선 앞이 굼뜬지 보기, core 할 일 알림 글 꼴을 receiptText 가 읽게 하는 것
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1~J5-5), 합침 커밋 e58cb13

## 진행 중
### 심부름 O-31 · 커밋됨, 배포 전
- 지금: 시험·typecheck 통과, master 에 올림. 운영 배포는 사용자 확인 뒤
- 다음: 운영 배포(웹 빌드 + core 재시작), 실제 Aside 로 물음·결제 물음 한 번씩 확인
- 자세히: docs/decisions.md O-31, docs/design.md §5.8, docs/open-items.md 「심부름 O-31」, NOTES.md 「2026-12-11 심부름 O-31」
### 매일 질문 O-29 · 운영 배포됨
- 지금: 운영 배포(2026-12-11 04:43, 0c57f19). 첫 실제 질문은 오늘 07:30 브리핑 푸시
- 다음: 실제 한 주 지켜보기 · 위기 안내 문구 사용자 확인 · 남은 것(M-4·E-30 같은 결 묶음)
- 자세히: docs/decisions.md O-29, docs/open-items.md 「매일 질문 O-29」, NOTES.md 「2026-12-11 매일 질문 O-29」
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 안경 첫 연결은 번호 없이 됨(12-10 15:48, 기기 토큰 이어받음)
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
