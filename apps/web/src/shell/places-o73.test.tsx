// O-73: 자리 메뉴 시트·대화 시트 닫기 이벤트, 자리 줄 아이콘
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { closeChatSheet, onChatClose, onPlacesOpen, openPlaces } from "./line-events.ts";
import { PlaceRow, placeAlerts } from "./place-row.tsx";

describe("O-73 자리 메뉴", () => {
  it("메뉴 열기·대화 닫기 이벤트가 듣는 쪽에 닿고, 끄면 더 안 닿는다", () => {
    const target = new EventTarget();
    let opened = 0;
    let closed = 0;
    const offOpen = onPlacesOpen(() => opened++, target);
    const offClose = onChatClose(() => closed++, target);
    openPlaces(target);
    closeChatSheet(target);
    offOpen();
    offClose();
    openPlaces(target);
    closeChatSheet(target);
    expect([opened, closed]).toEqual([1, 1]);
  });
  it("자리 줄 여섯 칸 모두 아이콘(svg) + 낱말", () => {
    const none = { home: null, momo: null, ccWaiting: 0, ccError: false, nanalog: 0 } as never;
    const html = renderToStaticMarkup(<PlaceRow current="today" alerts={placeAlerts(none)} hashOf={(t) => `#/${t}`} />);
    expect(html.match(/<svg/g)).toHaveLength(6);
    expect(html.match(/shell-place__word/g)).toHaveLength(6);
  });
});
