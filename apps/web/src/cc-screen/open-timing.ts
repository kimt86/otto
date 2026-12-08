// 세션 열기 시간 재기(임시 측정, 2026-11-16 「웹은 금방 보이는데 맥 Dock 앱은 세션을 처음 열 때 10초쯤」).
// 서버는 2초를 넘긴 transcript 요청이 없었다(core 「느린 요청」 로그) — 그래서 브라우저 안 어느 단계에서 늦는지 잰다:
// 요청 대기(stall) · 서버 첫 응답(ttfb) · 받기 · JSON 읽기 · 화면 그리기. 결과는 기존 /api/client-errors 길로 core 로그에 한 줄
// (path 「timing:session-open」 — core 를 다시 켜지 않으려고 같은 길을 빌린다). 원인을 찾으면 이 파일과 부르는 곳을 지운다.

/** 브라우저 종류 — Safari(WebKit)인가 Chrome 계열인가, 앱(standalone)으로 열었나 */
export function browserTag(ua: string, standalone: boolean): string {
  const engine = /Edg\//.test(ua) ? "edge" : /Chrome\/|Chromium\//.test(ua) ? "chrome" : /Safari\//.test(ua) ? "safari" : "other";
  return standalone ? `${engine}-app` : engine;
}

export interface OpenTiming {
  /** browserTag */
  tag: string;
  /** 요청을 시작한 때·응답 JSON 을 다 읽은 때·화면을 그린 뒤(performance.now) */
  asked: number;
  got: number;
  painted: number;
  items: number;
  /** 앱을 연 뒤 지난 분(오래 켜 둔 Dock 앱만 느렸다 — 11-16 다시 켜니 0.5초) */
  upMin: number;
  /** 화면 요소 수 */
  dom: number;
  /** 요청~그림 사이 메인 스레드가 가장 오래 막힌 시간(50ms 간격 타이머가 늦은 만큼, ms) */
  lag: number;
  /** transcript 요청의 자원 기록(못 찾으면 null — 기록 칸이 찼거나 브라우저가 안 줌) */
  res: Pick<
    PerformanceResourceTiming,
    "startTime" | "requestStart" | "responseStart" | "responseEnd" | "connectStart" | "connectEnd" | "nextHopProtocol" | "transferSize" | "decodedBodySize"
  > | null;
}

const ms = (n: number) => String(Math.round(n));

/** core 로그 한 줄(200자 안): 모든 시간은 요청 시작(asked)부터 ms */
export function timingLine(t: OpenTiming): string {
  const parts = [t.tag, `all=${ms(t.painted - t.asked)}`, `json=${ms(t.got - t.asked)}`, `paint=${ms(t.painted - t.got)}`, `n=${t.items}`, `up=${t.upMin}`, `dom=${t.dom}`, `lag=${ms(t.lag)}`];
  const r = t.res;
  if (r) {
    const at = (x: number) => (x > 0 ? ms(x - t.asked) : "-");
    parts.push(
      `start=${at(r.startTime)}`,
      `stall=${r.requestStart > 0 ? ms(r.requestStart - r.startTime) : "-"}`,
      `conn=${r.connectEnd > r.connectStart ? ms(r.connectEnd - r.connectStart) : 0}`,
      `ttfb=${at(r.responseStart)}`,
      `end=${at(r.responseEnd)}`,
      `kb=${Math.round(r.transferSize / 1024)}/${Math.round(r.decodedBodySize / 1024)}`,
      `p=${r.nextHopProtocol || "-"}`,
    );
  } else parts.push("res=-");
  return parts.join(" ").slice(0, 200);
}

/** 이 주소로 간 요청의 마지막 자원 기록 */
export function resourceFor(path: string): PerformanceResourceTiming | null {
  try {
    const list = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    for (let i = list.length - 1; i >= 0; i--) if (list[i]!.name.includes(path)) return list[i]!;
  } catch {
    // 자원 기록을 못 쓰는 브라우저
  }
  return null;
}

/** 요청 전에: 자원 기록 칸(기본 250개)이 3초마다 읽기로 차 있으면 새 기록이 안 남는다 — 비운다 */
export function clearResources(): void {
  try {
    performance.clearResourceTimings();
  } catch {
    // 없어도 된다
  }
}

/** 메인 스레드 막힘 재기: 50ms 마다 깨어 늦은 만큼 중 가장 큰 값. stop() 이 그 값을 돌려준다 */
export function lagMeter(step = 50): { stop: () => number } {
  let max = 0;
  let last = performance.now();
  const t = setInterval(() => {
    const now = performance.now();
    max = Math.max(max, now - last - step);
    last = now;
  }, step);
  return {
    stop: () => {
      clearInterval(t);
      return Math.max(max, performance.now() - last - step);
    },
  };
}

export function domCount(): number {
  try {
    return document.getElementsByTagName("*").length;
  } catch {
    return -1;
  }
}

export function currentTag(): string {
  let standalone = false;
  try {
    standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    // matchMedia 없음
  }
  return browserTag(navigator.userAgent, standalone);
}

export function reportTiming(t: OpenTiming): void {
  const items = [{ at: new Date().toISOString(), path: "timing:session-open", status: 0, retried: 0, recovered: false, message: timingLine(t) }];
  void fetch("/api/client-errors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }), keepalive: true }).catch(() => {});
}
