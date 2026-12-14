// 안경 HUD 다음 일정 입구(H1-2): Google(못 읽거나 연결이 없으면 기록만) + 기록 캘린더 일정을 시작 순으로.
// 기록 일정의 반복·기간 펼침은 records/calendar-items.ts 한 곳(recordItemsIn)만 쓴다 — 여기서 규칙을 다시 쓰지 않는다.
import type { CalItem } from "../calendar-pick.ts";
import type { Services } from "../core.ts";
import { byStart, recordItemsIn, startMs } from "../records/calendar-items.ts";

/**
 * HudService events 입구. 서비스는 부를 때마다 찾는다(g2 모듈이 google·records 보다 먼저 등록돼 setup 에서 못 잡는다).
 * 읽을 곳이 하나도 없거나(Google·기록 캘린더 둘 다 없음), Google 이 실패했는데 기록 일정도 없으면 오류를 던진다
 * (HUD 가 「일정 못 받음」으로 두어 일정 확인 힌트가 「비어 있음」을 잘못 말하지 않게 — 전과 같다).
 */
export function hudEventsSource(services: Services): (timeMin: string, timeMax: string, max: number) => Promise<CalItem[]> {
  return async (timeMin, timeMax, max) => {
    const from = Date.parse(timeMin);
    const to = Date.parse(timeMax);
    const hasRecords = !!services.get("records") && !!services.get("records.registry")?.get("calendar");
    let records: CalItem[] = [];
    try {
      // 창 안에서 시작하는 번만(끝난 것 거르기는 pickNextEvent·eventLines)
      records = recordItemsIn(services, from, to).filter((it) => startMs(it) < to);
    } catch {
      records = [];
    }
    const g = services.get("google");
    let google: CalItem[] = [];
    let googleErr: unknown = null;
    if (g) {
      try {
        google = await g.events(timeMin, timeMax, max);
      } catch (e) {
        googleErr = e;
      }
    }
    if (googleErr && !records.length) throw googleErr;
    if (!g && !hasRecords) throw new Error("일정을 읽을 곳이 없음"); // i18n-ignore — 서버 기록
    // 여러 날 시각 일정은 (id, 시작)으로 한 번만
    const seen = new Set<string>();
    const merged = byStart<CalItem>([...google, ...records]).filter((it) => {
      if (!it.id) return true;
      const k = `${it.id}|${it.start?.dateTime ?? it.start?.date ?? ""}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return merged.slice(0, max);
  };
}
