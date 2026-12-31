// 세션 화면 「파일」 탭(2026-12-10, decisions O-24 — Teo 파일 탭 방식, 명세 docs/ref/teo-files-tab.md).
// relay(장비 agent 몫 — apps/relay/src/files.ts)·core(Hub 몫 — apps/core/src/cc/files.ts)·web(cc-screen/files-*.tsx) 이 같은 상한·모양·판정을 쓴다.
// 이 파일은 zod 를 쓰지 않는다(web 번들에 zod 를 넣지 않게 — cc-commands.ts 와 같다). relay↔core 메시지 검사는 relay.ts.
//
// 경로는 늘 세션 폴더(git 맨 위 폴더, 없으면 cwd) 기준 상대 경로이고 `/` 로 잇는다.
// 절대 경로·`..`·`.`·빈 조각·역슬래시·제어 글자는 받지 않는다. 길이 1~1000자(명세 2절).
// 예외 하나(O-50, 2026-12-14): Claude Code 스크래치 폴더(/tmp/claude-<uid>/… — 맥 실제 경로 /private/tmp/claude-<uid>/…)의 파일은
// 절대 경로로 읽기만 한다(scratchPathShape — 글 읽기·원본만, 목록·찾기·편집·보기 주소 없음, 비밀 이름은 사람이 열어도 막음).
import { isSecretName } from "./cc-docs.ts";

// ── 상한(명세 3.2·4.2·5.2·6.8) ──
/** 훑는 항목 수(폴더 포함) — 넘으면 멈추고 partial */
export const FILES_WALK_MAX = 50_000;
/** 훑는 깊이 — 그 아래는 훑지 않고 partial */
export const FILES_DEPTH_MAX = 32;
/** 훑기 시간 — 넘으면 멈추고 partial */
export const FILES_WALK_MS = 10_000;
/** 폴더 하나의 목록 — 넘으면 앞부분 + truncated */
export const FILES_DIR_MAX = 2000;
/** 이름 찾기 결과 — 넘으면 truncated */
export const FILES_FIND_MAX = 200;
/** 찾을 글 길이(1~100, 제어 글자 없음) */
export const FILES_QUERY_MAX = 100;
/** relay 의 목록·찾기 색인 캐시 */
export const FILES_INDEX_CACHE_MS = 5000;
/** relay 가 색인을 기억하는 레포 수 */
export const FILES_INDEX_REPOS = 8;
/** 화면의 폴더 목록 캐시 */
export const FILES_WEB_DIR_TTL_MS = 60_000;
/** 글 읽기(files/file) — 앞 256KB, 넘으면 truncated */
export const FILES_READ_MAX = 256 * 1024;
/** 원본·내려받기(files/raw)·보기 주소 — 20MB, 넘으면 413 */
export const FILES_RAW_MAX = 20 * 1024 * 1024;
/** 소리·영상 원본(O-121) — 필요한 만큼만 잘라 받아(Range) 메모리에 쌓이지 않는다. 넘으면 413 */
export const FILES_MEDIA_MAX = 4 * 1024 * 1024 * 1024;
/** 원본 길(files/raw)이 한 번에 묻는 조각(O-121). 2MB 면 느린 길의 기기에서 다른 소식이 그 뒤에 선다 */
export const FILES_STREAM_CHUNK = 256 * 1024;
/** 장비 → core 원본 조각(base64 로 보냄 — 메시지 4MB 안) */
export const FILES_CHUNK = 2 * 1024 * 1024;
/** 원본 조각 base64 길이 상한 */
export const FILES_CHUNK_B64_MAX = Math.ceil(FILES_CHUNK / 3) * 4;
/** 경로 길이 */
export const FILES_PATH_MAX = 1000;
/** 이름 한 조각 길이(목록 검사) */
export const FILES_NAME_MAX = 255;
/** CSV·TSV 보기 */
export const FILES_CSV_ROWS = 5000;
export const FILES_CSV_COLS = 100;
/** JSONL 보기 */
export const FILES_JSONL_LINES = 5000;
/** xlsx 시트 하나 */
export const FILES_XLSX_ROWS = 2000;
export const FILES_XLSX_COLS = 100;
/** 노트북 출력 하나 */
export const FILES_NB_OUTPUT_MAX = 20_000;
/** 앞부분으로 kind 를 정할 때 보는 바이트 */
export const FILES_SNIFF_BYTES = 4096;

/** HTML 글자 편집 상한(6.8) */
export const EDIT_FILE_MAX = 5 * 1024 * 1024;
export const EDIT_MAX = 200;
export const EDIT_TEXT_MAX = 20_000;
export const EDIT_TOTAL_MAX = 400_000;
export const EDIT_BODY_MAX = 4 * 1024 * 1024;

/** 보기 열쇠(5.2) */
export const VIEW_TOKEN_IDLE_MS = 15 * 60_000;
export const VIEW_TOKEN_ABS_MS = 8 * 3600_000;
export const VIEW_TOKEN_PER_SESSION = 8;
export const VIEW_TOKEN_TOTAL = 2000;
/** 열쇠: 43자 [A-Za-z0-9_-](32바이트 base64url) */
export const VIEW_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** 대화 글 경로 후보(files/resolve) */
export const RESOLVE_MAX = 200;
export const RESOLVE_PATH_MAX = 1024;

/** 넓은 화면 기준(860px 이하면 위아래 배치·편집 안 됨) */
export const FILES_NARROW_PX = 860;

// ── 목록 모양(3.3) ──
export type FileKind = "text" | "pdf" | "image" | "binary";
export interface FileEntry {
  name: string;
  /** 레포 뿌리 기준 상대 경로 */
  path: string;
  type: "dir" | "file";
  /** 파일만 */
  size?: number;
  /** 파일만(ISO) */
  mtime?: string;
  /** 파일만 — 확장자와 앞부분 4KB 로 정함 */
  kind?: FileKind;
  /** 열 수 없음(폴더 링크·레포 밖을 가리키는 링크·.git 안을 가리키는 링크) */
  locked?: true;
  /** 폴더만: 안을 훑지 않음(.git·node_modules·따로 된 레포) */
  skipped?: true;
  /** 폴더만: 따로 된 레포(안에 .git) */
  nested?: true;
}
export interface FilesList {
  /** 세션 폴더(레포 뿌리) 절대 경로 */
  root: string;
  git: boolean;
  /** 이 목록의 폴더("" = 뿌리) */
  dir: string;
  entries: FileEntry[];
  truncated: boolean;
  walk?: true;
  partial?: true;
}

// ── 경로 모양(2절) ──
/** 짝 없는 대리 글자 */
const LONE_SURROGATE_RE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

export type PathShape = { ok: true; parts: string[] } | { ok: false; reason: string };

/** 레포 기준 상대 경로 모양 검사(core·relay 두 곳에서 같은 함수로). `.git` 안 여부는 따로(inGitDir) */
export function relPathShape(p: unknown): PathShape {
  if (typeof p !== "string" || p.length === 0) return { ok: false, reason: "경로가 없습니다" };
  if (p.length > FILES_PATH_MAX) return { ok: false, reason: "경로가 너무 깁니다" };
  if (p.includes("\\")) return { ok: false, reason: "경로에 역슬래시를 쓸 수 없습니다" };
  if (CONTROL_RE.test(p)) return { ok: false, reason: "경로에 제어 문자를 쓸 수 없습니다" };
  if (LONE_SURROGATE_RE.test(p)) return { ok: false, reason: "경로가 올바른 유니코드가 아닙니다" };
  if (p.startsWith("/")) return { ok: false, reason: "절대 경로는 받지 않습니다" };
  const parts = p.split("/");
  if (parts.some((x) => x === "")) return { ok: false, reason: "경로에 빈 조각이 있습니다" };
  if (parts.some((x) => x === "." || x === "..")) return { ok: false, reason: "경로에 . 이나 .. 를 쓸 수 없습니다" };
  return { ok: true, parts };
}

// ── 스크래치 폴더(O-50) ──
/** Claude Code 스크래치 폴더 뿌리 꼴: /tmp/claude-<uid> 또는 /private/tmp/claude-<uid>(uid 는 숫자 1~10자리) */
const SCRATCH_RE = /^\/(?:private\/)?tmp\/claude-(\d{1,10})\/(.+)$/;
export type ScratchShape = { ok: true; uid: number; parts: string[] } | { ok: false; reason: string };

/**
 * 스크래치 파일 절대 경로 모양 검사(core·relay·web 이 같은 함수로). parts 는 claude-<uid> 아래 조각들(파일까지).
 * 모양만 본다: uid 가 relay 자신의 uid 인지와 실제 경로(링크 풀기)는 relay 가 본다(apps/relay/src/files.ts checkScratch).
 * 비밀 이름(마지막 이름 isSecretFile, 조각 어디든 isSecretName)은 scratchSecret 으로 따로.
 */
export function scratchPathShape(p: unknown): ScratchShape {
  if (typeof p !== "string" || p.length === 0) return { ok: false, reason: "경로가 없습니다" };
  if (p.length > FILES_PATH_MAX) return { ok: false, reason: "경로가 너무 깁니다" };
  if (p.includes("\\")) return { ok: false, reason: "경로에 역슬래시를 쓸 수 없습니다" };
  if (CONTROL_RE.test(p)) return { ok: false, reason: "경로에 제어 문자를 쓸 수 없습니다" };
  if (LONE_SURROGATE_RE.test(p)) return { ok: false, reason: "경로가 올바른 유니코드가 아닙니다" };
  const m = SCRATCH_RE.exec(p);
  if (!m) return { ok: false, reason: "Claude Code 스크래치 폴더(/tmp/claude-<uid>/) 밖 경로입니다" };
  const parts = m[2]!.split("/");
  if (parts.some((x) => x === "")) return { ok: false, reason: "경로에 빈 조각이 있습니다" };
  if (parts.some((x) => x === "." || x === "..")) return { ok: false, reason: "경로에 . 이나 .. 를 쓸 수 없습니다" };
  return { ok: true, uid: Number(m[1]), parts };
}
/** 스크래치 파일 모양인가(web 이 링크·그림 주소를 정할 때) */
export const isScratchPath = (p: string) => scratchPathShape(p).ok;
/** 스크래치 파일의 비밀 이름 검사 — 저장소보다 엄격하다: 사람이 직접 열어도 막는다(마지막 이름 isSecretFile + 조각 어디든 isSecretName) */
export const scratchSecret = (parts: readonly string[]) => (parts.length > 0 && isSecretFile(parts[parts.length - 1]!)) || parts.some(isSecretName);

// ── 홈 폴더(O-97) ──
/** 홈 아래 경로 표기: `~` 또는 `~/…`(파일 탭 주소·API·relay 명령이 같은 꼴). 읽기만 — 목록·글·원본. 찾기·편집·보기 주소·자동 흐름에는 없다 */
export const isHomePath = (p: string) => p === "~" || p.startsWith("~/");
/** 홈 경로 모양 검사. parts 는 홈 아래 조각들(`~` 는 빈 배열) */
export function homePathShape(p: unknown): PathShape {
  if (p === "~") return { ok: true, parts: [] };
  if (typeof p !== "string" || !isHomePath(p)) return { ok: false, reason: "홈 폴더 경로가 아닙니다" };
  const s = relPathShape(p);
  return s.ok ? { ok: true, parts: s.parts.slice(1) } : s;
}
/** 홈 바로 아래에서 통째로 잠그는 점 폴더: 로그인 정보가 여기저기 섞여 이름만으로 가릴 수 없는 곳(.ssh·.aws 따위는 isSecretName 이 이미 막는다) */
const HOME_LOCKED = new Set([".config", ".aside", ".agent-reach", ".cline", ".copilot", ".supabase", ".even-terminal", ".claude-swap-backup", ".pm2", ".zsh_sessions", ".bash_sessions", ".viminfo", ".password-store"]);
/** 점 폴더 안에서 잠그는 이름. 문서·소스 파일은 이름에 이런 낱말이 있어도 연다 */
const DOT_SECRET_RE = /token(?!iz)|cred|secret|auth(?!or)|cookie|passw|session|account|login|api[-_]?key|(^|[^a-z])keys?($|[^a-z])|^hosts\.ya?ml$|^config\.json$|^\.claude\.json/i;
const DOC_OR_CODE = new Set(["md", "markdown", "ts", "tsx", "js", "mjs", "cjs", "jsx", "py", "sh", "rs", "go", "css", "html"]);
/**
 * 홈에서 열지 않는 것(사람이 직접 열어도). core·relay·web 이 같은 함수로 본다. relay 는 링크를 푼 실제 경로로 한 번 더 본다.
 * - hidden: Library — 목록에서도 뺀다
 * - secret: 조각 어디든 비밀 이름(isSecretFile·isSecretName), 홈 바로 아래 점 폴더 가운데 HOME_LOCKED·*-relay, 점 폴더 안의 DOT_SECRET_RE — 목록에는 잠금으로 보인다
 * - git: `.git` 안
 */
export function homeBlocked(parts: readonly string[]): "hidden" | "secret" | "git" | null {
  const top = parts[0]?.toLowerCase();
  if (top === "library") return "hidden";
  if (inGitDir(parts)) return "git";
  if (parts.some((x) => isSecretFile(x) || isSecretName(x))) return "secret";
  if (!top?.startsWith(".")) return null;
  if (HOME_LOCKED.has(top) || top.endsWith("-relay")) return "secret";
  return parts.some((x, i) => DOT_SECRET_RE.test(x) && !(i === parts.length - 1 && DOC_OR_CODE.has(extOf(x)))) ? "secret" : null;
}

/** 폴더 경로: "" 는 뿌리, 그 밖은 relPathShape */
export function dirShape(p: unknown): PathShape {
  if (p === "") return { ok: true, parts: [] };
  return relPathShape(p);
}

/** 조각 가운데 `.git`(대소문자 무시)이 있나 — 어느 길에서도 열지 않는다(403) */
export const inGitDir = (parts: readonly string[]) => parts.some((x) => x.toLowerCase() === ".git");

/** 찾을 글 검사(1~100자, 제어 글자 없음) */
export function queryShape(q: unknown): { ok: true; q: string } | { ok: false; reason: string } {
  if (typeof q !== "string" || q.length === 0) return { ok: false, reason: "찾을 글이 없습니다" };
  if (q.length > FILES_QUERY_MAX) return { ok: false, reason: `찾을 글은 ${FILES_QUERY_MAX}자까지입니다` };
  if (CONTROL_RE.test(q)) return { ok: false, reason: "찾을 글에 제어 문자를 쓸 수 없습니다" };
  return { ok: true, q };
}

// ── 비밀 이름 파일(4.3 — 지켜야 할 것) ──
const SECRET_EXT = new Set(["pem", "key", "p12", "pfx", "jks", "keystore", "ppk", "kdbx"]);
const SECRET_NAMES = new Set([".netrc", ".pgpass", ".npmrc", ".pypirc", ".git-credentials", ".htpasswd"]);
const SECRET_DATA_EXT = new Set(["json", "yaml", "yml", "toml", "ini", "conf", "cfg", "txt", "xml", "properties", "csv"]);

/** 확장자(소문자, 점 없이). 점으로 시작하는 이름(.env)은 확장자 없음 */
export function extOf(p: string): string {
  const base = p.slice(p.lastIndexOf("/") + 1);
  const i = base.lastIndexOf(".");
  return i > 0 ? base.slice(i + 1).toLowerCase() : "";
}
export const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/**
 * 비밀 이름 판정(마지막 이름만, 대소문자 무시 — 명세 4.3).
 * - `.env`·`.env.*`·`*.env`(정확히 `.env.example` 만 예외)
 * - 확장자 pem key p12 pfx jks keystore ppk kdbx
 * - id_rsa·id_dsa·id_ecdsa·id_ed25519 로 시작(.pub 제외)
 * - .netrc .pgpass .npmrc .pypirc .git-credentials .htpasswd
 * - 이름에 credential·secret 이 들고 확장자가 없거나 설정·자료 형식
 */
export function isSecretFile(pathOrName: string): boolean {
  const n = baseName(pathOrName).toLowerCase();
  if (!n) return false;
  if (n === ".env.example") return false;
  if (n === ".env" || n.startsWith(".env.") || n.endsWith(".env")) return true;
  const ext = extOf(n);
  if (SECRET_EXT.has(ext)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)/.test(n) && ext !== "pub") return true;
  if (SECRET_NAMES.has(n)) return true;
  if ((n.includes("credential") || n.includes("secret")) && (ext === "" || SECRET_DATA_EXT.has(ext))) return true;
  return false;
}

// ── 종류(4.1) ──
export type ViewKind =
  | "locked"
  | "html"
  | "svg"
  | "text"
  | "audio"
  | "video"
  | "xlsx"
  | "docx"
  | "pdf"
  | "image"
  | "binary"
  | "csv"
  | "json"
  | "ipynb"
  | "markdown";

const AUDIO = new Set(["mp3", "wav", "ogg", "m4a"]);
const VIDEO = new Set(["mp4", "webm", "mov"]);
const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp"]);
/** 틀 수 있는 소리·영상인가 — 이것만 20MB 를 넘어도 된다(O-121) */
export const isAvPath = (p: string): boolean => AUDIO.has(extOf(p)) || VIDEO.has(extOf(p));
/** 원본 크기 상한 */
export const rawMaxOf = (p: string): number => (isAvPath(p) ? FILES_MEDIA_MAX : FILES_RAW_MAX);
/** 스크립트가 돌 수 있는 형식이라 그리지 않고 글로만 */
const SCRIPTY_TEXT = new Set(["xhtml", "svgz", "xml"]);

/** 보기 종류(명세 4.1 표 순서 — 확장자가 먼저인 경우가 있다) */
export function viewKindOf(e: { path: string; kind?: FileKind | undefined; locked?: true | boolean | undefined }): ViewKind {
  if (e.locked) return "locked";
  const x = extOf(e.path);
  if (x === "html" || x === "htm") return "html";
  if (x === "svg") return "svg";
  if (SCRIPTY_TEXT.has(x)) return "text";
  if (AUDIO.has(x)) return "audio";
  if (VIDEO.has(x)) return "video";
  if (x === "xlsx") return "xlsx";
  if (x === "docx") return "docx";
  if (e.kind === "pdf" && x === "pdf") return "pdf";
  if (e.kind === "image" && IMAGE.has(x)) return "image";
  if (e.kind === "binary") return "binary";
  if (x === "csv" || x === "tsv") return "csv";
  if (x === "json" || x === "jsonl" || x === "ndjson") return "json";
  if (x === "ipynb") return "ipynb";
  if (x === "md" || x === "markdown") return "markdown";
  if (e.kind === "pdf") return "pdf";
  if (e.kind === "image") return "binary";
  return "text";
}
/** 글을 받아 그리는 종류(files/file 로 읽는 것) */
export const TEXT_VIEWS: ReadonlySet<ViewKind> = new Set(["html", "svg", "text", "csv", "json", "ipynb", "markdown"]);
/** 256KB 에서 잘리면 원본(20MB 까지)으로 다시 받아 그리는 뷰어 종류 */
export const FULL_VIEWS: ReadonlySet<ViewKind> = new Set(["csv", "json", "ipynb"]);

/** relay 가 확장자와 앞부분으로 kind 를 정한다 */
export function fileKindOf(name: string, head: Uint8Array): FileKind {
  const x = extOf(name);
  if (x === "pdf" || (head.length >= 5 && head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d)) return "pdf";
  if (IMAGE.has(x) || x === "avif" || x === "bmp" || x === "ico") return "image";
  if (x === "svg") return "text";
  if (head.includes(0)) return "binary";
  // UTF-8 로 읽히는지(앞부분 끝의 잘린 글자는 봐준다)
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(head.length >= FILES_SNIFF_BYTES ? cutUtf8(head) : head);
    return "text";
  } catch {
    return "binary";
  }
}
/** 끝에서 잘린 UTF-8 글자를 떼어 낸 앞부분 */
function cutUtf8(b: Uint8Array): Uint8Array {
  let end = b.length;
  for (let k = 1; k <= 3 && end - k >= 0; k++) {
    const c = b[end - k]!;
    if ((c & 0xc0) === 0x80) continue;
    const need = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1;
    if (need > k) end -= k;
    break;
  }
  return b.subarray(0, end);
}

// ── 보기 주소 형식(5.1 — 확장자로만) ──
const VIEW_DIRECT: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};
const VIEW_KEY_EXTRA: Record<string, string> = { js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8" };
/** 바로 보기(files/view) 형식. 목록에 없으면 null(415) */
export const directViewType = (p: string): string | null => VIEW_DIRECT[extOf(p)] ?? null;
/** 열쇠 보기(/v/) 형식 = 바로 보기 + js mjs */
export const keyViewType = (p: string): string | null => VIEW_DIRECT[extOf(p)] ?? VIEW_KEY_EXTRA[extOf(p)] ?? null;

const RAW_KEEP: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", ico: "image/x-icon" };
/** files/raw 의 Content-Type: PDF·그림·소리·영상만 원래 형식, 그 밖은 모두 octet-stream(7절, 소리·영상은 O-121 — iPhone 은 형식을 보고 튼다) */
export const rawContentType = (p: string): string => RAW_KEEP[extOf(p)] ?? (isAvPath(p) ? VIEW_DIRECT[extOf(p)] : undefined) ?? "application/octet-stream";

/** HTML 편집할 수 있는 확장자 */
export const isHtmlPath = (p: string) => extOf(p) === "html" || extOf(p) === "htm";

// ── 대화 글 경로 후보 ──
/** 후보 하나 → 레포 기준 상대 경로(절대 경로면 root 아래일 때만, `./` 떼기, 끝의 `:줄` 은 line). 못 바꾸면 null */
export function candidateRel(raw: string, root: string): { path: string; line?: number } | null {
  let s = raw.trim();
  if (!s || s.length > RESOLVE_PATH_MAX) return null;
  let line: number | undefined;
  const m = /^(.*?):(\d{1,7})(?::\d{1,5})?$/.exec(s);
  if (m) {
    s = m[1]!;
    line = Number(m[2]);
  }
  const r = root.replace(/\/+$/, "");
  if (s.startsWith("/")) {
    if (!s.startsWith(`${r}/`)) return null;
    s = s.slice(r.length + 1);
  }
  s = s.replace(/^(?:\.\/)+/, "");
  if (!relPathShape(s).ok) return null;
  return line !== undefined && line > 0 ? { path: s, line } : { path: s };
}

/** 사람이 읽는 크기 */
export function sizeText(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}
