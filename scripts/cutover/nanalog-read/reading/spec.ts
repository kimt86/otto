// OTTO U47: 모모 apps/web/src/nanalog/lib/reading/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 독서 시트의 모양 — 한 줄 = 책 한 권. 칸은 옛 나날로그의 독서 기록 그대로.

import type { FileSpec, TabSpec } from '../store/schema.ts';

export const STATUSES = ['읽는 중', '읽고 싶음', '완독', '보류', '방출'];

export const BOOKS: TabSpec = {
  sheetId: 0,
  title: '책',
  cols: [
    { key: 'title', header: '제목', kind: 'text', width: 240, required: true },
    { key: 'author', header: '저자', kind: 'text' },
    { key: 'status', header: '상태', kind: 'select', options: STATUSES },
    { key: 'rating', header: '별점', kind: 'rating', max: 5 },
    { key: 'started', header: '시작일', kind: 'date' },
    { key: 'finished', header: '완독일', kind: 'date' },
    { key: 'link', header: '링크', kind: 'url' },
    { key: 'note', header: '한줄평', kind: 'longtext' },
  ],
};

export const READING: FileSpec = { prop: 'reading', name: '나날로그 독서', app: 'nanalog 독서', version: 1, tabs: [BOOKS] };
