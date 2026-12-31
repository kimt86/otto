// git 원격 주소 다듬기 — 기기가 달라도 같은 저장소인지 견주려고 「호스트/소유자/저장소」만 남긴다(소문자).
//   ssh(git@호스트:소유자/저장소.git, ssh://…)와 https 는 같은 값이 된다. 계정·토큰·포트·쿼리·끝의 .git 은 뺀다 — 이 값은 relay 밖으로 나가므로 비밀이 섞이면 안 된다.
//   로컬 경로·file:// 과 점 없는 호스트(~/.ssh/config 의 별칭 — 기기마다 뜻이 다르다)는 견줄 수 없어 null.
//   relay(보내기 전)와 core(이 맥의 폴더)가 함께 쓴다. 순수 함수만 둔다.

export const GIT_REMOTE_MAX = 300;

/** 다듬은 원격 주소의 꼴(호스트/…/저장소). 계정(@)·쿼리(?)·조각(#)이 들어갈 수 없다 */
export const GIT_REMOTE_PATTERN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s/@?#:]+){2,}$/;

const URL_PROTOCOLS = new Set(["ssh:", "git+ssh:", "ssh+git:", "git:", "http:", "https:"]);
/** 443 포트로 돌려 받는 ssh 호스트 → 원래 호스트 */
const HOST_ALIAS: Record<string, string> = { "ssh.github.com": "github.com", "altssh.gitlab.com": "gitlab.com", "altssh.bitbucket.org": "bitbucket.org", "www.github.com": "github.com" };

export function normalizeGitRemote(raw: string | null | undefined): string | null {
  const url = raw?.trim();
  if (!url || url.length > 2000) return null;
  let host: string;
  let rest: string;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    if (!URL_PROTOCOLS.has(u.protocol)) return null;
    host = u.hostname;
    rest = u.pathname;
  } else {
    // scp 모양: [계정@]호스트:경로
    const m = /^(?:[^@/\s]+@)?([^@:/\s]+):([^\s]+)$/.exec(url);
    if (!m) return null;
    host = m[1]!;
    rest = m[2]!.replace(/[?#].*$/, "");
  }
  host = host.toLowerCase().replace(/\.$/, "");
  host = HOST_ALIAS[host] ?? host;
  const parts = rest.toLowerCase().split("/").filter(Boolean);
  const last = parts.pop()?.replace(/\.git$/, "");
  if (!last || !parts.length) return null;
  const out = [host, ...parts, last].join("/");
  return out.length <= GIT_REMOTE_MAX && !/\/\.{1,2}(?:\/|$)/.test(out) && GIT_REMOTE_PATTERN.test(out) ? out : null;
}

/** .git/config 글 → 다듬은 원격 주소. origin 을 쓰고, origin 이 없으면 원격이 하나뿐일 때만 그것(여럿이면 어느 것이 제 것인지 몰라 null) */
export function remoteFromGitConfig(text: string): string | null {
  const urls = new Map<string, string>();
  let name: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (l.startsWith("[")) {
      name = /^\[remote\s+"((?:[^"\\]|\\.)*)"\]/i.exec(l)?.[1] ?? null;
      continue;
    }
    if (name === null) continue;
    const m = /^url\s*=\s*(.*)$/i.exec(l);
    if (m && !urls.has(name)) urls.set(name, m[1]!.replace(/\s+[#;].*$/, "").trim().replace(/^"(.*)"$/, "$1"));
  }
  const url = urls.get("origin") ?? (urls.size === 1 ? [...urls.values()][0] : undefined);
  return normalizeGitRemote(url);
}
