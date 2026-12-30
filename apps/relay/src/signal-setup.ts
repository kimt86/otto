// CLI 신호 켜기·끄기(O-120 §5)의 relay 쪽: 바뀔 내용을 보여 주고, 사용자가 허락한 바로 그 내용일 때만 쓴다.
// 설정 파일에는 열쇠가 들어 있을 수 있다 → 더하고 빼는 줄만 보낸다. 나머지 줄은 이 기기를 나가지 않는다.
import { createHash } from "node:crypto";
import path from "node:path";
import type { CoreToRelay, RelayToCore } from "@otto/shared";
import { installSignals, planSignals, removeSignals, signalAdapter, signalStatus, SignalSettingsError, type FileChange, type SettingsEnv } from "./cli-signals/index.ts";
import { t as tr } from "./i18n.ts";

export type SignalsMsg = Extract<CoreToRelay, { t: `signals.${string}` }>;
type Result = Extract<RelayToCore, { t: "signals.result" }>;

const LINES_MAX = 300;
const LINE_MAX = 600;

/** 끝의 쉼표만 다른 줄은 같은 줄로 본다(JSON 끝에 하나 더하면 앞줄에 쉼표가 붙는다 — 그 줄은 사용자의 것이다) */
const same = (a: string, b: string) => a.replace(/,\s*$/, "") === b.replace(/,\s*$/, "");

/** 더한 줄과 뺀 줄 */
export function changedLines(before: string | null, after: string | null): { added: string[]; removed: string[] } {
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  let s = 0;
  while (s < a.length && s < b.length && same(a[s]!, b[s]!)) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && same(a[a.length - 1 - e]!, b[b.length - 1 - e]!)) e++;
  const x = a.slice(s, a.length - e);
  const y = b.slice(s, b.length - e);
  if (x.length * y.length > 4_000_000) throw new Error(tr("relay.signalsTooBig"));
  // 가운데는 가장 긴 공통 줄(여러 곳에 더한 파일)
  const w = y.length + 1;
  const n = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) n[i * w + j] = same(x[i]!, y[j]!) ? n[(i + 1) * w + j + 1]! + 1 : Math.max(n[(i + 1) * w + j]!, n[i * w + j + 1]!);
  const added: string[] = [];
  const removed: string[] = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && same(x[i]!, y[j]!)) {
      i++;
      j++;
    } else if (j < y.length && (i >= x.length || n[i * w + j + 1]! >= n[(i + 1) * w + j]!)) added.push(y[j++]!);
    else removed.push(x[i++]!);
  }
  const cut = (l: string[]) => l.filter((t) => t.trim()).slice(0, LINES_MAX).map((t) => (t.length > LINE_MAX ? `${t.slice(0, LINE_MAX)}…` : t));
  return { added: cut(added), removed: cut(removed) };
}

const tokenOf = (agent: string, on: boolean, c: FileChange[]) => createHash("sha256").update(JSON.stringify([agent, on, c])).digest("hex");

export function answerSignals(m: SignalsMsg, env: SettingsEnv): Result {
  const fail = (error: string): Result => ({ t: "signals.result", cmdId: m.cmdId, ok: false, error });
  const a = signalAdapter(m.agent);
  if (!a) return fail(tr("relay.signalsUnknown", { agent: m.agent }));
  const short = (f: string) => (f.startsWith(`${env.home}${path.sep}`) ? `~${f.slice(env.home.length)}` : f);
  try {
    if (m.t === "signals.apply") {
      if (tokenOf(m.agent, m.on, planSignals(a, env, m.on)) !== m.token) return fail(tr("relay.signalsStale"));
      if (m.on) installSignals(a, env);
      else removeSignals(a, env);
    }
    const changes = planSignals(a, env, m.on);
    const st = signalStatus(a, env);
    return {
      t: "signals.result",
      cmdId: m.cmdId,
      ok: true,
      state: st.state,
      files: st.files.map(short),
      changes: changes.map((c) => ({ file: short(c.file), created: c.before === null, deleted: c.after === null, ...changedLines(c.before, c.after) })),
      token: tokenOf(m.agent, m.on, changes),
    };
  } catch (e) {
    if (e instanceof SignalSettingsError) return fail(tr(`relay.signals_${e.code}`, { file: short(e.file) }));
    return fail((e instanceof Error ? e.message : String(e)).slice(0, 400));
  }
}
