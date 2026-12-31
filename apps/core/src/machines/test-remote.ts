// 시험용 기기 — 임시 HOME 과 가짜 launchctl 로 감싼 시험 sshd. 이 맥의 HOME·launchd 는 건드리지 않는다.
// HOME 은 짧아야 한다: 지킴이의 소켓 경로가 103바이트를 넘으면 뜨지 못한다. 그래서 /tmp 를 쓴다.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, constants, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AGENTS } from "@otto/shared/agents";
import { REPO } from "./bundle.ts";
import { freePort, releasePort, SshLab } from "./test-sshd.ts";

/** 가짜 launchctl: 올리면 plist 의 것을 한 번 띄우고(부른 것을 calls 에 적는다), 내리면 그 프로세스 하나만 끈다. 다시 띄우기·간격은 흉내 내지 않는다 */
const FAKE = `#!${process.execPath}
const fs=require("fs"),path=require("path"),cp=require("child_process");
const dir=path.join(path.dirname(process.argv[1]),"jobs");fs.mkdirSync(dir,{recursive:true});
const [cmd,a,b]=process.argv.slice(2);fs.appendFileSync(path.join(dir,"calls"),[cmd,a,b].filter(Boolean).join(" ")+"\\n");
const f=(l)=>path.join(dir,l+".pid");const label=(t)=>(t||"").split("/")[2];
const alive=(p)=>{try{process.kill(p,0);return true}catch{return false}};
if(cmd==="print"){if(!label(a))process.exit(fs.existsSync(path.join(dir,"no-gui"))?113:0);process.exit(fs.existsSync(f(label(a)))?0:113)}
if(cmd==="bootout"){const l=label(a);if(!fs.existsSync(f(l)))process.exit(3);const p=+fs.readFileSync(f(l),"utf8");try{process.kill(p,"SIGTERM")}catch{}
for(let i=0;i<100&&alive(p);i++)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50);if(alive(p))process.kill(p,"SIGKILL");fs.rmSync(f(l));process.exit(0)}
if(cmd==="bootstrap"){const j=JSON.parse(cp.execFileSync("/usr/bin/plutil",["-convert","json","-o","-",b],{encoding:"utf8"}));
if(fs.existsSync(f(j.Label)))process.exit(5);const o=fs.openSync(j.StandardOutPath,"a");
const c=cp.spawn(j.ProgramArguments[0],j.ProgramArguments.slice(1),{detached:true,stdio:["ignore",o,o],env:{HOME:process.env.HOME,PATH:"/usr/bin:/bin",USER:process.env.USER}});
fs.writeFileSync(f(j.Label),String(c.pid));c.unref();process.exit(0)}
process.exit(64);
`;

export class RemoteBox {
  readonly lab = new SshLab();
  readonly home = realpathSync(mkdtempSync("/tmp/ob-"));
  readonly bin = path.join(this.lab.dir, "bin");
  /** brew 처럼 놓은 node: bin/node → Cellar/node/<판>/bin/node. 이 맥의 brew 는 건드리지 않는다 */
  readonly brew = path.join(this.lab.dir, "brew");
  readonly node = path.join(this.brew, "bin/node");
  private keg = "";
  port = 0;

  /** brew upgrade node 와 같은 일: 새 판을 놓고, 링크를 돌리고, 옛 판을 지운다. OTTO_TEST_NEXT_NODE 로 다른 판의 node 를 줄 수 있다 */
  brewNode(version: string, from = process.execPath): void {
    const keg = path.join(this.brew, "Cellar/node", version);
    const real = realpathSync(from);
    const lib = path.join(path.dirname(real), "../lib");
    const clone = (a: string, b: string): void => void (mkdirSync(path.dirname(b), { recursive: true }), cpSync(a, b, { mode: constants.COPYFILE_FICLONE }));
    clone(real, path.join(keg, "bin/node"));
    for (const f of existsSync(lib) ? readdirSync(lib).filter((n) => /^libnode\..*dylib$/.test(n)) : []) clone(path.join(lib, f), path.join(keg, "lib", f));
    mkdirSync(path.dirname(this.node), { recursive: true });
    if (this.keg) unlinkSync(this.node);
    symlinkSync(path.relative(path.dirname(this.node), path.join(keg, "bin/node")), this.node);
    if (this.keg) rmSync(this.keg, { recursive: true });
    this.keg = keg;
  }
  /** launchd 가 그 작업을 다시 띄운 것처럼 */
  relaunch(what: "relay" | "keeper"): void {
    const env = { HOME: this.home, PATH: `${this.bin}:/usr/bin:/bin` };
    const label = `com.akadia.otto-remote-${what}`;
    for (const a of [["bootout", `gui/0/${label}`], ["bootstrap", "gui/0", this.h(`Library/LaunchAgents/${label}.plist`)]]) spawnSync(process.execPath, [path.join(this.bin, "launchctl"), ...a], { env });
  }

  async start(): Promise<void> {
    this.brewNode("1.0.0");
    mkdirSync(this.bin);
    writeFileSync(path.join(this.bin, "launchctl"), FAKE, { mode: 0o755 });
    const wrap = this.lab.p("wrap.sh");
    writeFileSync(wrap, `#!/bin/sh\nexport HOME='${this.home}' PATH='${this.bin}:/usr/bin:/bin:/usr/sbin:/sbin' SHELL=/bin/sh OTTO_SETUP_FAKE_SUPERVISOR=1\ncd "$HOME"\nexec /bin/sh -c "$SSH_ORIGINAL_COMMAND"\n`, { mode: 0o755 });
    // 로그인 셸이 이 node 를 찾게. relay 는 깔린 CLI 를 불러 판을 묻는데, 진짜를 부르면 이 HOME 에 제 파일을 만든다 — 아무것도 안 하는 것을 앞에 둔다
    const none = path.join(this.lab.dir, "clis");
    mkdirSync(none);
    for (const b of ["npm", ...AGENTS.flatMap((a) => a.bins)]) writeFileSync(path.join(none, b), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    writeFileSync(path.join(this.home, ".profile"), `PATH="${none}:${path.dirname(this.node)}:$PATH"\n`);
    this.port = await freePort(true);
    await this.lab.start(this.port, undefined, `ForceCommand ${wrap}`);
  }
  h(p: string): string {
    return path.join(this.home, p);
  }
  calls(): string[] {
    const f = path.join(this.bin, "jobs/calls");
    return existsSync(f) ? readFileSync(f, "utf8").trim().split("\n") : [];
  }
  setNoGui(on: boolean): void {
    const f = path.join(this.bin, "jobs/no-gui");
    mkdirSync(path.dirname(f), { recursive: true });
    if (on) writeFileSync(f, "");
    else rmSync(f, { force: true });
  }
  /** 이 HOME 의 모든 것: 경로 → 권한과 내용 */
  tree(): Record<string, string> {
    const out: Record<string, string> = {};
    const walk = (rel: string): void => {
      for (const n of readdirSync(path.join(this.home, rel))) {
        const r = path.join(rel, n);
        const st = lstatSync(this.h(r));
        const mode = (st.mode & 0o777).toString(8);
        if (st.isDirectory()) {
          out[r] = `dir ${mode}`;
          walk(r);
        } else out[r] = st.isSymbolicLink() ? `link ${readlinkSync(this.h(r))}` : st.isFile() ? `${mode} ${createHash("sha256").update(readFileSync(this.h(r))).digest("hex")}` : "other";
      }
    };
    walk("");
    return out;
  }
  /** 남은 지킴이와 가짜 감독이 띄운 것을 끈다 */
  async close(): Promise<void> {
    const main = this.h(".otto-remote/current/apps/keeper/src/main.ts");
    const env = { HOME: this.home, PATH: `${this.bin}:/usr/bin:/bin` };
    if (existsSync(main)) spawnSync(process.execPath, [main, "shutdown", "--force"], { env });
    for (const l of ["relay", "keeper"]) spawnSync(process.execPath, [path.join(this.bin, "launchctl"), "bootout", `gui/0/com.akadia.otto-remote-${l}`], { env });
    await this.lab.close();
    releasePort(this.port);
    rmSync(this.home, { recursive: true, force: true });
  }
}

/** 묶음을 만들 저장소의 복사본 — 판을 바꿔 보거나 망가뜨려 본다 */
export function copyRepo(dir: string): string {
  chmodSync(dir, 0o700);
  for (const p of ["apps/relay", "apps/keeper", "packages/shared"]) {
    mkdirSync(path.join(dir, p), { recursive: true });
    for (const f of ["src", "package.json"]) cpSync(path.join(REPO, p, f), path.join(dir, p, f), { recursive: true });
    symlinkSync(realpathSync(path.join(REPO, p, "node_modules")), path.join(dir, p, "node_modules"));
  }
  return dir;
}
