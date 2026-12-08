// OTTO U47: 모모 apps/web/src/nanalog/lib/custom/evolve.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
// 만든 앱 고치기 — 옛 정의서와 새 정의서를 맞대어 되는 변경인지 가린다(순수). CLAUDE.md §6-1: 쌓인 시트의 열 순서를 바꾸지 않는다.
// 칸은 위치로 읽고 ID 는 맨 오른쪽이라, 칸을 지우거나 옮기거나 종류를 바꾸면 사용자의 쌓인 줄이 어긋난다 — 그래서 막고,
// 지우고 싶으면 숨기게(hidden) 한다. 칸·탭 더하기와 이름 바꾸기는 된다(시트 맞추기는 custom/store.ts 의 syncSheet).

import type { AppSpec, CustomCol } from './spec.ts';

export interface Plan {
  errors: string[];
  /** 사람이 읽는 바뀐 것 목록(미리보기). 비면 바뀐 게 없다. */
  changes: string[];
}

const KIND: Record<string, string> = {
  date: '날짜', time: '시각', text: '글', longtext: '긴 글', number: '숫자', duration: '시간', select: '드롭다운', list: '목록', rating: '별점', check: '체크', url: '링크', files: '사진', doc: '본문',
};
const colName = (c: CustomCol) => `${c.header}${c.unit ? `(${c.unit})` : ''}`;
// 키 순서와 상관없이 맞댄다 — 검사기가 정리한 정의서와 사람이·모델이 쓴 정의서는 키 순서가 다르다.
const stable = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export function planChange(old: AppSpec, next: AppSpec): Plan {
  const errors: string[] = [];
  const changes: string[] = [];
  if (next.id !== old.id) errors.push('id 는 바꿀 수 없어요');
  if (next.name !== old.name) changes.push(`이름: ${old.name} → ${next.name}`);
  if (next.desc !== old.desc) changes.push('설명 바뀜');
  if (next.icon !== old.icon || next.hue !== old.hue) changes.push('아이콘·색 바뀜');

  if (next.tabs.length < old.tabs.length) errors.push(`탭은 지울 수 없어요 — 옛 탭 ${old.tabs.length}개를 그대로 두고 뒤에 더하세요`);
  old.tabs.forEach((ot, i) => {
    const nt = next.tabs[i];
    if (!nt) return;
    if (nt.title !== ot.title) changes.push(`탭 이름: ${ot.title} → ${nt.title}`);
    if (nt.cols.length < ot.cols.length) {
      const gone = ot.cols.filter((c) => !nt.cols.some((x) => x.key === c.key)).map((c) => c.header);
      errors.push(`${ot.title}: 칸은 지울 수 없어요(${gone.join(', ') || '개수가 줄었어요'}) — 지우는 대신 그 칸에 "hidden": true 를 넣어 숨기세요`);
      return;
    }
    ot.cols.forEach((oc, j) => {
      const nc = nt.cols[j];
      if (nc.key !== oc.key) {
        const moved = nt.cols.findIndex((x) => x.key === oc.key);
        errors.push(
          moved >= 0
            ? `${ot.title}: 칸 순서는 바꿀 수 없어요("${oc.header}" 는 ${j + 1}번째 그대로) — 새 칸은 맨 뒤에 더하세요`
            : `${ot.title}: ${j + 1}번째 칸 "${oc.header}"(${oc.key}) 가 없어졌어요 — 칸은 지우지 말고 "hidden": true 로 숨기세요`,
        );
        return;
      }
      if (nc.kind !== oc.kind) {
        errors.push(`${ot.title}: "${oc.header}" 칸의 종류(${KIND[oc.kind]} → ${KIND[nc.kind]})는 바꿀 수 없어요 — 새 칸을 더하고 옛 칸은 숨기세요`);
        return;
      }
      if (nc.header !== oc.header) changes.push(`${nt.title}: 칸 이름 ${oc.header} → ${nc.header}`);
      if (!!nc.hidden !== !!oc.hidden) changes.push(`${nt.title}: ${nc.header} 칸 ${nc.hidden ? '숨김' : '다시 보임'}`);
      if (!same(nc.options, oc.options)) changes.push(`${nt.title}: ${nc.header} 고를 값 바뀜`);
      if (nc.unit !== oc.unit || nc.max !== oc.max || !!nc.required !== !!oc.required) changes.push(`${nt.title}: ${nc.header} 칸 설정 바뀜`);
    });
    for (const nc of nt.cols.slice(ot.cols.length)) changes.push(`${nt.title}: 칸 더함 — ${colName(nc)}(${KIND[nc.kind]})`);
    if (!same(nt.record, ot.record)) changes.push(`${nt.title}: 기록 이름 모양 바뀜`);
    if (nt.date !== ot.date) changes.push(`${nt.title}: 날짜 칸 바뀜`);
  });
  for (const nt of next.tabs.slice(old.tabs.length)) changes.push(`탭 더함 — ${nt.title}(칸 ${nt.cols.length}개)`);
  if (!same(next.views, old.views)) changes.push('보기 바뀜');
  if (!same(next.ai, old.ai)) changes.push('AI 안내 바뀜');
  return { errors, changes };
}
