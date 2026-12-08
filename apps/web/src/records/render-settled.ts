// 시험용(앱 코드는 부르지 않는다 — 모모 nanalog/render-settled.ts 그대로): 처음 열 때 받는 화면(React.lazy — space.tsx)까지 다 받은 뒤의 html. renderToStaticMarkup 은 받는 동안의 자리만 그린다.
import type { ReactElement } from "react";
import { prerender } from "react-dom/static";

export async function renderSettled(el: ReactElement): Promise<string> {
  const { prelude } = await prerender(el);
  return new Response(prelude).text();
}
