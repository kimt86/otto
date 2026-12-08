// OTTO U47: 모모 apps/web/src/nanalog/lib/travel/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 여행 시트의 모양 — 한 줄 = 여행 하나, 본문은 그 줄의 구글 문서(사진·동영상 링크·표).
// 칸은 옛 나날로그의 여행 그대로.

import type { DocHome } from '../doc/store.ts';
import type { FileSpec, TabSpec } from '../store/schema.ts';

export const TRIPS: TabSpec = {
  sheetId: 0,
  title: '여행',
  cols: [
    { key: 'title', header: '여행', kind: 'text', width: 220, required: true },
    { key: 'start', header: '시작일', kind: 'date', required: true },
    { key: 'end', header: '종료일', kind: 'date' },
    { key: 'tags', header: '태그', kind: 'list' },
    { key: 'note', header: '비고', kind: 'text' },
    { key: 'body', header: '본문', kind: 'doc', width: 120 },
  ],
};

export const TRAVEL: FileSpec = { prop: 'travel', name: '나날로그 여행', app: 'nanalog 여행', version: 1, tabs: [TRIPS] };

/** 본문 문서는 `나날로그/여행/<연도>`, 사진·첨부는 `나날로그/여행/사진`·`첨부`. */
export const TRAVEL_HOME: DocHome = { key: 'travel', path: [['여행', 'travel-folder']] };
