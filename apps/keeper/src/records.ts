// 세션 기록 sessions/<id>.json(0600) — 재부팅·지킴이 죽음 뒤에 다시 열기 위한 것.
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
  read(id: string): SessionRecord | null {
    try {
      return SessionRecord.parse(JSON.parse(readFileSync(this.file(id), "utf8")));
    } catch {
      return null;
    }
  }
  /** 읽을 수 없는 기록은 건너뛴다(지우지 않는다) */
  all(): SessionRecord[] {
    const out: SessionRecord[] = [];
    for (const n of readdirSync(this.dir)) {
      const id = n.endsWith(".json") ? n.slice(0, -5) : "";
      const r = KEEPER_ID_RE.test(id) ? this.read(id) : null;
      if (r && r.session.id === id) out.push(r);
    }
    return out;
  }
  writeScreen(id: string, ansi: string): void {
    writeAtomic(this.file(id, "screen"), ansi);
  }
  readScreen(id: string): string {
    try {
      return readFileSync(this.file(id, "screen"), "utf8");
    } catch {
      return "";
    }
  }
  remove(id: string): void {
    rmSync(this.file(id), { force: true });
    rmSync(this.file(id, "screen"), { force: true });
  }
}
