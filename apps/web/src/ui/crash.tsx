// 화면이 그리다 죽었을 때(2026-11-09 처음, 2026-12-09 「오늘호」 꼴 — docs/design.md §5.7): 워드마크 + 한 문장 + 행동 하나(gate.tsx).
// 빈 화면 대신 「다시 불러오기」(주 단추) · 「홈으로」(낱말)를 보인다. 자리마다 하나씩 감싼다(App.tsx).
// 가장 흔한 까닭은 새 배포: 오래 열어 둔 앱이 지워진 옛 화면 조각(lazy 로 받는 js)을 받으려다 실패한다 — 그때는 한 번 저절로 다시 불러온다(1분에 한 번).
// 모모에 보고(/api/client-errors)는 오류 종류·글만 — props·상태·주소의 기록 id 는 싣지 않고, 글 속 따옴표 안(값이 들 수 있는 자리)은 지운다.
import { Component, type ReactNode } from "react";
import { reportClientCrash } from "../api.ts";
import { Gate } from "./gate.tsx";

const KEY = "otto-chunk-reload";

/** 옛 화면 조각을 못 받은 오류인가(브라우저마다 글이 다르다 — 나날로그 Crash.tsx 와 같은 셈) */
export const isChunkError = (e: unknown) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically imported|Failed to fetch|preload/i.test(String((e as Error | undefined)?.message ?? e));

/** 새 배포 때문이면 한 번 다시 불러온다(1분에 한 번 — 되풀이하지 않게). 다시 불러왔으면 true */
export function reloadForNewVersion(): boolean {
  try {
    const last = Number(sessionStorage.getItem(KEY) ?? 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return false;
  }
  location.reload();
  return true;
}

/** 보고에 실을 오류 글: 종류: 글(따옴표 안은 …, 160자까지). JSON.parse 등은 받은 글 조각을 따옴표로 싣는다 */
export function crashText(e: unknown): string {
  const err = e instanceof Error ? e : new Error(String(e));
  const msg = err.message.replace(/"[^"]*"|'[^']*'|`[^`]*`|“[^”]*”|「[^」]*」/g, "…");
  return `${err.name}: ${msg}`.slice(0, 160);
}

interface Props {
  /** 어느 공간인지(보고에 실음 — 「nanalog/memo」 처럼 공간·앱 이름만) */
  where: string;
  /** 「홈으로」 주소(그 공간의 첫 화면) */
  home: string;
  /** 바뀌면(다른 화면으로 옮기면) 카드를 걷고 다시 그려 본다 */
  resetKey?: string;
  children: ReactNode;
}

export class Crash extends Component<Props, { error: Error | null; key: string | undefined }> {
  override state: { error: Error | null; key: string | undefined } = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(p: Props, s: { error: Error | null; key: string | undefined }) {
    return p.resetKey !== s.key ? { error: null, key: p.resetKey } : null;
  }

  override componentDidCatch(error: unknown) {
    if (isChunkError(error) && reloadForNewVersion()) return;
    reportClientCrash(this.props.where, crashText(error));
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunk = isChunkError(error);
    return (
      <Gate
        sentence={chunk ? "새 버전이 나왔어요." : "이 화면을 그리다 멈췄어요."}
        sub={chunk ? "열어 둔 앱이 옛 버전이라 이 화면을 못 불러왔어요. 다시 불러오면 새 버전으로 열려요." : "기록은 그대로 있어요. 다시 불러와도 계속되면 아래 글을 알려 주세요."}
        action="다시 불러오기"
        onAction={() => location.reload()}
        second={{
          label: "홈으로",
          onClick: () => {
            this.setState({ error: null });
            location.hash = this.props.home;
          },
        }}
        {...(chunk ? {} : { detail: crashText(error) })}
      />
    );
  }
}
