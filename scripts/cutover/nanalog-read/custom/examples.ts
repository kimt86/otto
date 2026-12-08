// OTTO U47: 모모 apps/web/src/nanalog/lib/custom/examples.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 손으로 쓴 정의서 셋 — 실행기를 시험하고(custom.test.ts·가짜 구글 점검) 나날이에게 정의서 모양을 보여 줄 때 쓴다.

import type { AppSpec } from './spec.ts';

export const WATER: AppSpec = {
  format: 1,
  id: 'water0001',
  revision: 1,
  name: '물 마시기',
  desc: '하루에 마신 물',
  icon: 'GlassWater',
  hue: 'sky',
  tabs: [
    {
      title: '기록',
      cols: [
        { key: 'date', header: '날짜', kind: 'date', required: true },
        { key: 'time', header: '시각', kind: 'time' },
        { key: 'ml', header: '양', kind: 'number', unit: 'ml', required: true },
        { key: 'drink', header: '종류', kind: 'select', options: ['물', '차', '커피', '탄산수'] },
        { key: 'note', header: '메모', kind: 'text' },
      ],
      record: { title: '{drink} {ml}', sub: '{time} · {note}' },
      date: 'date',
    },
  ],
  views: [
    { type: 'list', tab: 0, group: 'day', total: { col: 'ml', op: 'sum' } },
    { type: 'chart', tab: 0, per: 'day', value: { col: 'ml', op: 'sum' }, chart: 'bar', goal: 2000 },
    { type: 'stats', tab: 0, per: 'week', items: [{ label: '마신 양', col: 'ml', op: 'sum' }, { label: '잔 수', op: 'count' }, { label: '커피', op: 'count', where: { col: 'drink', is: '커피' } }] },
  ],
  ai: { hint: '물·차·커피 같은 음료를 마셨다고 할 때(양을 말하지 않으면 한 잔 250ml)', defaults: { date: 'today', drink: '물' } },
};

export const MEDS: AppSpec = {
  format: 1,
  id: 'meds00001',
  revision: 1,
  name: '약 복용',
  desc: '먹은 약과 시각',
  icon: 'Pill',
  hue: 'pink',
  tabs: [
    {
      title: '복용',
      cols: [
        { key: 'date', header: '날짜', kind: 'date', required: true },
        { key: 'time', header: '시각', kind: 'time' },
        { key: 'drug', header: '약', kind: 'text', required: true },
        { key: 'dose', header: '용량', kind: 'text' },
        { key: 'taken', header: '먹음', kind: 'check' },
        { key: 'note', header: '메모', kind: 'longtext' },
      ],
      record: { title: '{drug} {dose}', sub: '{time} · {note}' },
      date: 'date',
    },
  ],
  views: [
    { type: 'list', tab: 0, group: 'day', total: { op: 'count', where: { col: 'taken', is: true } } },
    { type: 'stats', tab: 0, per: 'week', items: [{ label: '먹은 횟수', op: 'count', where: { col: 'taken', is: true } }, { label: '적은 횟수', op: 'count' }] },
  ],
  ai: { hint: '약·영양제를 먹었다고 할 때', defaults: { date: 'today', taken: true } },
};

export const STUDY: AppSpec = {
  format: 1,
  id: 'study0001',
  revision: 1,
  name: '공부 시간',
  desc: '과목별로 공부한 시간',
  icon: 'GraduationCap',
  hue: 'indigo',
  tabs: [
    {
      title: '공부',
      cols: [
        { key: 'date', header: '날짜', kind: 'date', required: true },
        { key: 'subject', header: '과목', kind: 'select', options: ['영어', '수학', '코딩', '독서'] },
        { key: 'time', header: '시간', kind: 'duration', required: true },
        { key: 'focus', header: '집중도', kind: 'rating', max: 5 },
        { key: 'tags', header: '태그', kind: 'list' },
        { key: 'note', header: '한 일', kind: 'longtext' },
      ],
      record: { title: '{subject} {time}', sub: '{note}' },
      date: 'date',
    },
  ],
  views: [
    { type: 'list', tab: 0, group: 'week', total: { col: 'time', op: 'sum' } },
    { type: 'chart', tab: 0, per: 'week', value: { col: 'time', op: 'sum' }, chart: 'line', title: '주마다 공부한 시간' },
    { type: 'stats', tab: 0, per: 'month', items: [{ label: '공부한 시간', col: 'time', op: 'sum' }, { label: '평균 집중도', col: 'focus', op: 'avg' }, { label: '코딩', col: 'time', op: 'sum', where: { col: 'subject', is: '코딩' } }] },
  ],
  ai: { hint: '공부·학습·강의 들은 시간을 말할 때', defaults: { date: 'today' } },
};

/** 4단계 — 사진·본문 칸, 카드 보기. */
export const CAMP: AppSpec = {
  format: 1,
  id: 'camp00001',
  revision: 1,
  name: '캠핑 기록',
  desc: '다녀온 캠핑장과 후기',
  icon: 'Leaf',
  hue: 'green',
  tabs: [
    {
      title: '캠핑',
      cols: [
        { key: 'date', header: '날짜', kind: 'date', required: true },
        { key: 'site', header: '캠핑장', kind: 'text', required: true },
        { key: 'rating', header: '별점', kind: 'rating', max: 5 },
        { key: 'photos', header: '사진', kind: 'files' },
        { key: 'body', header: '후기', kind: 'doc' },
      ],
      record: { title: '{site}', sub: '{rating}' },
      date: 'date',
    },
  ],
  views: [
    { type: 'cards', tab: 0, photo: 'photos' },
    { type: 'list', tab: 0, group: 'month' },
  ],
  ai: { hint: '캠핑을 다녀왔다고 할 때(캠핑장·별점, 이야기는 후기 본문에)', defaults: { date: 'today' } },
};

/** 4단계 — 체크리스트·칸반. */
export const CHORES: AppSpec = {
  format: 1,
  id: 'chores001',
  revision: 1,
  name: '집안일',
  desc: '할 집안일과 진행',
  icon: 'House',
  hue: 'orange',
  tabs: [
    {
      title: '집안일',
      cols: [
        { key: 'task', header: '일', kind: 'text', required: true },
        { key: 'state', header: '상태', kind: 'select', options: ['할 것', '하는 중', '끝'] },
        { key: 'done', header: '끝냄', kind: 'check' },
        { key: 'due', header: '언제까지', kind: 'date' },
      ],
      record: { title: '{task}', sub: '{state}' },
      date: 'due',
    },
  ],
  views: [
    { type: 'checklist', tab: 0, check: 'done' },
    { type: 'board', tab: 0, by: 'state' },
  ],
  ai: { hint: '해야 할 집안일을 말하거나 끝냈다고 할 때', defaults: { state: '할 것', done: false } },
};

export const EXAMPLES = [WATER, MEDS, STUDY, CAMP, CHORES];
