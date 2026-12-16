// 폰 화면 꺼짐 막기(0.3.0~) — 회의 때 폰을 옆에 켜 두고 자막·일정을 본다(research/2026-10-28-g2-앱-다시/계획.md).
// Screen Wake Lock API 가 되면 쓰고, 안 되면(Even 앱 WebView 가 안 줄 수 있다 — 확인 안 함) 조용히 넘어간다.
// 화면이 뒤로 가면 브라우저가 잠금을 풀므로 앞으로 나올 때 다시 건다.
import type { WakeState } from "./ui.ts";

type Sentinel = { released?: boolean; addEventListener?: (t: "release", f: () => void) => void };
type WakeNav = { wakeLock?: { request(type: "screen"): Promise<Sentinel> } };

export class KeepAwake {
  state: WakeState = "off";
  private lock: Sentinel | null = null;
  private busy = false;
  private readonly nav: WakeNav;
  private readonly changed: () => void;

  constructor(nav: WakeNav, changed: () => void = () => {}) {
    this.nav = nav;
    this.changed = changed;
  }

  /** 잠금 걸기(이미 걸려 있으면 그대로). 실패해도 던지지 않는다 */
  async request(): Promise<void> {
    if (!this.nav.wakeLock) {
      this.set("unsupported");
      return;
    }
    if (this.busy || (this.lock && !this.lock.released)) return;
    this.busy = true;
    try {
      const l = await this.nav.wakeLock.request("screen");
      this.lock = l;
      l.addEventListener?.("release", () => {
        if (this.lock === l) this.set("off");
      });
      this.set("on");
    } catch {
      this.set("error");
    } finally {
      this.busy = false;
    }
  }

  private set(s: WakeState) {
    if (this.state === s) return;
    this.state = s;
    this.changed();
  }
}
