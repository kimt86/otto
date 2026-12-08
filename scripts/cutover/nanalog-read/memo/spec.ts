// OTTO U47: 모모 apps/web/src/nanalog/lib/memo/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 메모 시트의 모양 — 한 줄 = 메모 하나, 내용은 그 줄의 구글 문서. 구글 Keep 결: 색·고정·라벨.
// 칸은 옛 나날로그의 메모 그대로(색 옵션의 순서도).

import type { DocHome } from '../doc/store.ts';
import type { FileSpec, TabSpec } from '../store/schema.ts';

export const COLORS = ['기본', '노랑', '초록', '파랑', '보라', '빨강', '회색'];
/** 색 이름 → design/tokens.css 의 --memo-<영문>(기본은 표면색). */
export const COLOR_VAR: Record<string, string> = {
  노랑: 'var(--memo-yellow)',
  초록: 'var(--memo-green)',
  파랑: 'var(--memo-blue)',
  보라: 'var(--memo-purple)',
  빨강: 'var(--memo-red)',
  회색: 'var(--memo-gray)',
};

export const MEMOS: TabSpec = {
  sheetId: 0,
  title: '메모',
  cols: [
    { key: 'title', header: '제목', kind: 'text', width: 220 },
    { key: 'labels', header: '라벨', kind: 'list' },
    { key: 'color', header: '색', kind: 'select', options: COLORS },
    { key: 'pinned', header: '고정', kind: 'check' },
    { key: 'date', header: '날짜', kind: 'date' },
    { key: 'body', header: '내용', kind: 'doc', width: 120 },
  ],
};

export const MEMO: FileSpec = { prop: 'memo', name: '나날로그 메모', app: 'nanalog 메모', version: 1, tabs: [MEMOS] };

/** 내용 문서는 `나날로그/메모/<연도>`. */
export const MEMO_HOME: DocHome = { key: 'memo', path: [['메모', 'memo-folder']] };
