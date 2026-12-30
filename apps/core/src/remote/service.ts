// 원격 접속(O-115): 내 테일넷의 맥 목록·화면 호스트가 떠 있는지·ssh 명령. 화면 영상과 입력은 core 를 거치지 않는다 —
// 브라우저가 그 맥의 화면 호스트(TailRemote 를 고친 판, tcp 7443)에 테일스케일로 바로 붙고, 누구인지는 테일스케일이 가린다.
// core 가 하는 일: tailscale status 읽기, 7443 이 답하는지 묻기, 셸 표에 실을 ssh 명령 만들기.
import { execFile } from "node:child_process";
import os from "node:os";

export const SCREEN_PORT = 7443;
export const REMOTE_USERS_KEY = "remote.sshUsers";
const STALE_MS = 10_000;
const PROBE_MS = 2_500;

export type TailscaleRun = () => Promise<unknown>;
export type ScreenProbe = (url: string) => Promise<boolean>;

export interface RemoteMachine {
  /** 테일넷 이름의 첫 조각(주소·표에 쓴다) */
  id: string;
  name: string;
  /** OTTO 가 도는 이 맥 */
  self: boolean;
  online: boolean;
  /** 화면 호스트가 답하는가. 꺼진 맥은 묻지 않는다(false) */
  screen: boolean;
  /** 화면 주소(테일넷 안에서만 열린다). OTTO_TAILNET 이 없으면 null — 틀에 끼울 수 없다 */
  screenUrl: string | null;
  sshUser: string;
  /** 「기기」에 넣은 맥이면 그 id — 터미널과 계정은 그 기록을 따른다(O-120) */
  machineId?: string | null;
  /** 「기기」에서 지문 확인 등을 기다려 터미널을 열 수 없음 */
  blocked?: boolean;
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const TAILNET = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net$/;
/** ssh 에 넘기는 이름. `-` 로 시작하면 옵션이 되므로 막는다 */
export const SSH_USER = /^[A-Za-z_][A-Za-z0-9._-]{0,63}$/;

export const validTailnet = (s: string | undefined): string | null => (s && TAILNET.test(s) ? s : null);
/** 앱 CSP frame-src 에 더할 출처 */
export const screenFrameSource = (tailnet: string | null): string[] => (tailnet ? [`https://*.${tailnet}:${SCREEN_PORT}`] : []);

interface Node {
  DNSName?: unknown;
  HostName?: unknown;
  OS?: unknown;
  Online?: unknown;
  UserID?: unknown;
}

/** tailscale status --json → 내 맥만(이 맥 먼저, 그다음 켜진 것·이름 순). 남이 나눠 준 기기·다른 사용자 것은 뺀다 */
export function parseMachines(status: unknown, tailnet: string | null): { id: string; name: string; dns: string; self: boolean; online: boolean }[] {
  const s = status as { Self?: Node; Peer?: Record<string, Node> | null } | null;
  if (!s?.Self) return [];
  const mine = s.Self.UserID;
  const rows: [Node, boolean][] = [[s.Self, true], ...Object.values(s.Peer ?? {}).map((n): [Node, boolean] => [n, false])];
  const out = [];
  for (const [n, self] of rows) {
    if (n.OS !== "macOS" || n.UserID !== mine || typeof n.DNSName !== "string") continue;
    const dns = n.DNSName.replace(/\.$/, "").toLowerCase();
    const id = dns.split(".")[0] ?? "";
    if (!LABEL.test(id) || !TAILNET.test(dns.slice(id.length + 1))) continue;
    if (tailnet && dns !== `${id}.${tailnet}`) continue;
    out.push({ id, name: typeof n.HostName === "string" && n.HostName && n.HostName !== "localhost" ? n.HostName : id, dns, self, online: self || n.Online === true });
  }
  return out.sort((a, b) => Number(b.self) - Number(a.self) || Number(b.online) - Number(a.online) || a.id.localeCompare(b.id));
}

/** 셸에 칠 한 줄. zsh 자리를 ssh 가 대신하므로 접속이 끝나면 셸도 끝난다(이 맥의 셸로 떨어지지 않는다) */
export const sshCommand = (user: string, dns: string): string => {
  if (!SSH_USER.test(user) || !/^[a-z0-9.-]+$/.test(dns) || dns.startsWith("-")) throw new Error("ssh 대상이 올바르지 않음"); // i18n-ignore — 내부 불변식
  return `exec ssh -o ServerAliveInterval=15 -o ServerAliveCountMax=4 -- ${user}@${dns}`;
};

export const tailscaleCli =
  (bin: string): TailscaleRun =>
  () =>
    new Promise((resolve, reject) => {
      execFile(bin, ["status", "--json"], { timeout: 5_000, maxBuffer: 4 * 1024 * 1024 }, (e, out) => {
        if (e) return reject(e);
        try {
          resolve(JSON.parse(out));
        } catch (err) {
          reject(err);
        }
      });
    });

export const probeScreen: ScreenProbe = async (url) => {
  try {
    const r = await fetch(`${url}/api/device`, { signal: AbortSignal.timeout(PROBE_MS), redirect: "error" });
    return r.ok && ((await r.json()) as { service?: unknown }).service === "tailremote";
  } catch {
    return false;
  }
};

export class RemoteService {
  private readonly run: TailscaleRun | null;
  private readonly probe: ScreenProbe;
  private readonly tailnet: string | null;
  private readonly load: () => string | null;
  private readonly save: (v: string) => void;
  private readonly now: () => number;
  private readonly defaultUser: string;
  private cache: { at: number; rows: ReturnType<typeof parseMachines> } | null = null;

  constructor(o: { run: TailscaleRun | null; tailnet: string | null; load: () => string | null; save: (v: string) => void; probe?: ScreenProbe; now?: () => number; defaultUser?: string }) {
    this.run = o.run;
    this.tailnet = o.tailnet;
    this.load = o.load;
    this.save = o.save;
    this.probe = o.probe ?? probeScreen;
    this.now = o.now ?? Date.now;
    this.defaultUser = o.defaultUser ?? os.userInfo().username;
  }

  private async rows() {
    if (!this.run) return [];
    if (this.cache && this.now() - this.cache.at < STALE_MS) return this.cache.rows;
    const rows = parseMachines(await this.run(), this.tailnet);
    this.cache = { at: this.now(), rows };
    return rows;
  }

  private users(): Record<string, string> {
    try {
      const v = JSON.parse(this.load() ?? "{}") as Record<string, unknown>;
      return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string" && SSH_USER.test(e[1])));
    } catch {
      return {};
    }
  }

  /** 내 테일넷의 맥과 전에 적어 둔 ssh 사용자 이름 — 「기기」(machines/)가 함께 쓴다 */
  async macs(): Promise<{ id: string; name: string; dns: string; self: boolean; online: boolean; user: string }[]> {
    const users = this.users();
    return (await this.rows()).map((r) => ({ ...r, user: users[r.id] ?? this.defaultUser }));
  }

  async machines(): Promise<RemoteMachine[]> {
    const users = this.users();
    return Promise.all(
      (await this.rows()).map(async ({ dns, ...m }) => {
        const url = this.tailnet ? `https://${dns}:${SCREEN_PORT}` : null;
        return { ...m, screen: url !== null && m.online && (await this.probe(url)), screenUrl: url, sshUser: users[m.id] ?? this.defaultUser };
      }),
    );
  }

  /** 이 맥이면 command null(그냥 셸). 모르는 맥이면 undefined */
  async ssh(id: string): Promise<{ command: string | null } | undefined> {
    const m = (await this.rows()).find((r) => r.id === id);
    if (!m) return undefined;
    return { command: m.self ? null : sshCommand(this.users()[id] ?? this.defaultUser, m.dns) };
  }

  async setUser(id: string, user: string): Promise<boolean> {
    if (!SSH_USER.test(user) || !(await this.rows()).some((r) => r.id === id)) return false;
    this.save(JSON.stringify({ ...this.users(), [id]: user }));
    return true;
  }
}
