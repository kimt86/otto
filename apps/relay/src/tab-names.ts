// herdr 탭 이름을 세션 이름에 맞춘다(2026-11-18 사용자 「herdr 탭 이름도 같이 변경해줘」).
// 세션 이름은 대화 기록의 custom-title(/rename — 앱에서 바꾼 것·터미널에서 바꾼 것·새 세션 이름 모두)이고, relay 가 그것을 읽을 때마다 여기로 온다.
//   - 탭에 pane 이 하나일 때만 바꾼다(여럿이면 어느 세션 이름을 붙일지 알 수 없다).
//   - 같은 탭에 같은 이름을 이미 맞췄으면 herdr 에 다시 묻지 않는다. 그래서 그 뒤 herdr 에서 손으로 바꾼 탭 이름은
//     세션 이름이 다시 바뀌거나 relay 가 다시 뜰 때까지 그대로다.
//   - 실패는 기억하지 않는다(다음 소식 때 다시 해 본다).
export interface TabIo {
  tabInfo(tabId: string): Promise<{ label: string; paneCount: number }>;
  renameTab(tabId: string, label: string): Promise<void>;
}

/** 탭 이름으로 쓸 글: 한 줄, 앞뒤 공백 없이, 60자까지 */
export function tabLabel(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 60);
}

export class TabNames {
  private readonly io: TabIo;
  private readonly log: (m: string) => void;
  /** 탭마다 마지막으로 맞춘(또는 건너뛴) 이름 */
  private readonly done = new Map<string, string>();
  private readonly busy = new Set<string>();

  constructor(io: TabIo, log: (m: string) => void = () => {}) {
    this.io = io;
    this.log = log;
  }

  /** 바꿨으면 true */
  async sync(tabId: string | null | undefined, name: string | null | undefined): Promise<boolean> {
    const label = tabLabel(name ?? "");
    if (!tabId || !label || this.done.get(tabId) === label || this.busy.has(tabId)) return false;
    this.busy.add(tabId);
    try {
      const info = await this.io.tabInfo(tabId);
      if (info.paneCount !== 1 || info.label === label) {
        this.done.set(tabId, label);
        return false;
      }
      await this.io.renameTab(tabId, label);
      this.done.set(tabId, label);
      this.log(`탭 이름 ${tabId}: ${info.label || "(없음)"} → ${label}`);
      return true;
    } catch (e) {
      this.log(`탭 이름 바꾸기 실패 ${tabId}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    } finally {
      this.busy.delete(tabId);
    }
  }
}
