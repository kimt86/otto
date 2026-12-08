// OTTO U47: 모모 apps/web/src/nanalog/lib/workout/spec.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 운동 시트의 모양 — 탭 셋: 러닝(숫자 한 줄) · 체성분(숫자 한 줄) · 웨이트(한 줄 + 본문 구글 문서).
// 칸은 옛 나날로그의 러닝 일지·체성분·웨이트 트레이닝 데이터베이스 그대로(가져오기가 이 key 로 채운다).

import type { DocHome } from '../doc/store.ts';
import type { FileSpec, TabSpec } from '../store/schema.ts';

export const RUNS: TabSpec = {
  sheetId: 0,
  title: '러닝',
  cols: [
    { key: 'date', header: '날짜', kind: 'date', required: true },
    { key: 'distance', header: '거리', kind: 'number', unit: 'km' },
    { key: 'time', header: '시간', kind: 'duration' },
    { key: 'pace', header: '페이스', kind: 'text', width: 90 },
    { key: 'hr', header: '심박수', kind: 'number', unit: 'BPM' },
    { key: 'cadence', header: '케이던스', kind: 'number', unit: 'SPM' },
    { key: 'place', header: '장소', kind: 'select', options: ['실내', '실외'] },
    { key: 'stride', header: '평균 보폭', kind: 'number', unit: 'm' },
    { key: 'vratio', header: '수직 비율', kind: 'number', unit: '%' },
    { key: 'vosc', header: '수직 진폭', kind: 'number', unit: 'cm' },
    { key: 'gct', header: '지면 접촉', kind: 'number', unit: 'ms' },
    { key: 'memo', header: '메모', kind: 'longtext' },
  ],
};

export const BODY: TabSpec = {
  sheetId: 1,
  title: '체성분',
  cols: [
    { key: 'date', header: '날짜', kind: 'date', required: true },
    { key: 'weight', header: '체중', kind: 'number', unit: 'kg' },
    { key: 'muscle', header: '골격근량', kind: 'number', unit: 'kg' },
    { key: 'fatmass', header: '체지방량', kind: 'number', unit: 'kg' },
    { key: 'fatpct', header: '체지방률', kind: 'number', unit: '%' },
    { key: 'visceral', header: '내장지방 레벨', kind: 'number' },
    { key: 'device', header: '측정 기계', kind: 'select', options: ['인바디 270', '인바디 H30'] },
  ],
};

export const WEIGHTS: TabSpec = {
  sheetId: 2,
  title: '웨이트',
  cols: [
    { key: 'date', header: '날짜', kind: 'date', required: true },
    { key: 'title', header: '제목', kind: 'text', width: 200 },
    { key: 'tags', header: '태그', kind: 'list' },
    { key: 'note', header: '비고', kind: 'text' },
    { key: 'body', header: '본문', kind: 'doc', width: 120 },
  ],
};

export const WORKOUT: FileSpec = { prop: 'workout', name: '나날로그 운동', app: 'nanalog 운동', version: 1, tabs: [RUNS, BODY, WEIGHTS] };

/** 웨이트 본문 문서는 `나날로그/운동/<연도>`, 사진은 `나날로그/운동/사진`. */
export const WORKOUT_HOME: DocHome = { key: 'workout', path: [['운동', 'workout-folder']] };
