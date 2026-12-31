// 세션 옮기기를 시키는 명령(O-120). 하는 것은 relay 이고 여기서는 할 일 파일을 놓고 결과를 읽는다(move-jobs.ts).
//   node apps/relay/src/move-cli.ts check  [세션…|--all]     옮길 수 있는지만 본다(아무것도 바꾸지 않음)
//   node apps/relay/src/move-cli.ts move   <세션…|--all>     지금 옮길 수 있는 것만 하나씩
//   node apps/relay/src/move-cli.ts move <세션> --when-idle [--then "<글>"] [--within <분>]   쉴 때까지 기다렸다 옮긴다
//   node apps/relay/src/move-cli.ts status [할 일 ID]      맡긴 것의 진행과 결과(안 주면 마지막 열)
// 세션은 세션 ID(앞 8자부터). --json 이면 결과 파일 그대로. 이 글은 이 기기의 터미널에만 나온다.
import { randomBytes } from "node:crypto";
import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { RELAY_DIR } from "./config.ts";
import { bootLanguage, t as tr } from "./i18n.ts";
import { jobFile, readJob, readReport, reportFile, type MoveJob, type MoveReport } from "./move-jobs.ts";
import { writePrivate } from "./private-file.ts";

const PICKUP_MS = 5_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface CliPlan {
  cmd: "check" | "move" | "status";
  ids: string[];
  all: boolean;
  whenIdle: boolean;
  then?: string;
  withinMin: number;
  json: boolean;
}

/** 틀렸으면 까닭 글 */
export function parseCli(argv: string[]): CliPlan | string {
  let v: ReturnType<typeof read>;
  try {
    v = read(argv);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  const [cmd, ...ids] = v.positionals;
  if (cmd !== "check" && cmd !== "move" && cmd !== "status") return tr("relay.moveCliUsage");
  const o = v.values;
  const whenIdle = o["when-idle"] === true;
  const all = o.all === true || (cmd === "check" && ids.length === 0);
  if (cmd !== "status") {
    if (all === ids.length > 0) return tr("relay.moveCliTargets");
    if (ids.some((i) => !/^[0-9a-f-]{8,36}$/.test(i))) return tr("relay.moveCliId");
  }
  if ((whenIdle || o.then !== undefined || o.within !== undefined) && cmd !== "move") return tr("relay.moveCliUsage");
  // 글은 그 세션 하나에 보내는 것이다. 여럿이면 같은 글이 모두에게 간다
  if (o.then !== undefined && (all || ids.length !== 1 || !whenIdle || !o.then.trim())) return tr("relay.moveCliThen");
  const withinMin = Number(o.within ?? (whenIdle ? 60 : 30));
  if (!Number.isFinite(withinMin) || withinMin <= 0 || withinMin > 24 * 60) return tr("relay.moveCliWithin");
  return { cmd, ids, all, whenIdle, ...(o.then !== undefined ? { then: o.then } : {}), withinMin, json: o.json === true };
}
const read = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: { all: { type: "boolean" }, "when-idle": { type: "boolean" }, then: { type: "string" }, within: { type: "string" }, json: { type: "boolean" } },
  });

const OUTCOME = {
  can: "relay.moveOutCan", cannot: "relay.moveOutCannot", no: "relay.moveOutCannot", late: "relay.moveOutLate",
  moved: "relay.moveOutMoved", kept: "relay.moveOutKept", back: "relay.moveOutBack", stuck: "relay.moveOutStuck",
} as const;

export function formatReport(r: MoveReport): string {
  const out: string[] = [];
  for (const i of r.items) {
    const what = i.outcome ? tr(OUTCOME[i.outcome]) : tr(i.state === "moving" ? "relay.moveOutMoving" : "relay.moveOutWaiting");
    out.push([what, (i.sessionId ?? i.target).slice(0, 8), i.pane ?? "-", i.name ?? "-"].join("  "));
    for (const w of i.why) out.push(`    ${w}`);
    for (const n of i.notes ?? []) out.push(`    ${n}`);
    if (i.result && i.result.newPid) out.push(`    pid ${i.result.oldPid} → ${i.result.newPid}`);
    for (const n of i.result?.notes ?? []) out.push(`    ${n}`);
    if (i.then) out.push(`    --then: ${i.then}`);
    if (i.result?.command) out.push(`    ${tr("relay.moveCliOpen")} ${i.result.command}`);
    else if (i.line && r.kind === "check") out.push(`    claude ${i.line}`);
  }
  return out.join("\n") || tr("relay.moveCliNone");
}

async function main(): Promise<number> {
  bootLanguage();
  const p = parseCli(process.argv.slice(2));
  if (typeof p === "string") {
    console.error(p);
    return 2;
  }
  const dir = path.join(RELAY_DIR, "move");
  const show = (r: MoveReport) => console.log(p.json ? JSON.stringify(r, null, 2) : formatReport(r));
  if (p.cmd === "status") {
    const names = (d: string) => {
      try {
        return readdirSync(path.join(dir, d)).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
      } catch {
        return [];
      }
    };
    const ids = p.ids.length ? p.ids : [...new Set([...names("results"), ...names("jobs")])];
    const reports = ids.flatMap((id) => readReport(dir, id) ?? []).filter((r) => r.kind === "move" || p.ids.length > 0).sort((a, b) => a.createdAt - b.createdAt).slice(p.ids.length ? 0 : -10);
    for (const r of reports) {
      if (!p.json) console.log(`${r.id}  ${new Date(r.createdAt).toLocaleString()}`);
      show(r);
    }
    const unread = ids.filter((id) => !readReport(dir, id) && readJob(dir, id));
    if (unread.length) console.log(tr("relay.moveCliNotTaken", { ids: unread.join(", ") }));
    if (!reports.length && !unread.length) console.log(tr("relay.moveCliNone"));
    return 0;
  }
  const now = Date.now();
  const id = randomBytes(6).toString("hex");
  const job: MoveJob = { v: 1, id, kind: p.cmd, targets: p.all ? "all" : p.ids, whenIdle: p.whenIdle, ...(p.then !== undefined ? { then: p.then } : {}), createdAt: now, deadlineAt: now + p.withinMin * 60_000 };
  writePrivate(jobFile(dir, id), job);
  // relay 가 받지 않으면 거둔다: 나중에 켜진 relay 가 뜻밖의 때에 옮기지 않게
  while (!readReport(dir, id)) {
    if (Date.now() - now > PICKUP_MS * (p.cmd === "check" ? 6 : 2)) {
      rmSync(jobFile(dir, id), { force: true });
      if (!readReport(dir, id)) {
        console.error(tr("relay.moveCliNoRelay", { dir: RELAY_DIR }));
        return 1;
      }
    }
    await sleep(200);
  }
  if (p.whenIdle) {
    console.log(tr("relay.moveCliWaiting", { id, min: p.withinMin }));
    return 0;
  }
  for (;;) {
    const r = readReport(dir, id);
    if (r?.state === "done") {
      show(r);
      if (p.cmd === "check") rmSync(reportFile(dir, id), { force: true });
      return p.cmd === "move" && r.items.some((i) => i.outcome !== "moved") ? 1 : 0;
    }
    await sleep(300);
  }
}

if (import.meta.main) process.exitCode = await main();
