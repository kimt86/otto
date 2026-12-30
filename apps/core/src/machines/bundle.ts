// 기기에 보낼 묶음 — 이 저장소의 지금 판에서 relay·지킴이가 실제로 부르는 파일만 모은다.
// 시작 파일에서 import 를 따라가므로 시험·자료·.git·data·.env·설치 도구는 들어올 길이 없다. 그래도 이름과 내용을 한 번 더 본다.
// @otto/shared 는 node_modules 안의 링크로 둔다: node 는 node_modules 안의 .ts 를 읽지 않지만 링크가 가리키는 자리는 읽는다.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";

export const REPO = path.resolve(import.meta.dirname, "../../../..");
const ENTRIES = ["apps/relay/src/main.ts", "apps/keeper/src/main.ts"];
const PACKAGES = ["apps/relay", "apps/keeper", "packages/shared"];

export interface Bundle {
  version: string;
  tgz: Buffer;
  sha256: string;
  files: string[];
}

/** 지킴이가 이 판에 들어 있어야 설치할 수 있다 */
export const canBundle = (repo = REPO): boolean => ENTRIES.every((f) => existsSync(path.join(repo, f)));

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\bimport\.meta\.resolve\(\s*|\brequire\(\s*)["']([^"'\n]+)["']/g;

interface Tree {
  /** 저장소 기준 경로 */
  sources: string[];
  /** 바깥 패키지 이름 → 저장소 안의 실제 폴더 */
  deps: Map<string, string>;
}

function walkImports(repo: string): Tree {
  const shared = JSON.parse(readFileSync(path.join(repo, "packages/shared/package.json"), "utf8")) as { exports: Record<string, string> };
  const sources = new Set<string>();
  const deps = new Map<string, string>();
  const todo = [...ENTRIES];
  while (todo.length) {
    const rel = todo.pop()!;
    if (sources.has(rel)) continue;
    const file = path.join(repo, rel);
    // 저장소 밖으로 나가는 링크는 따라가지 않는다
    if (!PACKAGES.some((p) => rel.startsWith(`${p}/src/`)) || !lstatSync(file).isFile()) throw new Error(`묶음에 넣을 수 없는 파일: ${rel}`); // i18n-ignore — 내부 불변식
    sources.add(rel);
    // 주석 속 예시 import 는 따라가지 않는다
    const text = readFileSync(file, "utf8").replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, "");
    for (const [, spec] of text.matchAll(IMPORT)) {
      const s = spec!;
      if (s.startsWith("node:")) continue;
      if (s.startsWith(".")) {
        const to = path.join(path.dirname(rel), s);
        if (existsSync(path.join(repo, to))) todo.push(to);
        else throw new Error(`없는 파일을 부름: ${rel} → ${s}`); // i18n-ignore — 내부 불변식
      } else if (s === "@otto/shared" || s.startsWith("@otto/shared/")) {
        const key = `.${s.slice("@otto/shared".length)}`;
        const to = shared.exports[key] ?? Object.entries(shared.exports).flatMap(([k, v]) => (k.endsWith("*") && key.startsWith(k.slice(0, -1)) ? [v.replace("*", key.slice(k.length - 1))] : []))[0];
        if (!to) throw new Error(`shared 에 없는 이름: ${s}`); // i18n-ignore — 내부 불변식
        todo.push(path.join("packages/shared", to));
      } else {
        const name = s.split("/").slice(0, s.startsWith("@") ? 2 : 1).join("/");
        const owner = PACKAGES.find((p) => rel.startsWith(`${p}/`))!;
        const dir = path.join(repo, owner, "node_modules", name);
        if (existsSync(path.join(dir, "package.json"))) deps.set(name, realpathSync(dir));
        else throw new Error(`설치되지 않은 의존성: ${name}`); // i18n-ignore — pnpm install 이 필요하다
      }
    }
  }
  return { sources: [...sources].sort(), deps };
}

const DEP_SKIP_DIR = new Set(["node_modules", "test", "tests", "__tests__", "docs", "typings", "scripts"]);
const DEP_KEEP = /(?:\.(?:js|mjs|cjs|json|node)|^(?:LICENSE|LICENCE)(?:\..*)?|^spawn-helper)$/i;
/** 이 이름은 어디에서 왔든 보내지 않는다 */
const NEVER = /(?:^|\/)(?:\.env(?:\..*)?|\.git|\.npmrc|\.netrc|data|id_[a-z0-9]+|[^/]+\.(?:pem|key|p12|pfx|sqlite|db|test\.ts|test-util\.ts))(?:\/|$)/i;

function depFiles(name: string, dir: string, platform: string): string[] {
  const native = name === "node-pty";
  // 맥은 미리 빌드된 것을, 리눅스는 그 기기에서 빌드할 원본을 보낸다
  const build = native && !platform.startsWith("darwin");
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (DEP_SKIP_DIR.has(e.name) || r === "build") continue;
        if (native && rel === "prebuilds" && e.name !== platform) continue;
        if (native && !build && ["src", "deps", "third_party"].includes(r)) continue;
        if (native && build && ["prebuilds", "third_party"].includes(r)) continue;
        walk(r);
      } else if (e.isFile() && (DEP_KEEP.test(e.name) || (name === "node-addon-api" && /\.(?:h|gyp|gypi)$/.test(e.name)) || (build && /(?:^src\/unix\/|\.gyp$|\.h$)/.test(r)))) {
        if (!/\.test\.js$/.test(e.name)) out.push(r);
      }
    }
  };
  walk("");
  return out.sort();
}

const SECRETS: [RegExp, string][] = [
  [/sk-ant-[A-Za-z0-9_-]{10,}/, "Anthropic"],
  [/GOCSPX-[A-Za-z0-9_-]{10,}/, "Google"],
  [/1\/\/0[A-Za-z0-9_-]{20,}/, "Google"],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}/, "GitHub"],
  [/\bAKIA[0-9A-Z]{16}\b/, "AWS"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{20}/, "private key"],
  [/^(?:CLAUDE_CODE_OAUTH_TOKEN|OTTO_RELAY_TOKEN)[ \t]*=[ \t]*[A-Za-z0-9_-]{16,}/m, "token"],
];
/** 걸리면 무엇이 어느 파일에 있는지(값은 내지 않는다) */
export function secretIn(files: ReadonlyMap<string, { data: Buffer }>): string | null {
  for (const [name, { data }] of files) {
    if (NEVER.test(name)) return name;
    if (/\.node$|spawn-helper$|\/MacOS\/otto-terminal$/.test(name)) continue;
    const text = data.toString("utf8");
    for (const [re, what] of SECRETS) if (re.test(text)) return `${name} (${what})`;
  }
  return null;
}

const hash = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");
const depVersion = (dir: string): string => (JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { version: string }).version;

/** 묶음 안에서 「OTTO 터미널」 앱이 놓이는 자리. 원격 맥의 설치 글이 여기서 ~/Applications 로 옮긴다 */
export const MAC_APP = "apps/keeper/mac-app";
/**
 * 이 맥에 깔린 「OTTO 터미널」 앱(맥의 허락이 붙는 신분)을 서명한 그대로 보낸다: 원격 맥에는 서명 신분도 컴파일러도 없을 수 있다.
 * 깔려 있지 않으면 비었다 — 그 기기의 허락은 node 에 붙는다.
 */
function macApp(): Map<string, { data: Buffer; mode: number }> {
  const out = new Map<string, { data: Buffer; mode: number }>();
  const app = process.env.OTTO_TERMINAL_APP ?? path.join(os.homedir(), "Applications", "OTTO 터미널.app"); // i18n-ignore — 앱 폴더 이름
  if (process.platform !== "darwin" || !app || !existsSync(path.join(app, "Contents/MacOS/otto-terminal"))) return out;
  const walk = (rel: string): void => {
    for (const e of readdirSync(path.join(app, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else if (e.isFile() && e.name !== ".DS_Store") out.set(`${MAC_APP}/${r}`, { data: readFileSync(path.join(app, r)), mode: r.startsWith("Contents/MacOS/") ? 0o755 : 0o644 });
    }
  };
  walk("Contents");
  return out;
}
/** 지금 만들면 앱이 들어가는가 */
export const hasMacApp = (): boolean => macApp().size > 0;

function versionOf(repo: string, t: Tree): string {
  const h = createHash("sha256");
  for (const f of [...t.sources, ...PACKAGES.map((p) => `${p}/package.json`)]) h.update(`${f}\0`).update(readFileSync(path.join(repo, f))).update("\0");
  for (const [n, d] of [...t.deps].sort()) h.update(`${n}@${depVersion(d)}\0`);
  for (const [n, f] of macApp()) h.update(`${n}\0`).update(f.data);
  return h.digest("hex").slice(0, 12);
}
/** 지금 저장소로 만들면 될 판 이름. 내용에서 뽑으므로 손으로 올리지 않는다. 기기 종류와 상관없다 */
export const bundleVersion = (repo = REPO): string => versionOf(repo, walkImports(repo));

/** platform: darwin-arm64 · darwin-x64 · linux-x64 … (node 의 이름) */
export function buildBundle(platform: string, repo = REPO): Bundle {
  const t = walkImports(repo);
  const version = versionOf(repo, t);
  const files = new Map<string, { data: Buffer; mode: number }>();
  const add = (name: string, data: Buffer, mode = 0o644) => void files.set(name, { data, mode });
  for (const f of t.sources) add(f, readFileSync(path.join(repo, f)));
  for (const p of PACKAGES) {
    const j = JSON.parse(readFileSync(path.join(repo, p, "package.json"), "utf8")) as Record<string, unknown>;
    // relay 는 제 package.json 의 판을 hello 에 싣는다. core 가 올린 판이 붙었는지 이것으로 안다
    const v = p === "apps/relay" ? `0.0.0+${version}` : j.version;
    add(`${p}/package.json`, Buffer.from(`${JSON.stringify({ name: j.name, version: v, type: "module", ...(j.exports ? { exports: j.exports } : {}) }, null, 2)}\n`));
  }
  const pty = t.deps.get("node-pty");
  if (pty && !platform.startsWith("darwin")) t.deps.set("node-addon-api", realpathSync(path.join(pty, "../node-addon-api")));
  for (const [name, dir] of t.deps)
    for (const f of depFiles(name, dir, platform)) add(`node_modules/${name}/${f}`, readFileSync(path.join(dir, f)), /\.node$|(?:^|\/)spawn-helper$/.test(f) ? 0o755 : 0o644);
  if (platform.startsWith("darwin")) for (const [n, f] of macApp()) add(n, f.data, f.mode);
  const bad = secretIn(files);
  if (bad) throw new Error(`묶음에 비밀이나 보내지 않을 파일이 있음: ${bad}`); // i18n-ignore — 기록용
  const list = Object.fromEntries([...files].map(([n, f]) => [n, hash(f.data)]));
  add("bundle.json", Buffer.from(JSON.stringify({ version, platform, files: list })));
  const tgz = gzipSync(tar(files, [["node_modules/@otto/shared", "../../packages/shared"]]), { level: 9 });
  return { version, tgz, sha256: hash(tgz), files: [...files.keys()] };
}

/** ustar. 시각과 주인을 적지 않아 같은 파일이면 같은 묶음이 된다 */
export function tar(files: ReadonlyMap<string, { data: Buffer; mode: number }>, links: readonly [string, string][] = []): Buffer {
  const out: Buffer[] = [];
  const head = (name: string, size: number, mode: number, type: "0" | "2", to = "") => {
    let prefix = "";
    let base = name;
    if (Buffer.byteLength(base) > 100) {
      const cut = name.indexOf("/", Buffer.byteLength(name) - 101);
      prefix = name.slice(0, cut);
      base = name.slice(cut + 1);
      if (cut < 0 || Buffer.byteLength(prefix) > 155) throw new Error(`이름이 너무 김: ${name}`); // i18n-ignore — 내부 불변식
    }
    const h = Buffer.alloc(512);
    const oct = (n: number, len: number) => n.toString(8).padStart(len - 1, "0");
    h.write(base, 0);
    h.write(oct(mode, 8), 100);
    h.write(oct(0, 8), 108);
    h.write(oct(0, 8), 116);
    h.write(oct(size, 12), 124);
    h.write(oct(0, 12), 136);
    h.write("        ", 148);
    h.write(type, 156);
    h.write(to, 157);
    h.write("ustar\0", 257);
    h.write("00", 263);
    h.write(prefix, 345);
    h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0")}\0 `, 148);
    out.push(h);
  };
  for (const [name, f] of files) {
    head(name, f.data.length, f.mode, "0");
    out.push(f.data, Buffer.alloc((512 - (f.data.length % 512)) % 512));
  }
  for (const [name, to] of links) head(name, 0, 0o755, "2", to);
  out.push(Buffer.alloc(1024));
  return Buffer.concat(out);
}
