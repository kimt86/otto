// 기록 첫 화면 맨 위 한 줄 입력(U37a — U28 갈라 넣기의 화면, docs/migration.md §3.6·O-15).
// 「점심 김치찌개 12,000원」을 보내면 POST /api/records/line → 넣은 곳 알림(「가계부·식사에 넣었어요」 + 만든 기록 줄) + 「되돌리기」(POST /api/records/line/:id/undo).
// 못 알아들으면(422) 줄은 failed 로 남고 「어디에 넣을지 못 알아들었어요」 — 글은 입력칸에 그대로 둔다(고쳐 다시 보내게).
// 상태는 LineStore(화면 밖 — 시험이 단추 일을 바로 부른다: apps/web 시험에는 DOM 이 없다, NOTES 함정).
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { AuthError } from "../api.ts";
import { tabPathHash } from "../nav.ts";
import { Button } from "../ui/button.tsx";
import { errText } from "./kit.tsx";
import { recordsApi, type MadeRecord } from "./records-api.ts";

export type LineState =
  | { phase: "idle" }
  | { phase: "sending"; text: string }
  | { phase: "done"; text: string; lineId: number; made: MadeRecord[]; headline: string; notice: string; undoing: boolean }
  | { phase: "unparsed"; text: string; notice: string }
  | { phase: "undone"; notice: string }
  | { phase: "error"; text: string; error: string };

/** 만든 기록의 앱 이름들 → 「가계부·식사에 넣었어요」(같은 앱은 한 번) */
export function headlineOf(made: MadeRecord[], labelOf: (app: string) => string | undefined = () => undefined): string {
  const names: string[] = [];
  for (const m of made) {
    const name = labelOf(m.app) ?? m.text.split("(")[0]!.trim() ?? m.app;
    if (name && !names.includes(name)) names.push(name);
  }
  return names.length ? `${names.join("·")}에 넣었어요` : "넣었어요";
}

type Api = Pick<typeof recordsApi, "sendLine" | "undoLine">;

export class LineStore {
  private state: LineState = { phase: "idle" };
  private readonly subs = new Set<() => void>();
  private readonly api: Api;

  constructor(api: Api = recordsApi) {
    this.api = api;
  }

  get = (): LineState => this.state;
  subscribe = (f: () => void) => {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  };
  private set(s: LineState) {
    this.state = s;
    this.subs.forEach((f) => f());
  }

  /** 한 줄 보내기. 보낸 뒤 상태(done·unparsed·error). AuthError 는 던진다(로그인 만료 — 틀이 받는다) */
  async send(raw: string, labelOf?: (app: string) => string | undefined): Promise<LineState> {
    const text = raw.trim();
    if (!text || this.state.phase === "sending") return this.state;
    this.set({ phase: "sending", text });
    try {
      const r = await this.api.sendLine(text, "text");
      if (r.ok) this.set({ phase: "done", text, lineId: r.line.id, made: r.made, headline: headlineOf(r.made, labelOf), notice: r.notice, undoing: false });
      else this.set({ phase: "unparsed", text, notice: r.notice });
    } catch (e) {
      this.set({ phase: "error", text, error: errText(e) });
      if (e instanceof AuthError) throw e;
    }
    return this.state;
  }

  /** 넣은 것 되돌리기 — 그 줄로 만든 기록을 모두 지운다 */
  async undo(): Promise<LineState> {
    const s = this.state;
    if (s.phase !== "done" || s.undoing) return s;
    this.set({ ...s, undoing: true });
    try {
      const r = await this.api.undoLine(s.lineId);
      this.set({ phase: "undone", notice: r.notice });
    } catch (e) {
      this.set({ phase: "error", text: s.text, error: `되돌리지 못했어요 — ${errText(e)}` });
      if (e instanceof AuthError) throw e;
    }
    return this.state;
  }

  clear(): void {
    this.set({ phase: "idle" });
  }
}

/** 기록 첫 화면이 쓰는 한 줄 상태(탭을 오가도 마지막 알림이 남는다) */
export const lineStore = new LineStore();

/** 알림 한 칸(상태만 보고 그린다 — 시험이 바로 그린다) */
export function LineNotice({ state, onUndo, onClose }: { state: LineState; onUndo: () => void; onClose: () => void }) {
  if (state.phase === "idle" || state.phase === "sending") return null;
  if (state.phase === "done")
    return (
      <div className="nll-note nll-note--ok" role="status">
        <p className="nll-note__text">{state.headline}</p>
        <Button size="sm" variant="primary" icon="undo" busy={state.undoing} disabled={state.undoing} onClick={onUndo}>
          되돌리기
        </Button>
        <Button size="sm" variant="ghost" icon="x" title="닫기" onClick={onClose} />
        {state.made.length > 0 && (
          <ul className="nll-note__made" aria-label="넣은 기록">
            {state.made.map((m) => (
              <li key={`${m.app}-${m.id}`}>
                <a href={tabPathHash("records", m.app)}>{m.text}</a>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  const bad = state.phase === "unparsed" || state.phase === "error";
  return (
    <div className={`nll-note${bad ? " nll-note--bad" : ""}`} role={state.phase === "error" ? "alert" : "status"}>
      <p className="nll-note__text">{state.phase === "error" ? state.error : state.notice}</p>
      <Button size="sm" variant="ghost" icon="x" title="닫기" onClick={onClose} />
    </div>
  );
}

/** 한 줄 입력칸 + 알림. labelOf: 앱 이름(레지스트리 label) */
export function LineInput({ store = lineStore, labelOf, onError = () => {} }: { store?: LineStore; labelOf?: (app: string) => string | undefined; onError?: (e: unknown) => void }) {
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  const [text, setText] = useState("");
  const sending = state.phase === "sending";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text;
    store.send(t, labelOf).then(
      (s) => {
        if (s.phase === "done") setText("");
      },
      onError,
    );
  };
  return (
    <section className="nll" aria-label="한 줄로 기록">
      <form className="nll__form" onSubmit={submit}>
        <input value={text} placeholder="점심 김치찌개 12,000원" aria-label="한 줄로 기록" enterKeyHint="send" disabled={sending} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" variant="primary" size="sm" busy={sending} disabled={sending || !text.trim()}>
          넣기
        </Button>
      </form>
      <p className="nll__hint">한 줄로 적으면 OTTO 가 알맞은 기록 앱에 나눠 넣어요.</p>
      <LineNotice state={state} onUndo={() => void store.undo().catch(onError)} onClose={() => store.clear()} />
    </section>
  );
}
