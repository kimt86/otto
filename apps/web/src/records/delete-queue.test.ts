// 지우기 대기열(delete-queue.ts) — 모모 nanalog/lib/ui/undoDelete.test.ts 를 옮겼다(셈·시험 그대로, import 경로만 바꿈. 「시트」는 가짜 저장소 이름).
// 지우기 대기열 — 가짜 시계와 가짜 시트(목록 하나) 위에서. 되돌리기 기간엔 시트를 건드리지 않고, 지운 뒤엔 목록 = 시트.
import { describe, expect, it } from 'vitest';
import { DeleteQueue, deletedText, josa, type Timer } from './delete-queue.ts';

type Rec = { id: string };

function setup(opts: { failCommit?: boolean } = {}) {
  let now = 0;
  const timers = new Map<number, { at: number; f: () => void }>();
  let seq = 0;
  const timer: Timer = {
    set: (f, ms) => (timers.set(++seq, { at: now + ms, f }), seq),
    clear: (h) => void timers.delete(h as number),
    now: () => now,
  };
  const tick = async (ms: number) => {
    now += ms;
    for (const [k, t] of [...timers]) if (t.at <= now) (timers.delete(k), t.f());
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  // 가짜 시트와 앱이 들고 있는 목록(다시 읽기 전까지 옛것)
  const sheet = ['a', 'b', 'c', 'd'];
  let cache = [...sheet];
  const commits: string[][] = [];
  const errors: unknown[] = [];
  const q = new DeleteQueue<Rec>({
    delayMs: 6000,
    keyOf: (r) => r.id,
    commit: async (rs) => {
      commits.push(rs.map((r) => r.id));
      if (opts.failCommit) throw new Error('offline');
      for (const r of rs) if (sheet.includes(r.id)) sheet.splice(sheet.indexOf(r.id), 1);
    },
    reload: async () => {
      cache = [...sheet];
    },
    onChange: () => {},
    onError: (e) => errors.push(e),
    timer,
  });
  const shown = () => cache.filter((k) => !q.isHidden(k));
  return { q, sheet, shown, commits, errors, tick, cacheOf: () => cache };
}

describe('지우기 · 되돌리기', () => {
  it('하나 지우고 되돌리기 — 시트는 한 번도 건드리지 않는다', async () => {
    const t = setup();
    t.q.remove([{ id: 'b' }]);
    expect(t.shown()).toEqual(['a', 'c', 'd']);
    expect(t.q.pending?.items).toEqual([{ id: 'b' }]);
    await t.tick(3000);
    expect(t.q.undo()).toBe(true);
    expect(t.shown()).toEqual(['a', 'b', 'c', 'd']);
    await t.tick(10_000);
    expect(t.commits).toEqual([]);
    expect(t.sheet).toEqual(['a', 'b', 'c', 'd']);
  });

  it('하나 지우고 기다리면 — 기간이 끝나야 지우고, 다시 읽은 목록이 시트와 같다', async () => {
    const t = setup();
    t.q.remove([{ id: 'c' }]);
    await t.tick(5999);
    expect(t.commits).toEqual([]);
    await t.tick(1);
    expect(t.commits).toEqual([['c']]);
    expect(t.sheet).toEqual(['a', 'b', 'd']);
    expect(t.shown()).toEqual(t.sheet);
    expect(t.q.undo()).toBe(false); // 기간이 지나면 되돌릴 게 없다
  });

  it('여러 개를 한 번에 지우고 되돌리기', async () => {
    const t = setup();
    t.q.remove([{ id: 'a' }, { id: 'c' }, { id: 'd' }]);
    expect(t.shown()).toEqual(['b']);
    t.q.undo();
    expect(t.shown()).toEqual(['a', 'b', 'c', 'd']);
    await t.tick(7000);
    expect(t.sheet).toEqual(['a', 'b', 'c', 'd']);
  });

  it('여러 개를 지우고 기다리면 한 번에 지운다', async () => {
    const t = setup();
    t.q.remove([{ id: 'a' }, { id: 'c' }]);
    await t.tick(6000);
    expect(t.commits).toEqual([['a', 'c']]);
    expect(t.shown()).toEqual(['b', 'd']);
    expect(t.shown()).toEqual(t.sheet);
  });

  it('같은 줄을 두 번 — 기다리는 중·지우는 중인 것은 다시 넣지 않는다', async () => {
    const t = setup();
    expect(t.q.remove([{ id: 'b' }, { id: 'b' }])).toBe(1);
    expect(t.q.remove([{ id: 'b' }])).toBe(0);
    await t.tick(6000);
    expect(t.commits).toEqual([['b']]);
  });

  it('또 지우면 앞의 것은 바로 지우고, 되돌리기는 새것만', async () => {
    const t = setup();
    t.q.remove([{ id: 'a' }]);
    await t.tick(1000);
    t.q.remove([{ id: 'b' }]);
    await t.tick(0);
    expect(t.commits).toEqual([['a']]);
    t.q.undo();
    await t.tick(10_000);
    expect(t.sheet).toEqual(['b', 'c', 'd']);
    expect(t.shown()).toEqual(t.sheet);
  });

  it('화면을 떠나면(flush) 기다리지 않고 지운다', async () => {
    const t = setup();
    t.q.remove([{ id: 'd' }]);
    await t.q.flush();
    expect(t.sheet).toEqual(['a', 'b', 'c']);
    expect(t.shown()).toEqual(t.sheet);
  });

  it('지우기가 실패하면 알리고, 다시 읽어 숨김을 푼다 — 목록은 시트 그대로', async () => {
    const t = setup({ failCommit: true });
    t.q.remove([{ id: 'a' }, { id: 'b' }]);
    await t.tick(6000);
    expect(t.errors).toHaveLength(1);
    expect(t.sheet).toEqual(['a', 'b', 'c', 'd']);
    expect(t.shown()).toEqual(['a', 'b', 'c', 'd']);
    expect(t.q.busy).toBe(false);
  });

  it('지우는 동안엔 숨긴 채로 둔다(다시 읽기 전 옛 목록에 잠깐 다시 보이지 않게)', async () => {
    const t = setup();
    let release!: () => void;
    const slow = new Promise<void>((r) => (release = r));
    const q = new DeleteQueue<Rec>({
      delayMs: 10,
      keyOf: (r) => r.id,
      commit: () => slow,
      reload: async () => {},
      onChange: () => {},
      onError: () => {},
    });
    q.remove([{ id: 'a' }]);
    const done = q.flush();
    expect(q.busy).toBe(true);
    expect(q.isHidden('a')).toBe(true);
    release();
    await done;
    expect(q.busy).toBe(false);
    expect(t).toBeTruthy();
  });
});

describe('알림 문구', () => {
  it('받침에 맞는 조사', () => {
    expect(deletedText('메모', 3)).toBe('메모 3개를 지웠어요');
    expect(deletedText('거래', 2, '건')).toBe('거래 2건을 지웠어요');
    expect(deletedText('일기', 1, '편')).toBe('일기 1편을 지웠어요');
    expect(deletedText('식사 기록', 2, '끼')).toBe('식사 기록 2끼를 지웠어요');
    expect(josa('권')).toBe('을');
  });
});
