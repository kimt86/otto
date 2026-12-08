// 글라스 화면 호출 줄: 글(textContainerUpgrade)은 글끼리, 그림(updateImageRawData)은 그림끼리 한 번에 하나씩 보낸다(앞 호출이 끝난 뒤 다음).
// 글끼리 겹쳐 보내면 연결이 깨진다는 보고가 있고 SDK 는 줄 세우지 않는다(NOTES 함정, HANDOFF 작업 #38). 그림도 문서대로 차례로.
// 글과 그림은 0.1.25 처럼 서로 겹쳐도 된다 — 그림 한 장이 블루투스로 0.5~2초라 자막이 그림 뒤에 서 있으면 그만큼 늦는다
// (측정 HM: 한 줄로 세웠더니 말하는 중 자막이 그림 두 장 시간까지 늦음 → 기준 H3 바꿈·H9, 지시문 H2).
// 화면 만들기·다시 짜기(page)는 떠 있는 글·그림이 끝난 뒤 혼자 보내고, 그동안 글·그림은 둘 다 기다린다.
// 기다리는 다시 짜기가 있으면 새 글·그림은 그 뒤에 선다(다시 짜기가 끝없이 밀리지 않게).
// 줄에는 호출 자체만 넣는다(그림 그리기·PNG 만들기는 밖에서 미리).
export type GlassKind = "text" | "image" | "page";

export class GlassQueue {
  private readonly busy: Record<GlassKind, boolean> = { text: false, image: false, page: false };
  private readonly waiting: Record<GlassKind, (() => void)[]> = { text: [], image: [], page: [] };

  /** 보내는 중이거나 기다리는 호출이 없나 */
  get idle(): boolean {
    return (["text", "image", "page"] as const).every((k) => !this.busy[k] && !this.waiting[k].length);
  }

  run<T>(kind: GlassKind, call: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting[kind].push(() => {
        this.busy[kind] = true;
        let p: Promise<T>;
        try {
          p = call();
        } catch (e) {
          p = Promise.reject(e);
        }
        p.then(resolve, reject).finally(() => {
          this.busy[kind] = false;
          this.pump();
        });
      });
      this.pump();
    });
  }

  /** 지금 보낼 수 있는 것을 보낸다 */
  private pump(): void {
    if (this.busy.page) return;
    if (this.waiting.page.length) {
      // 다시 짜기는 떠 있는 글·그림이 모두 끝난 뒤
      if (!this.busy.text && !this.busy.image) this.waiting.page.shift()!();
      return;
    }
    for (const k of ["text", "image"] as const) if (!this.busy[k] && this.waiting[k].length) this.waiting[k].shift()!();
  }
}
