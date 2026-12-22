// 대시보드 하나 읽기(O-81): 처음 한 번, 기록이 바뀌면, 대시보드가 고쳐지면 다시.
import { useEffect, useState } from "react";
import { onData } from "../live-data.ts";
import { rememberName } from "../shell/view-target.ts";
import { boardsApi, onBoards, type BoardGot } from "./boards-api.ts";

export function useBoard(id: string, enabled = true): { got: BoardGot | null; problem: "gone" | "failed" | null; put: (g: BoardGot) => void } {
  const [got, setGot] = useState<BoardGot | null>(null);
  const [problem, setProblem] = useState<"gone" | "failed" | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let h: ReturnType<typeof setTimeout> | undefined;
    setGot((g) => (g?.board.id === id ? g : null));
    setProblem(null);
    let n = 0;
    const load = () => {
      const mine = ++n;
      boardsApi.get(id).then(
        (g) => {
          if (!live || mine !== n) return;
          rememberName("board", id, g.board.title);
          setGot(g);
          setProblem(null);
        },
        (e: unknown) => live && mine === n && setProblem(e instanceof Error && /404|not_found/.test(e.message) ? "gone" : "failed"),
      );
    };
    const soon = () => {
      clearTimeout(h);
      h = setTimeout(load, 300);
    };
    load();
    const offs = [onBoards((e) => e.id === id && e.why !== "open" && e.why !== "order" && soon()), onData((e) => (e.type === "records.changed" || e.type === "records.line") && soon())];
    return () => {
      live = false;
      clearTimeout(h);
      for (const f of offs) f();
    };
  }, [id, enabled]);
  return { got, problem, put: setGot };
}
