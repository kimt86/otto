// OTTO U47b: 모모 apps/web/src/nanalog/lib/vault/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 비밀 보관함 시트의 모양 — 한 줄 = 비밀값 하나. 값은 시트에 글자 그대로 있다(사용자 결정, 2026-10-18):
// 시트는 사용자 드라이브의 비공개 파일이고, 앱은 화면에서만 가린다(보기·복사).
// 칸은 옛 나날로그의 비밀 보관함 그대로.

import type { FileSpec, TabSpec } from '../store/schema.ts';

export const SECRETS: TabSpec = {
  sheetId: 0,
  title: '비밀',
  cols: [
    { key: 'service', header: '서비스', kind: 'text', width: 180, required: true },
    { key: 'account', header: '계정·이름', kind: 'text', width: 200 },
    { key: 'value', header: '값', kind: 'secret', width: 200 },
    { key: 'note', header: '메모', kind: 'text', width: 200 },
    { key: 'tags', header: '태그', kind: 'list' },
    { key: 'date', header: '적은 날', kind: 'date' },
  ],
};

export const VAULT: FileSpec = { prop: 'vault', name: '나날로그 비밀 보관함', app: 'nanalog 비밀 보관함', version: 1, tabs: [SECRETS], secret: true };
