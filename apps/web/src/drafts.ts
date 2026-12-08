// 입력칸에 쓰다 만 글(2026-10-27 사용자 「다른 탭 갔다 오면 지워지니 불편」): 대화·세션마다 따로 두고, 탭을 옮기거나 새로 열어도 남게 한다.
// 이 브라우저 안에만 둔다(localStorage — 못 쓰면 메모리만). 7일 지난 글·30개 넘는 오래된 글은 버린다.
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const STORE_KEY = "otto.drafts.v1";
const KEEP_MS = 7 * 24 * 3600_000;
const MAX = 30;

type Entry = { t: string; at: number };
type Store = Pick<Storage, "getItem" | "setItem">;

const browserStore = (): Store | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

export class Drafts {
  private mem: Map<string, Entry> | null = null;
  private readonly store: () => Store | null;
  private readonly now: () => number;
  constructor(store: () => Store | null = browserStore, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }

  private load(): Map<string, Entry> {
    if (this.mem) return this.mem;
    const m = new Map<string, Entry>();
    try {
      const raw = JSON.parse(this.store()?.getItem(STORE_KEY) ?? "{}") as Record<string, unknown>;
      for (const [k, v] of Object.entries(raw ?? {})) {
        const e = v as Partial<Entry> | null;
        if (typeof e?.t === "string" && typeof e.at === "number" && this.now() - e.at < KEEP_MS) m.set(k, { t: e.t, at: e.at });
      }
    } catch {
      // 깨진 값·못 읽음 — 빈 채로
    }
    this.mem = m;
    return m;
  }

  get(key: string): string {
    return this.load().get(key)?.t ?? "";
  }

  set(key: string, text: string): void {
    const m = this.load();
    if (text.trim()) m.set(key, { t: text, at: this.now() });
    else if (m.has(key)) m.delete(key);
    else return;
    const keep = [...m].sort((a, b) => b[1].at - a[1].at).slice(0, MAX);
    if (keep.length < m.size) {
      m.clear();
      for (const [k, v] of keep) m.set(k, v);
    }
    try {
      this.store()?.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(m)));
    } catch {
      // 저장소가 막혀도 메모리엔 남는다(탭 옮기기는 됨)
    }
  }
}

export const drafts = new Drafts();

/** useState("") 대신: key 마다 쓰던 글을 꺼내 주고, 바뀔 때마다 남긴다. key 가 바뀌면 그 key 의 글로 */
export function useDraft(key: string): [string, Dispatch<SetStateAction<string>>] {
  const [st, setSt] = useState(() => ({ key, text: drafts.get(key) }));
  let cur = st;
  if (st.key !== key) {
    cur = { key, text: drafts.get(key) };
    setSt(cur);
  }
  useEffect(() => {
    drafts.set(st.key, st.text);
  }, [st]);
  const setText: Dispatch<SetStateAction<string>> = (v) => setSt((prev) => ({ key: prev.key, text: typeof v === "function" ? v(prev.text) : v }));
  return [cur.text, setText];
}
