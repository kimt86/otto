// OTTO U48: 모모 apps/web/src/nanalog/lib/todo/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 할 일 시트의 모양 — 한 줄 = 할 일 하나. 마감일이 있으면 캘린더에도 보인다.

import type { FileSpec, TabSpec } from '../store/schema.ts';

/** 목록 — 드롭다운(시트에서 새 목록 이름을 적어도 받는다). */
export const LISTS = ['개인', '일', '집', '장보기'];

export const TASKS: TabSpec = {
  sheetId: 0,
  title: '할 일',
  cols: [
    { key: 'title', header: '할 일', kind: 'text', width: 260, required: true },
    { key: 'due', header: '마감일', kind: 'date' },
    { key: 'time', header: '시각', kind: 'time' },
    { key: 'done', header: '완료', kind: 'check' },
    { key: 'doneOn', header: '완료일', kind: 'date' },
    { key: 'list', header: '목록', kind: 'select', options: LISTS },
    { key: 'star', header: '중요', kind: 'check' },
    { key: 'note', header: '메모', kind: 'longtext' },
  ],
};

export const TODO: FileSpec = { prop: 'todo', name: '나날로그 할 일', app: 'nanalog 할 일', version: 1, tabs: [TASKS] };
