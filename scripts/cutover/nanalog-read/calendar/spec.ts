// OTTO U47: 모모 apps/web/src/nanalog/lib/calendar/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 캘린더 시트의 모양 — 한 줄 = 나날로그 일정 하나. 구글 캘린더 일정은 시트에 담지 않는다(원본이 구글 캘린더).

import type { FileSpec, TabSpec } from '../store/schema.ts';

export const REPEATS = ['매주', '매달', '매년'];

export const EVENTS: TabSpec = {
  sheetId: 0,
  title: '일정',
  cols: [
    { key: 'title', header: '일정', kind: 'text', width: 220, required: true },
    { key: 'start', header: '시작일', kind: 'date', required: true },
    { key: 'startTime', header: '시작 시각', kind: 'time' },
    { key: 'end', header: '종료일', kind: 'date' },
    { key: 'endTime', header: '종료 시각', kind: 'time' },
    { key: 'place', header: '장소', kind: 'text' },
    { key: 'repeat', header: '반복', kind: 'select', options: REPEATS },
    { key: 'note', header: '메모', kind: 'longtext' },
  ],
};

export const CALENDAR: FileSpec = { prop: 'calendar', name: '나날로그 캘린더', app: 'nanalog 캘린더', version: 1, tabs: [EVENTS] };
