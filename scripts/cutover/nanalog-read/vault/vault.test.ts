// OTTO U47b: 모모 apps/web/src/nanalog/lib/vault/vault.test.ts 에서 복사 — 바꾼 것은 상대 import 끝에 .ts 를 붙인 것뿐(node 가 바로 읽게).
// nanalog 447127a 에서 복사 — scripts/nanalog-sync.mjs. 손으로 고치지 말 것.
import { describe, expect, it } from 'vitest';
import type { Row } from '../store/schema.ts';
import { filterSecrets, tagsOf, toValues, validateSecret } from './vault.ts';

let n = 2;
const secret = (service: string, account = '', note = '', tags: string[] = [], value = 'pw-123'): Row => ({
  row: n++,
  id: `id-${service}-${account}`,
  values: { service, account, value, note, tags, date: null },
  problems: [],
});

const rows = [
  secret('토스', 'me@x.com', '', ['금융']),
  secret('Apple', 'icloud'),
  secret('집 와이파이', '', '공유기 뒷면', ['집']),
  secret('국민은행', '1234', '', ['금융'], 'secret-needle'),
  secret('Apple', 'apple-id'),
];

describe('찾기·정렬', () => {
  it('서비스 이름순(한글 먼저), 같으면 계정순', () => {
    expect(filterSecrets(rows, '', null).map((r) => `${r.values.service}/${r.values.account}`)).toEqual([
      '국민은행/1234',
      '집 와이파이/',
      '토스/me@x.com',
      'Apple/apple-id',
      'Apple/icloud',
    ]);
  });

  it('서비스·계정·메모·태그로 찾는다 — 값으로는 안 찾는다', () => {
    expect(filterSecrets(rows, 'apple', null)).toHaveLength(2);
    expect(filterSecrets(rows, 'me@', null).map((r) => r.values.service)).toEqual(['토스']);
    expect(filterSecrets(rows, '공유기', null).map((r) => r.values.service)).toEqual(['집 와이파이']);
    expect(filterSecrets(rows, '금융', null)).toHaveLength(2);
    expect(filterSecrets(rows, 'needle', null)).toHaveLength(0);
  });

  it('태그로 거른다', () => {
    expect(filterSecrets(rows, '', '금융').map((r) => r.values.service)).toEqual(['국민은행', '토스']);
    expect(tagsOf(rows)).toEqual(['금융', '집']);
  });
});

describe('폼', () => {
  it('서비스가 필요하다', () => {
    expect(validateSecret({ service: '  ', date: null })).toEqual(['서비스 이름을 적어 주세요']);
    expect(validateSecret({ service: '토스', date: '2025-01-01' })).toEqual([]);
  });

  it('값은 손대지 않고 나머지는 앞뒤 빈칸을 걷는다', () => {
    expect(toValues({ service: ' 토스 ', account: ' a ', value: ' p w ', note: '', tags: ['금융'], date: '' })).toEqual({
      service: '토스',
      account: 'a',
      value: ' p w ',
      note: '',
      tags: ['금융'],
      date: null,
    });
  });
});
