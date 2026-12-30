// 맥의 허락이 붙는 신분: 지킴이를 「OTTO 터미널」 앱 아래에서 띄운다(mac/main.c). 앱이 없거나 못 쓰면 node 로 바로 띄운다.
import { execFile } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** 앱 안의 실행 파일. 맥이 아니거나 깔지 않았으면 null. OTTO_TERMINAL_APP 으로 다른 자리를, 빈 값으로 「쓰지 않음」을 정한다 */
export function appBin(env: NodeJS.ProcessEnv = process.env): string | null {
  if (process.platform !== "darwin") return null;
  const app = env.OTTO_TERMINAL_APP ?? path.join(env.HOME || os.homedir(), "Applications", "OTTO 터미널.app"); // i18n-ignore — 앱 폴더 이름
  const bin = path.join(app, "Contents/MacOS/otto-terminal");
  return app && existsSync(bin) ? realpathSync(bin) : null;
}

const call = (bin: string, args: string[]): Promise<string | null> => new Promise((ok) => execFile(bin, args, { encoding: "utf8", timeout: 10_000, killSignal: "SIGKILL" }, (e, out) => ok(e ? null : out)));

export interface Launch {
  bin: string;
  args: string[];
  /** 앱이 node 의 부모로 남는다(라이브러리로 나뉘지 않은 node) — 뜬 지킴이의 번호가 띄운 번호와 다르다 */
  parent: boolean;
}
/** 앱으로 node 를 띄우는 명령. 앱을 쓸 수 없으면 null */
export async function appLaunch(bin: string, node = realpathSync(process.execPath)): Promise<Launch | null> {
  // brew 의 node 는 몸통이 라이브러리다: 앱이 그것을 불러 스스로 node 가 된다 — 앱만 먼저 죽어 신분을 잃는 일이 없다
  const lib = path.join(path.dirname(node), `../lib/libnode.${process.versions.modules}.dylib`);
  if (existsSync(lib) && (await call(bin, ["check", lib])) !== null) return { bin, args: ["node", lib, node], parent: false };
  return (await call(bin, ["who", String(process.pid)])) !== null ? { bin, args: ["node", "-", node], parent: true } : null;
}

export interface Owner {
  ppid: number;
  pid: number;
  path: string;
}
/** 맥이 그 프로세스의 책임 프로세스로 보는 것 */
export async function ownerOf(bin: string, pid: number): Promise<Owner | null> {
  const m = /^(\d+) (\d+) (.*)$/m.exec((await call(bin, ["who", String(pid)])) ?? "");
  return m ? { ppid: Number(m[1]), pid: Number(m[2]), path: m[3]! } : null;
}
/** 앱을 새로 깔면 옛 앱은 옆으로 옮겨진다. 그것도 같은 신분이다 */
export const isApp = (o: Owner | null): boolean => o !== null && o.path.endsWith("/Contents/MacOS/otto-terminal");

export type Access = Record<string, "granted" | "denied" | "unknown">;
export interface AppStatus {
  path: string;
  /** team: 앱을 다시 만들어도 허락이 남는다. adhoc: 사라진다 */
  signed: "team" | "adhoc" | "broken";
  access: Access | null;
}
export async function appStatus(bin: string): Promise<AppStatus> {
  const app = path.resolve(bin, "../../..");
  const ok = (await call("/usr/bin/codesign", ["--verify", "--strict", app])) !== null;
  const adhoc = await new Promise<boolean>((r) => execFile("/usr/bin/codesign", ["-dv", app], (_e, _o, err) => r(/^Signature=adhoc$/m.test(String(err)))));
  const out = ok ? await call(bin, ["access"]) : null;
  const access = out && (Object.fromEntries([...out.matchAll(/^(\w+) (granted|denied|unknown)$/gm)].map((m) => [m[1], m[2]])) as Access);
  return { path: app, signed: !ok ? "broken" : adhoc ? "adhoc" : "team", access: access || null };
}
