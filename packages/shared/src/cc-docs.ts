// Claude Code 세션 레포의 문서 탭(3차 D, 2026-10-26): 문서 범위·형식·상한과 순수 규칙을 한 곳에 둔다.
// relay(apps/relay/src/docs.ts)가 장비에서 목록·읽기·원본을 만들 때, core 가 경로를 먼저 걸러 낼 때, web 이 문서를 그리고 내려받기 버튼을 정할 때 같은 규칙을 쓴다.
//
// 규칙: research/2026-10-26-cc-진행표시/원문-지시문.md 6절, 계획.md 「3차 D」.
//   - 경로 모양(먼저): 레포 뿌리 기준 상대 경로만. `..`·`.`·절대 경로·빈 조각·`\`·NUL 은 받지 않는다. 점으로 시작하는 이름은 어디서든 뺀다.
//     범위는 맨 위 문서 5개, worklog/<이름>.md(또는 pdf·그림), research/<폴더>/ 아래 3단계까지.
//   - 실제 경로 재검사(그다음, relay): 링크를 따라간 실제 경로도 레포 안·`.git` 밖·문서 범위 안이어야 하고, 원본은 확장자가 같아야 한다.
//   - 원본 형식은 확장자로만: pdf·그림 4가지·글 확장자. svg·html 은 받지 않는다.
// 파일 탭(2026-10-28 사용자 「프로젝트 경로의 모든 파일」): 문서 범위 밖도 레포 안이면 폴더마다 목록(docs.dir)·읽기·원본을 준다(filePathShape).
//   문서 범위 규칙(docPathShape)은 문서 목록(상태·노트·worklog·research)에만 쓴다. `.git` 안과 비밀 파일 이름(isSecretName)은 어디서든 막는다.
// 이 파일은 zod 를 쓰지 않는다(web 번들에 zod 가 들어가 CSP 위반을 남기지 않게 — cc-commands.ts 와 같다). 메시지 검사 스키마는 relay.ts.

/** 맨 위 문서(목록 순서 = 이 순서) */
export const DOC_TOP = ["CLAUDE.md", "CURRENT.md", "NOTES.md", "HANDOFF.md", "README.md"] as const;
export type DocKind = "rule" | "state" | "notes" | "other" | "worklog" | "research";
export const DOC_KINDS: readonly DocKind[] = ["rule", "state", "notes", "other", "worklog", "research"];

/** worklog 파일 수(최신이 위) */
export const DOC_MAX_WORKLOG = 500;
/** worklog 폴더에서 훑는 항목 */
export const DOC_MAX_WORKLOG_SCAN = 3000;
/** research 폴더 수(최근 것부터) */
export const DOC_MAX_RESEARCH_DIRS = 30;
/** research 폴더 하나의 파일 수(얕은 것·이름 순) */
export const DOC_MAX_RESEARCH_FILES = 100;
/** research 폴더 하나에서 훑는 항목 */
export const DOC_MAX_RESEARCH_SCAN = 2000;
/** research 폴더 하나에서 글인지 열어 보는 파일 */
export const DOC_MAX_RESEARCH_PEEK = 200;
/** research/<폴더>/ 아래 단계(research/F/a/b/c.md 가 3단계) */
export const DOC_RESEARCH_DEPTH = 3;
/** 읽기(글) 상한 — 넘으면 앞부분만 주고 truncated */
export const DOC_READ_MAX = 256 * 1024;
/** 원본 받기 파일 하나 상한 */
export const DOC_RAW_MAX = 20 * 1024 * 1024;
/** 원본 받기 조각(relay→core 메시지 하나) */
export const DOC_RAW_CHUNK = 2 * 1024 * 1024;
/** 목록 만들 때 제목·요약을 보려고 여는 앞부분 */
export const DOC_PEEK_BYTES = 64 * 1024;
export const DOC_TITLE_MAX = 200;
export const DOC_SUMMARY_MAX = 200;
export const DOC_PATH_MAX = 1000;
/** 폴더 하나의 목록 항목 수(넘으면 앞부분 + truncated) */
export const FILE_DIR_MAX = 1000;
/** 폴더 하나에서 훑는 항목 */
export const FILE_DIR_SCAN = 5000;
export const FILE_NAME_MAX = 255;

/** 폴더 목록 한 줄(파일 탭 「모든 파일」) */
export interface DirEntry {
  name: string;
  dir: boolean;
  /** 파일 크기(폴더는 0) */
  size: number;
  /** ISO 시각 */
  mtime: string;
}
/** 목록 전체 항목 수 상한(맨 위 5 + worklog 500 + research 30×100) */
export const DOC_MAX_ITEMS = DOC_TOP.length + DOC_MAX_WORKLOG + DOC_MAX_RESEARCH_DIRS * DOC_MAX_RESEARCH_FILES;

/** 목록 한 줄(계약) */
export interface DocItem {
  /** 레포 뿌리 기준 상대 경로(`/` 로 이음) */
  path: string;
  kind: DocKind;
  size: number;
  /** ISO 시각 */
  mtime: string;
  /** 이름의 날짜(YYYY-MM-DD). research 파일은 자기 이름에 없으면 폴더 이름의 날짜 */
  date: string | null;
  /** 첫 `#` 머리글(200자) */
  title: string | null;
  /** worklog 의 「한 줄 답」 첫 문단(200자) */
  summary: string | null;
  mime: string;
  /** 글이 아님(그림·PDF·이진) */
  binary: boolean;
}

export type DocReadStatus = "ok" | "missing" | "denied";

const IMAGE_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
};
/** 소리·영상(재생기로 보는 것) */
const AUDIO_EXT: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", aac: "audio/aac", flac: "audio/flac", opus: "audio/ogg" };
const VIDEO_EXT: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
/** 글 확장자 → 형식(원본 받기·목록 mime). 글은 모두 charset=utf-8 */
const TEXT_EXT: Record<string, string> = {
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  log: "text/plain",
  json: "application/json",
  jsonl: "application/x-ndjson",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  yaml: "text/plain",
  yml: "text/plain",
  toml: "text/plain",
  ini: "text/plain",
  ts: "text/plain",
  tsx: "text/plain",
  mts: "text/plain",
  cts: "text/plain",
  js: "text/plain",
  mjs: "text/plain",
  cjs: "text/plain",
  jsx: "text/plain",
  py: "text/plain",
  sh: "text/plain",
  bash: "text/plain",
  zsh: "text/plain",
  sql: "text/plain",
  diff: "text/plain",
  patch: "text/plain",
  rs: "text/plain",
  go: "text/plain",
  java: "text/plain",
  kt: "text/plain",
  swift: "text/plain",
  c: "text/plain",
  h: "text/plain",
  cpp: "text/plain",
  rb: "text/plain",
  css: "text/plain",
  scss: "text/plain",
  less: "text/plain",
  vue: "text/plain",
  svelte: "text/plain",
  php: "text/plain",
  lua: "text/plain",
  r: "text/plain",
  m: "text/plain",
  mm: "text/plain",
  hpp: "text/plain",
  cc: "text/plain",
  cs: "text/plain",
  scala: "text/plain",
  dart: "text/plain",
  gradle: "text/plain",
  properties: "text/plain",
  conf: "text/plain",
  cfg: "text/plain",
  plist: "text/plain",
  gitignore: "text/plain",
  dockerfile: "text/plain",
  makefile: "text/plain",
  ansi: "text/plain",
};
/** 원본으로 받지 않는 형식(스크립트가 들어 있을 수 있다) — 글로 읽어 코드로 보이는 것은 된다 */
export const DOC_RAW_DENIED_EXT = new Set(["svg", "svgz", "html", "htm", "xhtml", "xht", "shtml", "mht", "mhtml", "xml", "xsl", "xslt"]);
const OTHER_MIME: Record<string, string> = { svg: "image/svg+xml", html: "text/html", htm: "text/html", xml: "application/xml" };

/** 확장자(소문자, 점 없이). 없으면 "" */
export function docExt(p: string): string {
  const base = p.slice(p.lastIndexOf("/") + 1);
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i + 1).toLowerCase() : "";
}

/** 목록의 mime(확장자로만) */
export function docMime(p: string): string {
  const e = docExt(p);
  if (e === "pdf") return "application/pdf";
  if (IMAGE_EXT[e]) return IMAGE_EXT[e];
  if (AUDIO_EXT[e]) return AUDIO_EXT[e];
  if (VIDEO_EXT[e]) return VIDEO_EXT[e];
  if (TEXT_EXT[e]) return TEXT_EXT[e];
  return OTHER_MIME[e] ?? "application/octet-stream";
}

/** 글 확장자인가 */
export const isTextExt = (p: string) => docExt(p) in TEXT_EXT;
/** 그림(라이트박스로 보는 것) */
export const isImageExt = (p: string) => docExt(p) in IMAGE_EXT;
export const isPdfExt = (p: string) => docExt(p) === "pdf";
export const isAudioExt = (p: string) => docExt(p) in AUDIO_EXT;
export const isVideoExt = (p: string) => docExt(p) in VIDEO_EXT;
/** 화면에 글로 그리지 않고 원본으로 보는 형식(그림·PDF·소리·영상) */
export const isMediaExt = (p: string) => isImageExt(p) || isPdfExt(p) || isAudioExt(p) || isVideoExt(p);
/** 마크다운으로 그릴 글 */
export const isMarkdownExt = (p: string) => docExt(p) === "md" || docExt(p) === "markdown";

/**
 * 원본 받기 응답의 content-type. 받을 수 없는 형식(svg·html 등 스크립트가 들 수 있는 것)이면 null.
 * 글은 브라우저가 그리지 않게 text/plain 계열로, 모르는 형식·확장자 없음은 application/octet-stream 으로 준다(nosniff 와 함께 — 내려받기만 됨).
 */
export function docRawType(p: string): string | null {
  const e = docExt(p);
  if (DOC_RAW_DENIED_EXT.has(e)) return null;
  if (e === "pdf") return "application/pdf";
  if (IMAGE_EXT[e]) return IMAGE_EXT[e];
  if (AUDIO_EXT[e]) return AUDIO_EXT[e];
  if (VIDEO_EXT[e]) return VIDEO_EXT[e];
  if (TEXT_EXT[e]) return `${TEXT_EXT[e] === "application/json" ? "application/json" : "text/plain"}; charset=utf-8`;
  return "application/octet-stream";
}

/** worklog 에 둘 수 있는 파일 확장자(원문 6.1절: md, 그리고 pdf·그림) */
const WORKLOG_EXT = new Set(["md", "pdf", ...Object.keys(IMAGE_EXT)]);

export type DocScope = "top" | "worklog" | "research";
export type DocShape = { ok: true; parts: string[]; scope: DocScope; kind: DocKind } | { ok: false; reason: string };

/** 맨 위 문서의 묶음 */
export function topKind(name: string): DocKind {
  return name === "CLAUDE.md" ? "rule" : name === "CURRENT.md" ? "state" : name === "NOTES.md" ? "notes" : "other";
}

/** 짝 없는 대리 글자(앞 대리 뒤에 뒤 대리가 없거나, 뒤 대리 앞에 앞 대리가 없음) */
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * 경로 모양 검사(먼저 — 파일을 보기 전에). 레포 뿌리 기준 상대 경로가 문서 범위 안인지.
 * 실제 경로 재검사는 relay 가 링크를 따라간 뒤 같은 함수로 한 번 더 한다(그 자리도 범위 안이어야 한다).
 */
export function docPathShape(p: unknown): DocShape {
  const b = basicShape(p);
  if (!b.ok) return b;
  const parts = b.parts;
  if (parts.some((x) => x.startsWith("."))) return { ok: false, reason: "점으로 시작하는 이름은 열지 않습니다" };
  if (parts.length === 1) {
    if ((DOC_TOP as readonly string[]).includes(parts[0]!)) return { ok: true, parts, scope: "top", kind: topKind(parts[0]!) };
    return { ok: false, reason: "문서 범위 밖입니다" };
  }
  if (parts[0] === "worklog") {
    if (parts.length === 2 && WORKLOG_EXT.has(docExt(parts[1]!))) return { ok: true, parts, scope: "worklog", kind: "worklog" };
    return { ok: false, reason: "문서 범위 밖입니다(worklog 는 바로 아래 md·pdf·그림만)" };
  }
  if (parts[0] === "research") {
    if (parts.length >= 3 && parts.length <= 2 + DOC_RESEARCH_DEPTH) return { ok: true, parts, scope: "research", kind: "research" };
    return { ok: false, reason: "문서 범위 밖입니다(research 는 폴더 아래 3단계까지)" };
  }
  return { ok: false, reason: "문서 범위 밖입니다" };
}

/**
 * 비밀값이 들 수 있는 파일 이름(파일 탭 목록·읽기·원본 모두에서 뺀다 — 이름만 보고, 내용은 열어 보지 않는다). 보안 리뷰(10-28)로 넓힘.
 * 예시 파일(.example·.sample·.template·.dist·.defaults 로 끝남)은 비밀이 아니다.
 * - .env 무리: .env·.env.*·.env-*·.env_*·*.env·.envrc·.dev.vars
 * - 키·인증서·잠금 묶음: pem·key·p12·pfx·jks·keystore·kdbx·ppk·p8·asc·gpg·keychain·keychain-db·tfstate·tfvars·ovpn
 * - SSH 개인 키(id_rsa·id_ed25519_sk·id_rsa_github·deploy_key 등 — .pub 는 보임)
 * - 인증 파일: .npmrc·.yarnrc.yml·.pypirc·.netrc·_netrc·.git-credentials·.pgpass·.htpasswd·.vault-token·.mcp.json·.claude.json·.credentials.json·
 *   .boto·.s3cfg·.my.cnf·.terraformrc·kubeconfig·token.json·token.pickle·auth.json·.secrets·*.secret·secrets.*·settings.local.json·
 *   google-services.json·GoogleService-Info.plist·keystore.properties·*-firebase-adminsdk-*.json,
 *   credentials·client_secret·service-account·service_account 로 시작하는 설정 꼴 파일(.json·.toml·.yaml·.yml·.ini 또는 확장자 없음 — 소스 코드 credentials.ts 는 보임)
 * - 인증 폴더: .aws·.ssh·.gnupg·.docker·.kube·.cloudflared·.gcloud·.azure
 * - 셸·REPL 기록: 점으로 시작하고 history 로 끝남(.zsh_history 등)
 */
export function isSecretName(name: string): boolean {
  const n = name.toLowerCase();
  if (/\.(example|sample|template|dist|defaults)$/.test(n)) return false;
  if (n === ".env" || n === ".envrc" || n === ".dev.vars" || /^\.env[._-]/.test(n) || n.endsWith(".env")) return true;
  if (/\.(pem|key|p12|pkcs12|pfx|der|jks|keystore|kdbx|ppk|p8|asc|gpg|keychain|keychain-db|tfstate|tfstate\.backup|tfvars|tfvars\.json|ovpn|secret)$/.test(n)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)(_[^.]+)?$/.test(n) || n === "deploy_key") return true;
  if (/^(credentials|client_secret|service[-_]account)[^.]*(\.(json|toml|ya?ml|ini))?$/.test(n)) return true;
  if (/^secrets?\.(json|ya?ml|toml|ini|env|txt|properties)$/.test(n) || /-firebase-adminsdk-.*\.json$/.test(n)) return true;
  if (n.startsWith(".") && n.endsWith("history")) return true;
  return [
    "_netrc",
    ".boto",
    ".s3cfg",
    ".my.cnf",
    ".terraformrc",
    ".secrets",
    "kubeconfig",
    "token.json",
    "token.pickle",
    "auth.json",
    "settings.local.json",
    "google-services.json",
    "googleservice-info.plist",
    "keystore.properties",
    ".npmrc",
    ".yarnrc.yml",
    ".pypirc",
    ".netrc",
    ".git-credentials",
    ".pgpass",
    ".htpasswd",
    ".vault-token",
    ".mcp.json",
    ".claude.json",
    ".credentials.json",
    ".aws",
    ".ssh",
    ".gnupg",
    ".docker",
    ".kube",
    ".cloudflared",
    ".gcloud",
    ".azure",
  ].includes(n);
}

/** 파일 탭 경로 모양: 레포 뿌리 기준 상대 경로면 범위 상관없이 된다. `.git` 과 비밀 파일 이름(조각 어디든)은 막는다 */
export function filePathShape(p: unknown): { ok: true; parts: string[] } | { ok: false; reason: string } {
  const b = basicShape(p);
  if (!b.ok) return b;
  if (b.parts.some((x) => x.toLowerCase() === ".git")) return { ok: false, reason: ".git 안은 열지 않습니다" };
  if (b.parts.some(isSecretName)) return { ok: false, reason: "비밀값이 들 수 있는 파일이라 열지 않습니다" };
  return b;
}

/** 경로 모양 공통: 상대 경로·`..`·빈 조각·제어 글자·올바른 유니코드 */
function basicShape(p: unknown): { ok: true; parts: string[] } | { ok: false; reason: string } {
  if (typeof p !== "string" || p.length === 0) return { ok: false, reason: "경로가 없습니다" };
  if (p.length > DOC_PATH_MAX) return { ok: false, reason: "경로가 너무 깁니다" };
  if (p.includes("\0") || p.includes("\\")) return { ok: false, reason: "경로에 쓸 수 없는 글자가 있습니다" };
  // 올바른 유니코드가 아닌 경로(홀로 선 대리 글자 \uD800·\uDC00 등)는 파일 이름으로 옮기면 U+FFFD 로 바뀌어
  // 다른 이름을 찾게 되므로 모양 검사에서 막는다(측정 M4: 막지 않으면 denied 가 아니라 missing 이 났다).
  if (LONE_SURROGATE_RE.test(p)) return { ok: false, reason: "경로가 올바른 유니코드가 아닙니다" };
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return { ok: false, reason: "절대 경로는 받지 않습니다" };
  const parts = p.split("/");
  if (parts.some((x) => x === "..")) return { ok: false, reason: "`..` 은 받지 않습니다" };
  if (parts.some((x) => x === "" || x === ".")) return { ok: false, reason: "경로 모양이 맞지 않습니다" };
  // 제어 글자
  if (/[\u0000-\u001f\u007f]/.test(p)) return { ok: false, reason: "경로에 쓸 수 없는 글자가 있습니다" };
  if (parts.some((x) => x.length > FILE_NAME_MAX)) return { ok: false, reason: "이름이 너무 깁니다" };
  return { ok: true, parts };
}

/** research 폴더 경로(research/<폴더>)인가 — 웹 주소에서 폴더 보기로 쓴다 */
export function researchFolderOf(p: string): string | null {
  const parts = p.split("/");
  if (parts[0] !== "research" || parts.length < 2) return null;
  const f = parts[1]!;
  if (!f || f.startsWith(".") || f === "..") return null;
  return `research/${f}`;
}

/** 이름의 날짜(YYYY-MM-DD) */
export function docDate(name: string): string | null {
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(name);
  if (!m) return null;
  const mo = Number(m[2]);
  const d = Number(m[3]);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

// ── 마크다운 칸 나누기(relay 목록의 제목·요약, web 의 NOTES·CURRENT·worklog 보기) ──

export interface MdSection {
  /** 머리글 단계(1~6). 첫 머리글 앞 글은 level 0, title "" */
  level: number;
  title: string;
  /** 머리글 다음 줄부터 다음 같은·높은 단계 머리글 전까지(낮은 단계 머리글도 포함) */
  lines: string[];
  /** 머리글 줄 번호(0부터, 머리글 앞 글은 -1) */
  line: number;
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/** 줄마다 코드 블록 안인지(``` · ~~~). 코드 블록 안의 `#` 은 머리글이 아니다 */
export function fenceMask(lines: readonly string[]): boolean[] {
  const out: boolean[] = [];
  let fence: string | null = null;
  for (const l of lines) {
    const m = FENCE_RE.exec(l);
    if (fence) {
      out.push(true);
      if (m && m[1]![0] === fence[0] && m[1]!.length >= fence.length && l.trim() === m[1]) fence = null;
    } else if (m) {
      out.push(true);
      fence = m[1]!;
    } else out.push(false);
  }
  return out;
}

/** 머리글 하나(코드 블록 밖에서만) */
export function headingOf(line: string): { level: number; title: string } | null {
  const m = HEADING_RE.exec(line);
  if (!m) return null;
  return { level: m[1]!.length, title: m[2]!.trim() };
}

/** 글을 머리글(단계 상관없이) 칸으로 나눈다. 코드 블록 안 `#` 은 머리글이 아니다 */
export function mdSections(text: string): MdSection[] {
  const lines = text.replace(/^﻿/, "").split("\n").map((l) => l.replace(/\r$/, ""));
  const mask = fenceMask(lines);
  const out: MdSection[] = [{ level: 0, title: "", lines: [], line: -1 }];
  lines.forEach((l, i) => {
    const h = mask[i] ? null : headingOf(l);
    if (h) out.push({ level: h.level, title: h.title, lines: [], line: i });
    else out[out.length - 1]!.lines.push(l);
  });
  return out;
}

/** 머리글 견주기용: 앞 번호·띄어쓰기·문장 부호·기호를 뺀다 */
export function normHeading(s: string): string {
  return s
    .replace(/^\s*(?:\d+(?:\.\d+)*[.)]?|[①-⑳]|[가-하][.)])\s*/u, "")
    .replace(/[\s\p{P}\p{S}]/gu, "")
    .toLowerCase();
}

/** 머리글이 바라는 이름(들) 가운데 하나로 시작하는가(앞부분 맞추기) */
export function headingIs(title: string, ...wanted: string[]): boolean {
  const t = normHeading(title);
  if (!t) return false;
  return wanted.some((w) => {
    const n = normHeading(w);
    return n.length > 0 && t.startsWith(n);
  });
}

/** 첫 `#`(1단계) 머리글. 없으면 null */
export function docTitle(text: string, max = DOC_TITLE_MAX): string | null {
  const s = mdSections(text).find((x) => x.level === 1);
  return s ? docClean(s.title, max) : null;
}

/**
 * 칸 이름(모모 이름도 함께 받는다 — 계획.md 「3차 D」).
 * 「사용자 …」 칸은 주인 이름으로 쓴 머리도 있다 — 그 이름은 코드에 두지 않고 ownerSectionNames(설정 이름)로 더한다.
 */
export const SECTION_NAMES = {
  oneLine: ["한 줄 답"],
  criteria: ["끝내는 기준"],
  found: ["알아낸 것"],
  userDecision: ["사용자 결정이 필요한 것"],
  current: {
    doing: ["진행 중"],
    now: ["지금 상태"],
    left: ["남은 일"],
    ask: ["사용자가 답해야 하는 것", "사용자에게 물을 것"],
  },
  notes: { decisions: ["결정"], baselines: ["기준값"], traps: ["함정"] },
} as const;

/** 이름 + 이/가(끝 글자 받침으로, 한글이 아니면 「이」) */
const subjectOf = (name: string): string => {
  const code = (name.at(-1) ?? "").charCodeAt(0) - 0xac00;
  return `${name}${code < 0 || code > 11171 || code % 28 !== 0 ? "이" : "가"}`;
};

/** 주인 이름(설정 — 예: OTTO_OWNER_NAME)으로 쓴 「사용자 …」 칸 이름까지 더한 목록. 이름이 없거나 「사용자」면 SECTION_NAMES 그대로 */
export function ownerSectionNames(owner = ""): { userDecision: string[]; ask: string[] } {
  const me = owner.trim();
  const userDecision: string[] = [...SECTION_NAMES.userDecision];
  const ask: string[] = [...SECTION_NAMES.current.ask];
  if (me && me !== "사용자") {
    userDecision.push(`${me} 결정이 필요한 것`);
    ask.push(`${me}에게 물을 것`, `${subjectOf(me)} 답해야 하는 것`);
  }
  return { userDecision, ask };
}

/** 칸 몸통의 첫 문단(빈 줄 전까지, HTML 주석 줄 빼고)을 한 줄로 */
export function firstParagraph(lines: readonly string[]): string | null {
  const mask = fenceMask(lines);
  const out: string[] = [];
  let inComment = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (mask[i]) {
      if (out.length) break;
      continue;
    }
    const t = l.trim();
    if (inComment) {
      if (t.includes("-->")) inComment = false;
      continue;
    }
    if (t.startsWith("<!--")) {
      if (!t.includes("-->")) inComment = true;
      continue;
    }
    if (!t) {
      if (out.length) break;
      continue;
    }
    if (headingOf(l)) break;
    out.push(t.replace(/^[-*+]\s+/, "").replace(/^>\s?/, ""));
  }
  return out.length ? out.join(" ") : null;
}

/** worklog 의 「한 줄 답」 첫 문단(200자) */
export function docSummary(text: string, max = DOC_SUMMARY_MAX): string | null {
  const s = mdSections(text).find((x) => x.level >= 2 && headingIs(x.title, ...SECTION_NAMES.oneLine));
  if (!s) return null;
  const p = firstParagraph(s.lines);
  return p ? docClean(p, max) : null;
}

/** 보이는 글: 제어·글 방향 글자를 빼고 공백을 하나로, max 자(글자 단위) */
export function docClean(s: string, max: number): string | null {
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d) out += " ";
    else if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f) || cp === 0x061c || cp === 0x200e || cp === 0x200f || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) continue;
    else out += ch;
  }
  out = out.replace(/\s+/g, " ").trim();
  if (!out) return null;
  const chars = [...out];
  return chars.length > max ? chars.slice(0, max).join("") : out;
}

/** 버퍼가 글인가(NUL 없음 + UTF-8). cut: 앞부분만 읽었으면 끝의 갈린 글자는 봐준다 */
export function isTextBytes(buf: Uint8Array, cut: boolean): boolean {
  if (buf.includes(0)) return false;
  let end = buf.length;
  if (cut && end > 0) {
    let i = end - 1;
    while (i > 0 && (buf[i]! & 0xc0) === 0x80) i--;
    const lead = buf[i]!;
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
    if (end - i < need) end = i;
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, end));
    return true;
  } catch {
    return false;
  }
}
