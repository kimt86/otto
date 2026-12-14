// i18n-ignore-file — 운영자가 서버 터미널에서 돌리는 CLI 글
// 자체 로그인 비밀번호 다시 정하기(O-51 ②-1) — 비밀번호를 잊은 사람이 서버에서 직접 돌린다(메일 길 없음).
//   pnpm otto:reset-password                     새 비밀번호를 두 번 묻는다(화면에 안 보임)
//   pnpm otto:reset-password --remove-passkeys   패스키도 모두 지운다(잃어버린 기기)
//   echo … | pnpm otto:reset-password --stdin    표준입력 첫 줄(자동화용 — 셸 기록에 남지 않게 조심)
// 하는 일: auth_owner 비밀번호를 새 scrypt 글로 바꾸고 모든 로그인 세션을 끝낸다. 비밀번호는 출력·로그에 남기지 않는다.
// DB 는 .env 의 OTTO_DATA_DIR·OTTO_DB_FILE 그대로(core 와 같은 파일). core 가 돌고 있어도 된다(SQLite WAL·busy_timeout).
import { dbPath, loadConfig } from "../config.ts";
import { openDb } from "../db/db.ts";
import { BuiltinAuth, passwordProblem, type ScryptCost } from "./builtin.ts";

export interface ResetResult {
  ok: boolean;
  message: string;
  sessionsEnded?: number;
  passkeysRemoved?: number;
}

export async function resetPassword(o: { dbFile: string; password: string; removePasskeys?: boolean; cost?: ScryptCost }): Promise<ResetResult> {
  const problem = passwordProblem(o.password);
  if (problem) return { ok: false, message: problem };
  const db = openDb(o.dbFile);
  try {
    const auth = new BuiltinAuth({ db, ...(o.cost ? { cost: o.cost } : {}) });
    if (!auth.hasOwner()) return { ok: false, message: "아직 주인이 없어요 — 웹에서 첫 설정으로 만들어 주세요" };
    await auth.setPassword(o.password);
    const passkeysRemoved = o.removePasskeys ? auth.removeAllPasskeys() : 0;
    const sessionsEnded = auth.deleteAllSessions();
    db.prepare("INSERT INTO audit_log (ts, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)").run(new Date().toISOString(), "cli", "auth.password_reset", "auth", JSON.stringify({ passkeysRemoved }));
    return { ok: true, message: "비밀번호를 바꿨어요. 모든 기기에서 다시 로그인해 주세요.", sessionsEnded, passkeysRemoved };
  } finally {
    db.close();
  }
}

/** 화면에 글자를 보이지 않고 한 줄 읽기 */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) return reject(new Error("터미널이 아니에요 — --stdin 을 쓰세요"));
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let buf = "";
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          return resolve(buf);
        }
        if (c === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (c === "\u007f" || c === "\b") buf = buf.slice(0, -1);
        else buf += c;
      }
    };
    stdin.on("data", onData);
  });
}

async function readStdinLine(): Promise<string> {
  let s = "";
  for await (const chunk of process.stdin) s += String(chunk);
  return s.split(/\r?\n/, 1)[0] ?? "";
}

async function main(argv: string[]): Promise<number> {
  const removePasskeys = argv.includes("--remove-passkeys");
  const fromStdin = argv.includes("--stdin");
  const unknown = argv.filter((a) => a !== "--remove-passkeys" && a !== "--stdin");
  if (unknown.length) {
    console.error(`모르는 옵션: ${unknown.join(" ")}`);
    return 2;
  }
  const cfg = loadConfig(process.env);
  const file = dbPath(cfg);
  let password: string;
  if (fromStdin) password = await readStdinLine();
  else {
    console.log(`OTTO 비밀번호 다시 정하기 — DB ${file}`);
    password = await askHidden("새 비밀번호: ");
    const again = await askHidden("한 번 더: ");
    if (again !== password) {
      console.error("두 번 넣은 비밀번호가 달라요 — 바꾸지 않았어요");
      return 1;
    }
  }
  const r = await resetPassword({ dbFile: file, password, removePasskeys });
  if (!r.ok) {
    console.error(r.message);
    return 1;
  }
  console.log(`${r.message} (끝낸 세션 ${r.sessionsEnded}개${removePasskeys ? `, 지운 패스키 ${r.passkeysRemoved}개` : ""})`);
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
