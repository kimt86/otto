# CURRENT

## 요약
디자인 개편 진행 중 — 사용자가 「모모와 거의 같다」고 해서 화면을 docs/design.md 「오늘호」 언어로 처음부터 다시 짜고 있다. D1-F1·D1-F2·D2-8·D2-1·D2-4·D2-6·D2-3·D2-7·D2-2 에 이어 D2-5(기록 렌즈 B — 글·읽은 것·사진·다닌 곳·영상 글·보관함·내가 만든 렌즈, 일기·메모 전체 화면 지면)를 master 에 합치고 미리 보기(otto.akadia.app, 가짜 데이터)에 배포한다.
다음은 남은 D2 단위(D2-9)를 합쳐 바로 배포한다. 사용자가 지금 답할 것은 0개.

### 디자인 개편 · D2-5 합침
- 지금: 렌즈 B 일곱 개를 D2-3 기록장에 꽂음 — 글 렌즈 일기·메모 지면, 읽은 것 쪽수 띠, 사진 날마다 묶음, 다닌 곳, 영상 글, 잠긴 보관함, 「+」로 내가 만든 렌즈 만들기. 임시 기록장(interim-book)은 지움
- 다음: 나머지 D2 화면 단위(D2-9) 합침·배포
- 자세히: docs/design.md §5.3, docs/open-items.md 「디자인 개편」 칸(D2-5 포함), 커밋 5c6eeac

## 진행 중
### OTTO 구현 · 검토 대기
- 지금: 구현 끝, advisor 완성 판정 true. 미리 보기(otto.akadia.app, 빈 DB, 뒤 작업 끔)로 사용자 검토 중
- 다음: 사용자 바꿔치기 실행(docs/cutover.md — .env 에 OTTO_OWNER_NAME·OTTO_OWNER_PROFILE 먼저). 열린 줄: 안경 첫 연결 4자리 번호 확인
- 자세히: docs/report.md, docs/open-items.md(H4-1~H4-4 칸), docs/cutover.md, NOTES.md
