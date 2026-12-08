// 화면이 그리다 죽었을 때의 카드(2026-11-09, research/2026-11-09-나날로그-모모/지시-4-측정-고침.md 4번 — 나날로그 shell/Crash.tsx 자리).
// 빈 화면 대신 무엇이 일어났는지와 「다시 불러오기 · 홈으로」를 보인다. 공간(오늘·모모·코드·G2·설정·나날로그)마다 하나씩 감싼다(App.tsx·nanalog/space.tsx).
// 가장 흔한 까닭은 새 배포: 오래 열어 둔 앱이 지워진 옛 화면 조각(lazy 로 받는 js)을 받으려다 실패한다 — 그때는 한 번 저절로 다시 불러온다(1분에 한 번).
// 모모에 보고(/api/client-errors)는 오류 종류·글만 — props·상태·주소의 기록 id 는 싣지 않고, 글 속 따옴표 안(값이 들 수 있는 자리)은 지운다.
import { Component, type ReactNode } from "react";
import { reportClientCrash } from "../api.ts";
import { Button } from "./button.tsx";
import { Empty } from "./notice.tsx";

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
      <div className="crash" role="alert">
        <Empty
          icon={chunk ? "download" : "alert"}
          title={chunk ? "새 버전이 나왔어요" : "화면을 그리다 문제가 생겼어요"}
          actions={
            <>
              <Button variant="primary" icon="refresh" onClick={() => location.reload()}>
                다시 불러오기
              </Button>
              <Button
                onClick={() => {
                  this.setState({ error: null });
                  location.hash = this.props.home;
                }}
              >
                홈으로
              </Button>
            </>
          }
        >
          {chunk
            ? "열어 둔 앱이 옛 버전이라 이 화면을 불러오지 못했어요. 다시 불러오면 새 버전으로 열려요."
            : "다시 불러와도 계속되면 아래 글을 알려 주세요. 기록은 그대로 있어요."}
        </Empty>
        {!chunk && <code className="crash__msg">{crashText(error)}</code>}
      </div>
    );
  }
}
