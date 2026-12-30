// 세션 기록 sessions/<id>.json(0600) — 재부팅·지킴이 죽음 뒤에 다시 열기 위한 것.
// 판이 다른 지킴이가 같은 파일을 읽는다. 칸을 더할 때는 반드시 .optional() 이나 .default() 로 — 아니면 앞 판이 쓴 기록을 읽지 못해 세션을 잃는다.
//   있던 칸은 지우거나 뜻을 바꾸지 않는다. 안에 든 KeeperSession(shared/keeper.ts)도 같다.
// env 는 이름만 적는다. 명령(command·argv·resume)은 다시 열거나 무엇이었는지 보이려면 있어야 해서 적는다.
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { KeeperSession, KEEPER_ID_RE } from "@otto/shared/keeper";
import { z } from "zod";
import { sessionsDir, writeAtomic } from "./paths.ts";

export const Owner = z.object({
  gen: z.string(),
  pid: z.number(),
  /** 지킴이 한 번 뜰 때마다 새로 뽑는다 — 같은 세대가 다시 떴을 때 앞의 것과 가린다 */
  inst: z.string(),
  boot: z.string(),
});
export type Owner = z.infer<typeof Owner>;

export const SessionRecord = z.object({
  v: z.literal(1),
  session: KeeperSession,
  owner: Owner,
  /** 세션 첫 프로세스의 시작 시각(ps lstart). 아직 못 읽었으면 null */
  childStart: z.string().nullable(),
  envNames: z.array(z.string()),
});
export type SessionRecord = z.infer<typeof SessionRecord>;

export class Records {
  private readonly dir: string;
  constructor(keeperDir: string) {
    this.dir = sessionsDir(keeperDir);
  }
  private file(id: string, ext = "json"): string {
    if (!KEEPER_ID_RE.test(id)) throw new Error("bad session id");
    return path.join(this.dir, `${id}.${ext}`);
  }
  write(r: SessionRecord): void {
    writeAtomic(this.file(r.session.id), `${JSON.stringify(r, null, 2)}\n`);
  }
  /** 읽을 수 없는 기록은 건너뛰고 까닭을 알린다(지우지 않는다) */
  all(bad: (file: string, why: string) => void = () => {}): SessionRecord[] {
    const out: SessionRecord[] = [];
    for (const n of readdirSync(this.dir)) {
      const id = n.endsWith(".json") ? n.slice(0, -5) : "";
      if (!KEEPER_ID_RE.test(id)) continue;
      try {
        const r = SessionRecord.parse(JSON.parse(readFileSync(this.file(id), "utf8")));
        if (r.session.id === id) out.push(r);
        else bad(n, "이름과 다른 세션이 들어 있다");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") continue; // 읽는 사이에 지워졌다
        // 값은 적지 않는다(명령이 들어 있을 수 있다)
        bad(n, e instanceof z.ZodError ? `맞지 않는 칸 ${e.issues.map((i) => i.path.join(".")).join(", ")}` : e instanceof SyntaxError ? "JSON 이 아니다" : String(e));
      }
    }
    return out;
  }
  writeScreen(id: string, ansi: string): void {
    writeAtomic(this.file(id, "screen"), ansi, false);
  }
  readScreen(id: string): string {
    try {
      return readFileSync(this.file(id, "screen"), "utf8");
    } catch {
      return "";
    }
  }
  /** 기록만 지운다(화면은 둔다) */
  drop(id: string): void {
    rmSync(this.file(id), { force: true });
  }
  remove(id: string): void {
    rmSync(this.file(id), { force: true });
    rmSync(this.file(id, "screen"), { force: true });
  }
}
