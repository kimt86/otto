// 기기 기록(kv machines.v1)과 값 검사 — docs/ref/own-terminal.md §4.
// 여기서 통과한 값만 ssh 설정 파일·argv·셸 한 줄에 들어간다. 그래서 규칙이 좁다:
// `-` 로 시작하는 값, 따옴표·빈칸(열쇠 경로의 빈칸만 예외)·`%`·`$`·역슬래시·제어 글자는 모두 거절한다.
import { randomBytes } from "node:crypto";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { MACHINE_ID, type MachineAuth, type MachineField, type MachineInput } from "@otto/shared/machines";
import { z } from "zod";

export const MACHINES_KEY = "machines.v1";
/** 읽지 못한 기록을 덮어쓰기 전에 옮겨 두는 자리 */
export const MACHINES_BAD_KEY = "machines.v1.bad";
export const MAX_MACHINES = 200;
/** 경유는 이만큼까지 잇는다 */
export const MAX_JUMPS = 4;

const HOSTNAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,251}[A-Za-z0-9])?$/;
const USER = /^[A-Za-z_][A-Za-z0-9._-]{0,63}$/;
const ALIAS = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
/** 설정 파일의 "…" 안에 그대로 넣는 경로 */
const KEY_PATH = /^(?:~\/|\/)[^"'`%$\\*?\p{C}]{1,500}$/u;
// eslint 없이도 눈에 안 보이는 글자(제어·방향 바꿈)를 이름에서 뺀다
const HIDDEN = /[\p{C}\u2028\u2029]/gu;

export const validAddress = (s: string): boolean => net.isIP(s) !== 0 ? !s.includes("%") : HOSTNAME.test(s) && !s.includes("..");
export const validUser = (s: string): boolean => USER.test(s);
export const validAlias = (s: string): boolean => ALIAS.test(s);
export const validKeyPath = (s: string): boolean => KEY_PATH.test(s) && !s.split("/").includes("..");
export const validPort = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 65535;
export const cleanLabel = (s: string, max: number): string => [...s.replace(HIDDEN, "").replace(/\s+/g, " ").trim()].slice(0, max).join("");

export const expandHome = (p: string, home = os.homedir()): string => (p.startsWith("~/") ? path.join(home, p.slice(2)) : p);
export const shortHome = (p: string, home = os.homedir()): string => (p.startsWith(`${home}/`) ? `~/${p.slice(home.length + 1)}` : p);

const Auth = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("key"), path: z.string().refine(validKeyPath) }),
  z.object({ kind: z.literal("agent") }),
  z.object({ kind: z.literal("config"), alias: z.string().refine(validAlias) }),
]);
const HostKeyRow = z.object({ type: z.string().regex(/^[a-z0-9@.-]{3,80}$/), key: z.string().regex(/^[A-Za-z0-9+/]{20,4000}={0,2}$/) });
export type HostKeyLine = z.infer<typeof HostKeyRow>;
const Installed = z.looseObject({ host: z.string().min(1).max(100), version: z.string().max(100), machineId: z.string().min(16).max(64), port: z.number().refine(validPort), at: z.number() });

export const MachineRow = z.object({
  id: z.string().regex(MACHINE_ID),
  name: z.string().min(1).max(200),
  address: z.string().refine(validAddress),
  port: z.number().refine(validPort),
  // config 는 계정이 ssh 설정에 있어 비어 있을 수 있다
  user: z.string().refine((s) => s === "" || validUser(s)),
  auth: Auth,
  group: z.string().max(200),
  jump: z.string().regex(MACHINE_ID).nullable(),
  hostKey: z.object({ keys: z.array(HostKeyRow).min(1).max(12), at: z.number() }).nullable(),
  installed: Installed.nullable(),
});
export type Machine = z.infer<typeof MachineRow>;

/** 기록 읽기. 틀린 줄은 버리고 몇 개인지 알린다(부르는 쪽이 원본을 옮겨 둔다) */
export function parseMachinesKv(raw: string | null | undefined): { machines: Machine[]; bad: number } {
  if (!raw) return { machines: [], bad: 0 };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { machines: [], bad: 1 };
  }
  const rows = (v as { machines?: unknown } | null)?.machines;
  if (!Array.isArray(rows)) return { machines: [], bad: 1 };
  const out: Machine[] = [];
  let bad = 0;
  for (const r of rows) {
    const p = MachineRow.safeParse(r);
    if (p.success && !out.some((m) => m.id === p.data.id)) out.push(p.data);
    else bad++;
  }
  return { machines: out, bad };
}

export const newMachineId = (): string => {
  const A = "abcdefghijklmnopqrstuvwxyz0123456789";
  // 36 은 256 을 나누지 못하므로 252 넘는 바이트는 버린다
  let s = "";
  while (s.length < 10) for (const b of randomBytes(16)) if (b < 252 && s.length < 10) s += A[b % 36];
  return `m_${s}`;
};

/** 설치할 때 기기마다 새로 만드는 id(relay hello 의 machineId) */
export const newInstallId = (): string => randomBytes(18).toString("base64url");

export type InputResult = { ok: true; value: MachineInput } | { ok: false; field: MachineField };

/** 브라우저가 보낸 값 → 검사한 값. 첫 번째로 틀린 칸을 알린다 */
export function parseInput(body: unknown): InputResult {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const no = (field: MachineField): InputResult => ({ ok: false, field });
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const a = Auth.safeParse(b.auth);
  const kind = (b.auth as { kind?: unknown } | null | undefined)?.kind;
  if (!a.success) return no(kind === "config" ? "alias" : "key");
  const auth: MachineAuth = a.data;
  const address = text(b.address).replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");
  if (!validAddress(address)) return no("address");
  if (!validPort(b.port)) return no("port");
  const user = text(b.user);
  if (!(validUser(user) || (auth.kind === "config" && user === ""))) return no("user");
  if (b.jump !== null && b.jump !== undefined && !(typeof b.jump === "string" && MACHINE_ID.test(b.jump))) return no("jump");
  const jump = typeof b.jump === "string" ? b.jump : null;
  // ssh 설정의 경유는 그 설정(ProxyJump)이 맡는다
  if (jump && auth.kind === "config") return no("jump");
  const name = cleanLabel(text(b.name), 60) || cleanLabel(address, 60);
  return { ok: true, value: { name, address: address.toLowerCase(), port: b.port, user, auth, group: cleanLabel(text(b.group), 40), jump } };
}

/** 경유 차례(가까운 것부터). 없는 기기·돌고 도는 것·너무 긴 것·ssh 설정 기기면 null */
export function jumpChain(id: string, jump: string | null, all: readonly Machine[]): Machine[] | null {
  const out: Machine[] = [];
  for (let at = jump; at; ) {
    const m = all.find((x) => x.id === at);
    // ssh 설정으로 들어가는 기기는 OTTO 의 설정 파일에 없어 경유로 쓸 수 없다
    if (!m || m.id === id || out.includes(m) || out.length >= MAX_JUMPS || m.auth.kind === "config") return null;
    out.push(m);
    at = m.jump;
  }
  return out;
}

/** 같은 곳으로 들어가는 기기인가(두 번 넣지 않게) */
export function sameDoor(a: Pick<MachineInput, "address" | "port" | "user" | "auth" | "jump">, b: Pick<MachineInput, "address" | "port" | "user" | "auth" | "jump">): boolean {
  if (a.auth.kind === "config" && b.auth.kind === "config" && a.auth.alias === b.auth.alias) return true;
  return a.address.toLowerCase() === b.address.toLowerCase() && a.port === b.port && a.user === b.user && a.jump === b.jump;
}
