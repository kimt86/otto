# CURRENT

## 요약
2026-12-11 매일 질문(O-29) 4차 — Fable 조건부 FAIL 항목(하루 한 기록, 억지 질문 빼기, 힘든 말·위기 오탐, 일기 문장, 알게 된 것, 답 고치기)을 고쳤다. 검토 기다림(운영 배포 전). 사용자가 볼 것: 위기 안내 문구 네 줄, 질문 시각이 07:30·21:30 으로 당겨진 것.
2026-12-10 00:21 모모 → OTTO 바꿔치기 끝 — OTTO 가 실제 데이터(모모 DB·나날로그 기록 12,615줄·사진 379장·보관함 14줄)로 운영 중이고, Fable advisor 가 4차 판정에서 완성으로 판정했다(막는 문제 0, master 3e79200).
모모 core·relay 는 멈췄고 되돌리기용 plist·data·DNS·백업(~/otto-cutover)은 한 주 둔다. Google 연결과 안경 앱(12-10 Even Hub app.akadia.otto 0.5.3 Beta, 번호 없이 바로 연결)은 끝났다. 사용자가 할 것 4개: 보관함 복구 문구, 웹 푸시 다시 구독, MCP 주소, 대화 한 번 보내 보기.

## 디자인 개편 · J5-2 합침
- 지금: 자리 바꿈 때 본문 단이 제 바탕을 칠해 네모 얼룩이 사라졌다. 저녁판↔종이처럼 판 색이 바뀌면 --m-turn(700ms) 제자리 교차 페이드
- 다음: 남은 J5 단위 합치기. turn 곡선 앞이 굼뜬지 보기, core 할 일 알림 글 꼴을 receiptText 가 읽게 하는 것
- 자세히: docs/open-items.md 「디자인 개편」 칸(J5-1~J5-5), 합침 커밋 e58cb13

## 진행 중
### 매일 질문 O-29 · 검토 대기
- 지금: Fable 4차 고침(하루 한 기록·주말 보기·E-41~43·힘든 말 부정·거리두기 7일·위기 되돌리기·119·일기 내용 문장·8주 쉼·넘김·답 고치기)까지 끝, master 7bbeabd. 운영 배포는 안 함
- 다음: Fable 재판정 · 사용자 검토 · 운영 배포
- 자세히: docs/decisions.md O-29, docs/open-items.md 「매일 질문 O-29」, NOTES.md 「2026-12-11 매일 질문 O-29」
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 안경 첫 연결은 번호 없이 됨(12-10 15:48, 기기 토큰 이어받음)
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
