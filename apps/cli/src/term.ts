// otto attach · otto term — 이 컴퓨터의 지킴이 세션을 맥 터미널에서 다룬다(docs/ref/own-terminal.md).
//
// 떼는 키는 Ctrl-\ 하나다. tmux 의 Ctrl-b(Claude Code 는 백그라운드로 보내기)·screen 의 Ctrl-a(줄 맨 앞)·telnet 의 Ctrl-](vim)와 달리
// 코딩 CLI 가 쓰지 않는 키이고, dtach·abduco 도 같은 키를 쓴다. 잃는 것은 셸에서 SIGQUIT 를 키로 보내는 것뿐이다.
//
// 이 터미널은 답을 만들지 않는다: 되묻는 말은 지킴이가 걸러 낸 뒤라 여기 오지 않는다(답은 지킴이가 한 번만 한다).
import path from "node:path";
import { createInterface } from "node:readline/promises";
import type { KeeperSession } from "@otto/shared/keeper";
import { makeI18n, setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-cli";
import ko from "@otto/shared/i18n/ko/all-cli";
import { KeeperClient, KeeperError, type Attachment } from "@otto/keeper/client";
import { logFile } from "@otto/keeper/paths";
import { UsageError } from "./cli.ts";

const { t } = makeI18n(ko, { en });

/** OTTO_LANGUAGE, 없으면 터미널의 언어 */
export function termLanguage(env: NodeJS.ProcessEnv): void {
  const l = env.OTTO_LANGUAGE?.trim().toLowerCase() || (/^en/i.test(env.LC_ALL || env.LC_MESSAGES || env.LANG || "") ? "en" : "ko");
  setLanguage(l);
}

// ── 인자 ──

export type TermCmd =
  | { kind: "attach"; ref: string | null; view: boolean }
  | { kind: "ls"; json: boolean }
  | { kind: "new"; name: string | null; cwd: string | null; attach: boolean; argv: string[] }
  | { kind: "kill"; ref: string };

export function parseTerm(argv: readonly string[]): TermCmd {
  const dd = argv.indexOf("--");
  const own = dd < 0 ? argv : argv.slice(0, dd);
  const after = dd < 0 ? [] : argv.slice(dd + 1);
  const pos: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < own.length; i++) {
    const a = own[i]!;
    if (a === "--view" || a === "--json" || a === "--no-attach") flags.set(a, true);
    else if (a === "--name" || a === "--cwd") {
      const v = own[++i];
      if (v === undefined) throw new UsageError(`${a} needs a value`);
      flags.set(a, v);
    } else if (a.startsWith("-")) throw new UsageError(`unknown option ${a}`);
    else pos.push(a);
  }
  const only = (...ok: string[]): void => {
    for (const k of flags.keys()) if (!ok.includes(k)) throw new UsageError(`${k} does not go with this command`);
  };
  const [cmd, sub, ...rest] = pos;
  if (cmd === "attach") {
    only("--view");
    if (rest.length || dd >= 0) throw new UsageError("attach takes one session");
    return { kind: "attach", ref: sub ?? null, view: flags.has("--view") };
  }
  switch (sub) {
    case undefined:
    case "ls":
      only("--json");
      return { kind: "ls", json: flags.has("--json") };
    case "new": {
      only("--name", "--cwd", "--no-attach");
      if (rest.length) throw new UsageError("put the command after --, e.g. otto term new -- claude");
      return { kind: "new", name: (flags.get("--name") as string | undefined) ?? null, cwd: (flags.get("--cwd") as string | undefined) ?? null, attach: !flags.has("--no-attach"), argv: after };
    }
    case "kill":
      only();
      if (rest.length !== 1) throw new UsageError("term kill takes one session");
      return { kind: "kill", ref: rest[0]! };
    default:
      throw new UsageError(`unknown term command ${sub}`);
  }
}

// ── 고르기 ──

export const nameOf = (s: KeeperSession): string => s.label || s.title || (s.argv ? path.basename(s.argv[0]!) : s.command) || path.basename(s.cwd) || s.pane;

/** 칸·이름 → 세션. 꼭 맞는 것이 먼저, 없으면 앞머리가 하나뿐일 때 */
export function findSession(all: readonly KeeperSession[], ref: string): KeeperSession | "none" | "many" {
  const low = ref.toLowerCase();
  const live = all.filter((s) => !s.exited);
  const rules: ((s: KeeperSession) => boolean)[] = [
    (s) => s.pane === ref || s.id === ref || `wk${s.id}` === ref,
    (s) => s.label === ref,
    (s) => nameOf(s).toLowerCase() === low,
    (s) => nameOf(s).toLowerCase().startsWith(low) || s.pane.startsWith(low) || s.id.startsWith(low),
  ];
  for (const pool of [live, all])
    for (const r of rules) {
      const hit = pool.filter(r);
      if (hit.length === 1) return hit[0]!;
      if (hit.length > 1) return "many";
    }
  return "none";
}

export function lines(all: readonly KeeperSession[], up: (s: KeeperSession) => boolean, home: string): string[] {
  const rows = all.map((s) => {
    const state = !up(s) ? t("term.offline") : s.exited ? t("term.exited") : s.busy ? t("term.busy") : t("term.quiet");
    const cwd = s.cwd === home || s.cwd.startsWith(`${home}/`) ? `~${s.cwd.slice(home.length)}` : s.cwd;
    return [s.pane, state, nameOf(s), cwd];
  });
  const w = [0, 1, 2].map((i) => Math.max(0, ...rows.map((r) => width(r[i]!))));
  return rows.map((r) => r.map((c, i) => (i < 3 ? c + " ".repeat(w[i]! - width(c)) : c)).join("  "));
}
/** 터미널 칸 수(한글·이모지는 두 칸) */
const width = (s: string): number => [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u.test(c) ? 2 : 1), 0);

// ── 붙기 ──

/**
 * 떼는 키가 어디 있나(없으면 -1). Ctrl-\ 는 0x1c 이고, 프로그램이 새 키 방식을 켠 터미널에서는 다른 꼴로 온다.
 * 괄호 붙여넣기 안의 글은 키가 아니다.
 */
export function findDetach(s: string, pasting = false): { at: number; pasting: boolean } {
  // eslint-disable-next-line no-control-regex
  const re = /\x1b\[200~|\x1b\[201~|\x1c|\x1b\[92;5(?::[12])?u|\x1b\[27;5;92~/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[0] === "\x1b[200~") pasting = true;
    else if (m[0] === "\x1b[201~") pasting = false;
    else if (!pasting) return { at: m.index, pasting };
  }
  return { at: -1, pasting };
}

/** 세션이 켜 놓은 것을 모두 끈다. alt: 대체 화면에 있나(아닌데 1049l 을 보내면 커서가 엉뚱한 데로 간다) */
export const resetModes = (alt: boolean): string =>
  "\x1b[?2026l" +
  (alt ? "\x1b[?1049l" : "") +
  "\x1b[?9;1000;1002;1003;1004;1005;1006;1015;1016;2004l" + // 마우스·초점 알림·괄호 붙여넣기
  "\x1b[=0u\x1b[>4m" + // 새 키 방식(kitty·modifyOtherKeys)
  "\x1b[?1l\x1b>\x1b[4l\x1b[?6l\x1b[?7h\x1b[?25h\x1b[0 q" +
  "\x1b7\x1b[r\x1b8" + // 스크롤 구역(풀면 커서가 맨 위로 가므로 되돌린다)
  "\x1b(B\x0f\x1b]8;;\x1b\\\x1b[0m";

/** 출력에서 대체 화면을 켰는지 따라간다(프레임마다 제어 문자열이 온전하다) */
export function altAfter(s: string, alt: boolean): boolean {
  // eslint-disable-next-line no-control-regex
  for (const m of s.matchAll(/\x1b\[\?([0-9;]*)([hl])/g)) if (m[1]!.split(";").some((n) => n === "1049" || n === "1047" || n === "47")) alt = m[2] === "h";
  return alt;
}

const HINT_MS = 700;
/** 터미널이 못 따라와 이만큼 밀리면 버리고 지금 화면부터 다시 그린다 */
const LAG = 4 * 1024 * 1024;

type End = { why: "detached" } | { why: "ended" | "gone" } | { why: "signal"; code: number };

async function attach(c: KeeperClient, s: KeeperSession, view: boolean): Promise<number> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY || !stdout.isTTY) throw new KeeperError("tty", t("term.needTty"));
  if (process.env.OTTO_PANE_ID === s.pane) throw new KeeperError("inside", t("term.inside"));
  const name = nameOf(s);
  stdout.write(`\x1b[7m ${name} \x1b[0m ${t("term.detachHint")}\n`);

  let alt = false;
  let first = true;
  let lagging = false;
  let pasting = false;
  let a: Attachment | null = null;
  const size = () => ({ cols: stdout.columns || 80, rows: stdout.rows || 24 });
  const onSignal: [NodeJS.Signals, () => void][] = [];
  let finish!: (e: End) => void;
  const ended = new Promise<End>((r) => (finish = r));
  const put = (d: string | Uint8Array): void => void stdout.write(d);

  const onData = (b: Buffer): void => {
    // latin1: 바이트 자리를 그대로 둔다
    const f = findDetach(b.toString("latin1"), pasting);
    pasting = f.pasting;
    const keys = f.at < 0 ? b : b.subarray(0, f.at);
    if (keys.length) a?.write(keys);
    if (f.at >= 0) finish({ why: "detached" });
  };
  const onResize = (): void => {
    const z = size();
    a?.resize(z.cols, z.rows);
  };
  const onChanged = (x: KeeperSession): void => {
    // 다른 화면의 크기로 그려지던 것이 내 크기로 돌아왔다 → 어긋난 줄을 새로 그린다
    if (x.id !== s.id) return;
    const z = size();
    const fits = x.cols === z.cols && x.rows === z.rows;
    if (fits && !fitted) a?.refresh();
    fitted = fits;
  };
  let fitted = true;

  stdin.setRawMode(true);
  stdin.resume();
  try {
    for (const [sig, n] of [["SIGTERM", 143], ["SIGHUP", 129], ["SIGINT", 130]] as const) {
      const h = (): void => finish({ why: "signal", code: n });
      process.on(sig, h);
      onSignal.push([sig, h]);
    }
    stdin.on("data", onData);
    // 떼는 키를 읽을 틈. 이 사이에 친 것은 아직 붙지 않아 버려진다
    const early = await Promise.race([ended, new Promise<null>((r) => setTimeout(r, HINT_MS, null))]);
    if (!early) {
      stdout.on("resize", onResize);
      c.on("changed", onChanged);
      put("\x1b[22;0t"); // 창 제목을 맡겨 둔다
      a = c.attach(s.id, { ...size(), view, scrollback: 1000 }, {
        snapshot: (x) => {
          const { rows } = size();
          // 처음에는 있던 글을 지난 줄로 밀어 올리고, 다시 그릴 때는 지난 줄을 또 쌓지 않는다
          put(resetModes(alt) + (first ? "\r\n".repeat(rows) : "") + "\x1b[H\x1b[2J" + x.snapshot);
          alt = altAfter(x.snapshot, false);
          if (first && a) a.o = { ...a.o, scrollback: 0 };
          first = false;
          fitted = x.session.cols === size().cols && x.session.rows === rows;
        },
        output: (d) => {
          if (lagging) return;
          if (stdout.writableLength > LAG) {
            lagging = true;
            stdout.once("drain", () => {
              lagging = false;
              a?.refresh();
            });
            return;
          }
          alt = altAfter(Buffer.from(d).toString("latin1"), alt);
          put(d);
        },
        lost: () => put(`\x1b]2;${t("term.lost")}\x07`),
        end: (why) => finish({ why: why === "exited" ? "ended" : "gone" }),
      });
    }
    const e = early ?? (await ended);
    if (!first) put(`${resetModes(alt)}\x1b[23;0t\x1b[${size().rows};1H\r\n`);
    if (e.why === "detached") put(`${t("term.detached", { name, pane: s.pane })}\n`);
    else if (e.why === "gone") put(`${t("term.gone", { name })}\n`);
    else if (e.why === "ended") {
      const x = c.get(s.id)?.exited;
      put(`${x?.signal ? t("term.endedSignal", { name, signal: x.signal }) : t("term.ended", { name, code: x?.code ?? 0 })}\n`);
    }
    return e.why === "signal" ? e.code : 0;
  } finally {
    a?.detach();
    c.off("changed", onChanged);
    stdout.off("resize", onResize);
    stdin.off("data", onData);
    for (const [sig, h] of onSignal) process.off(sig, h);
    stdin.setRawMode(false);
    stdin.pause();
    if (stdout.writableLength) await new Promise<void>((r) => stdout.write("", () => r()));
  }
}

// ── 돌리기 ──

export async function runTerm(argv: readonly string[]): Promise<number> {
  termLanguage(process.env);
  const err = (m: string): void => void process.stderr.write(`otto: ${m}\n`);
  const out = (m: string): void => void process.stdout.write(`${m}\n`);
  let cmd: TermCmd;
  try {
    cmd = parseTerm(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    err(`${e.message} (otto help)`);
    return 2;
  }
  const c = new KeeperClient({ name: "otto-cli" });
  const home = process.env.HOME ?? "";
  const show = (all: KeeperSession[]): string[] => lines(all, (s) => c.up(s.id), home);
  const resolve = (ref: string): KeeperSession => {
    const s = findSession(c.list(), ref);
    if (s === "none") throw new KeeperError("not_found", t("term.notFound", { name: ref }));
    if (s === "many") throw new KeeperError("many", `${t("term.ambiguous", { name: ref })}\n${show(c.list().filter((x) => !x.exited)).join("\n")}`);
    return s;
  };
  try {
    await c.start();
    switch (cmd.kind) {
      case "ls": {
        const all = c.list();
        if (cmd.json) out(JSON.stringify(all, null, 2));
        else if (all.length) out(show(all).join("\n"));
        else out(c.online ? t("term.none") : t("term.noKeeper"));
        return 0;
      }
      case "kill": {
        const s = resolve(cmd.ref);
        if (s.exited) await c.remove(s.id);
        else await c.kill(s.id);
        out(t("term.killed", { name: nameOf(s) }));
        return 0;
      }
      case "new": {
        const r = await c.ensure();
        if (r.state === "halted") throw new KeeperError("halted", t("term.halted", { log: logFile(c.dir) }));
        if (r.state === "failed") throw new KeeperError("failed", t("term.failed", { error: r.error }));
        const tty = process.stdin.isTTY && process.stdout.isTTY;
        const { session } = await c.create({
          cwd: path.resolve(cmd.cwd ?? process.cwd()),
          cols: process.stdout.columns || 120,
          rows: process.stdout.rows || 40,
          // 이 터미널의 PATH 로 찾는다(지킴이는 launchd 의 짧은 PATH 로 떠 있을 수 있다)
          env: { ...(process.env.PATH ? { PATH: process.env.PATH } : {}) },
          ...(cmd.argv.length ? { argv: cmd.argv } : {}),
          ...(cmd.name ? { label: cmd.name } : {}),
        });
        if (cmd.attach && tty) return await attach(c, session, false);
        out(t("term.created", { pane: session.pane }));
        return 0;
      }
      case "attach": {
        let s: KeeperSession;
        if (cmd.ref !== null) s = resolve(cmd.ref);
        else {
          const all = c.list().filter((x) => !x.exited);
          if (!all.length) throw new KeeperError("none", c.online ? t("term.none") : t("term.noKeeper"));
          if (!process.stdin.isTTY) throw new KeeperError("tty", t("term.needTty"));
          out(show(all).map((l, i) => `${String(i + 1).padStart(2)}  ${l}`).join("\n"));
          const rl = createInterface({ input: process.stdin, output: process.stdout });
          const a = (await rl.question(t("term.pick")).catch(() => "")).trim();
          rl.close();
          if (!a) return 0;
          s = /^\d{1,3}$/.test(a) && all[Number(a) - 1] ? all[Number(a) - 1]! : resolve(a);
        }
        return await attach(c, s, cmd.view);
      }
    }
  } catch (e) {
    err(e instanceof Error ? e.message : String(e));
    return e instanceof KeeperError && ["offline", "none", "halted", "failed"].includes(e.code) ? 4 : 1;
  } finally {
    c.close();
  }
}

