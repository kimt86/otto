// OTTO U47: 모모 apps/web/src/nanalog/lib/meal/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 식사 시트의 모양 — 한 줄 = 한 끼. 사진은 드라이브 `나날로그/식사/사진` 에 올리고 칸엔 링크를 둔다.
// 칸은 옛 나날로그의 식사 일지 그대로(가져오기가 이 key 로 채운다).

import type { DocHome } from '../doc/store.ts';
import type { FileSpec, TabSpec } from '../store/schema.ts';

export const MEAL_TYPES = ['아침', '점심', '저녁', '간식'];

export const MEALS: TabSpec = {
  sheetId: 0,
  title: '식사',
  cols: [
    { key: 'date', header: '날짜', kind: 'date', required: true },
    { key: 'meal', header: '끼니', kind: 'select', options: MEAL_TYPES },
    { key: 'menu', header: '메뉴', kind: 'text', width: 260 },
    { key: 'photos', header: '사진', kind: 'files', width: 160 },
    { key: 'kcal', header: '칼로리', kind: 'number', unit: 'kcal' },
    { key: 'protein', header: '단백질', kind: 'number', unit: 'g' },
    { key: 'nutri', header: '영양 정보', kind: 'select', options: ['추정', '실측'] },
    { key: 'place', header: '장소', kind: 'text' },
    { key: 'rating', header: '만족도', kind: 'rating', max: 5 },
    { key: 'note', header: '메모', kind: 'longtext' },
  ],
};

export const MEAL: FileSpec = { prop: 'meal', name: '나날로그 식사', app: 'nanalog 식사', version: 1, tabs: [MEALS] };

/** 사진만 쓴다(본문 문서는 없다): `나날로그/식사/사진`. */
export const MEAL_HOME: DocHome = { key: 'meal', path: [['식사', 'meal-folder']] };
