// Google Drive v3 — https://developers.google.com/workspace/drive/api/reference/rest/v3
// 범위는 drive(전체) — 결정 B 변경(작업 #28): 사용자의 모든 파일을 읽고, 승인 뒤에는 기존 파일도 고친다.
// 공유 드라이브 파일도 같은 ID 로 다루도록 supportsAllDrives 를 붙인다.
import type { GoogleApi } from "./http.ts";
import { formatDateTime } from "./text.ts";

const BASE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
const enc = encodeURIComponent;

const FIELDS = "id,name,mimeType,modifiedTime,size,webViewLink,owners(displayName,emailAddress),parents,shared,capabilities(canEdit)";

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  owners?: { displayName?: string; emailAddress?: string }[];
  shared?: boolean;
  capabilities?: { canEdit?: boolean };
}

export const MIME = {
  doc: "application/vnd.google-apps.document",
  sheet: "application/vnd.google-apps.spreadsheet",
  slides: "application/vnd.google-apps.presentation",
  folder: "application/vnd.google-apps.folder",
  shortcut: "application/vnd.google-apps.shortcut",
  pdf: "application/pdf",
} as const;

const KIND_LABEL: Record<string, string> = {
  [MIME.doc]: "문서",
  [MIME.sheet]: "스프레드시트",
  [MIME.slides]: "프레젠테이션",
  [MIME.folder]: "폴더",
  [MIME.pdf]: "PDF",
};

/** Drive 검색어 문자열 리터럴 이스케이프 */
export const driveLiteral = (s: string) => `'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export function buildSearchQuery(text: string | undefined, mimeType?: string): string {
  const parts = ["trashed = false"];
  if (text?.trim()) {
    const lit = driveLiteral(text.trim());
    parts.push(`(name contains ${lit} or fullText contains ${lit})`);
  }
  if (mimeType) parts.push(`mimeType = ${driveLiteral(mimeType)}`);
  return parts.join(" and ");
}

export function search(api: GoogleApi, q: string, max: number) {
  return api.get<{ files?: DriveFile[] }>(`${BASE}/files`, {
    query: {
      q,
      pageSize: max,
      fields: `files(${FIELDS})`,
      orderBy: "modifiedTime desc",
      spaces: "drive",
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
    },
  });
}

export function getFile(api: GoogleApi, id: string) {
  return api.get<DriveFile>(`${BASE}/files/${enc(id)}`, { query: { fields: FIELDS, supportsAllDrives: true } });
}

/** 파일 내용을 텍스트로. Google 문서류는 내보내기, 텍스트·PDF 는 내려받아 추출, 그 외는 null. */
export async function readText(api: GoogleApi, f: DriveFile): Promise<string | null> {
  const exportAs: Record<string, string> = { [MIME.doc]: "text/plain", [MIME.sheet]: "text/csv", [MIME.slides]: "text/plain" };
  const target = exportAs[f.mimeType];
  if (target) return api.get<string>(`${BASE}/files/${enc(f.id)}/export`, { query: { mimeType: target }, as: "text" });
  if (f.mimeType.startsWith("text/") || f.mimeType === "application/json") {
    return api.get<string>(`${BASE}/files/${enc(f.id)}`, { query: { alt: "media", supportsAllDrives: true }, as: "text" });
  }
  if (f.mimeType === MIME.pdf) {
    const bytes = await api.get<Uint8Array>(`${BASE}/files/${enc(f.id)}`, { query: { alt: "media", supportsAllDrives: true }, as: "bytes" });
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  return null;
}

function multipart(metadata: object, content: string, contentType: string): { body: string; boundary: string } {
  const boundary = `otto-${crypto.randomUUID()}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n${content}\r\n--${boundary}--`;
  return { body, boundary };
}

/** kind=doc 이면 텍스트를 Google 문서로 변환해 만든다. */
export function createFile(api: GoogleApi, p: { name: string; content: string; kind: "doc" | "text"; folderId?: string | undefined }) {
  const metadata = {
    name: p.name,
    ...(p.kind === "doc" ? { mimeType: MIME.doc } : { mimeType: "text/plain" }),
    ...(p.folderId ? { parents: [p.folderId] } : {}),
  };
  const { body, boundary } = multipart(metadata, p.content, "text/plain; charset=UTF-8");
  return api.request<DriveFile>("POST", `${UPLOAD}/files`, {
    query: { uploadType: "multipart", fields: FIELDS, supportsAllDrives: true },
    headers: { "content-type": `multipart/related; boundary=${boundary}` },
    body,
  });
}

/**
 * 이름이 정확히 같은 폴더(휴지통 아님, 내 드라이브)를 찾고, 없으면 내 드라이브 맨 위에 만든다. 여럿이면 가장 먼저 만든 것.
 * 들은 대화 회의록(폴더 MINUTES_FOLDER) — 사용자이 「회의록 저장」을 누른 뒤(승인 뒤) 실행 단계에서만 부른다.
 */
export async function findOrCreateFolder(api: GoogleApi, name: string, parentId = "root"): Promise<DriveFile> {
  const q = `trashed = false and mimeType = ${driveLiteral(MIME.folder)} and name = ${driveLiteral(name)} and ${driveLiteral(parentId)} in parents`;
  const r = await api.get<{ files?: DriveFile[] }>(`${BASE}/files`, { query: { q, pageSize: 10, fields: `files(${FIELDS})`, orderBy: "createdTime", spaces: "drive" } });
  const hit = (r.files ?? []).find((f) => f.name === name);
  if (hit) return hit;
  return api.request<DriveFile>("POST", `${BASE}/files`, {
    query: { fields: FIELDS, supportsAllDrives: true },
    json: { name, mimeType: MIME.folder, ...(parentId !== "root" ? { parents: [parentId] } : {}) },
  });
}

/** 새로 만드는 회의록 폴더 이름(O-01) */
export const MINUTES_FOLDER = "OTTO 회의록";
/** 모모 때 만든 회의록 폴더 — 이미 있으면 그것을 계속 쓴다(이어받기 자료, 이름은 그대로) */
export const LEGACY_MINUTES_FOLDER = "모모 회의록";

/**
 * 회의록 폴더 찾기: 이름이 MINUTES_FOLDER 면 옛 폴더(LEGACY_MINUTES_FOLDER)가 있으면 그것을, 없으면 「OTTO 회의록」을 찾거나 만든다.
 * 다른 이름이면 그 이름 그대로 찾거나 만든다.
 */
export async function findOrCreateMinutesFolder(api: GoogleApi, name: string = MINUTES_FOLDER): Promise<DriveFile> {
  if (name !== MINUTES_FOLDER) return findOrCreateFolder(api, name);
  const q = `trashed = false and mimeType = ${driveLiteral(MIME.folder)} and name = ${driveLiteral(LEGACY_MINUTES_FOLDER)} and 'root' in parents`;
  const r = await api.get<{ files?: DriveFile[] }>(`${BASE}/files`, { query: { q, pageSize: 10, fields: `files(${FIELDS})`, orderBy: "createdTime", spaces: "drive" } });
  const old = (r.files ?? []).find((f) => f.name === LEGACY_MINUTES_FOLDER);
  return old ?? findOrCreateFolder(api, MINUTES_FOLDER);
}

/** 「나날로그/일기/2026」 같은 경로의 폴더(내 드라이브 맨 위부터 한 칸씩 찾고, 없으면 만든다) — 나날로그 본문 문서(10-30) */
export async function findOrCreatePath(api: GoogleApi, path: string): Promise<DriveFile> {
  const parts = path.split("/").map((x) => x.trim()).filter(Boolean);
  if (!parts.length) throw new Error("폴더 경로가 비었습니다");
  let parent = "root";
  let f: DriveFile | undefined;
  for (const name of parts) {
    f = await findOrCreateFolder(api, name, parent);
    parent = f.id;
  }
  return f!;
}

/** 휴지통으로(30일 안에 되살릴 수 있다) — 줄 넣기에 실패한 본문 문서를 치울 때 */
export function trashFile(api: GoogleApi, id: string) {
  return api.request<DriveFile>("PATCH", `${BASE}/files/${encodeURIComponent(id)}`, { query: { fields: "id,trashed", supportsAllDrives: true }, json: { trashed: true } });
}

/**
 * 내용 전체를 바꿀 수 있는 파일인지와 올릴 형식. Google 문서는 text/plain 으로 올리면 다시 변환되고(서식은 사라진다),
 * 텍스트 파일은 원래 형식 그대로 올린다. 스프레드시트·프레젠테이션·PDF·오피스·이미지 등은 글로 덮으면 망가지므로 막는다.
 */
export function replaceTarget(f: DriveFile): { contentType: string; doc: boolean } | { refuse: string } {
  if (f.capabilities?.canEdit === false) return { refuse: "이 파일은 보기(또는 댓글) 권한만 있어 고칠 수 없음" };
  if (f.mimeType === MIME.doc) return { contentType: "text/plain; charset=UTF-8", doc: true };
  if (f.mimeType.startsWith("text/") || f.mimeType === "application/json") return { contentType: `${f.mimeType}; charset=UTF-8`, doc: false };
  if (f.mimeType === MIME.sheet) return { refuse: "스프레드시트는 내용 통째 바꾸기를 하지 않음 — 칸 단위로 sheets_update_range·sheets_append_rows(Sheets API)" };
  return { refuse: `이 형식(${KIND_LABEL[f.mimeType] ?? f.mimeType})은 글로 덮어쓸 수 없음 — Google 문서·텍스트 파일만 고친다` };
}

/** 내용 전체 교체. contentType 은 replaceTarget 이 정한 값. */
export function replaceContent(api: GoogleApi, id: string, content: string, contentType = "text/plain; charset=UTF-8") {
  return api.request<DriveFile>("PATCH", `${UPLOAD}/files/${enc(id)}`, {
    query: { uploadType: "media", fields: FIELDS, supportsAllDrives: true },
    headers: { "content-type": contentType },
    body: content,
  });
}

export function describeFile(f: DriveFile): string {
  const kind = KIND_LABEL[f.mimeType] ?? f.mimeType;
  const when = f.modifiedTime ? `수정 ${formatDateTime(f.modifiedTime)}` : "";
  const owner = f.owners?.[0]?.displayName ? `  소유자: ${f.owners[0].displayName}` : "";
  return `${f.name}  (${kind}, ${when})${owner}\n  fileId: ${f.id}${f.webViewLink ? `\n  ${f.webViewLink}` : ""}`;
}

// ── 공유(권한) — 2026-11-10 요청(사용자: 회사 계정에 회의록 문서를 먼저 공유해 두기) ─────────────────────
// permissions.list·create·update·delete 는 drive 범위로 된다(이미 받은 범위 — 다시 연결 필요 없음).
// 안전장치: 특정 사용자(type user) 한 명에게만. 「링크가 있는 모든 사용자」(anyone)·도메인(domain)·그룹은 만들지 않고, 소유권 넘기기(owner)도 하지 않는다.

export const SHARE_ROLES = ["reader", "commenter", "writer"] as const;
export type ShareRole = (typeof SHARE_ROLES)[number];
export const ROLE_LABEL: Record<string, string> = { owner: "소유자", organizer: "관리자", fileOrganizer: "콘텐츠 관리자", writer: "편집", commenter: "댓글", reader: "보기" };

export interface DrivePermission {
  id: string;
  type: "user" | "group" | "domain" | "anyone" | string;
  role: string;
  emailAddress?: string;
  displayName?: string;
  domain?: string;
  deleted?: boolean;
  /** 공유 드라이브·상위 폴더에서 이어받은 권한인지 */
  permissionDetails?: { inherited?: boolean; inheritedFrom?: string; role?: string }[];
}

const PERM_FIELDS = "id,type,role,emailAddress,displayName,domain,deleted,permissionDetails";

export async function listPermissions(api: GoogleApi, fileId: string): Promise<DrivePermission[]> {
  const out: DrivePermission[] = [];
  let pageToken: string | undefined;
  do {
    const r = await api.get<{ permissions?: DrivePermission[]; nextPageToken?: string }>(`${BASE}/files/${enc(fileId)}/permissions`, {
      query: { fields: `nextPageToken,permissions(${PERM_FIELDS})`, pageSize: 100, supportsAllDrives: true, pageToken },
    });
    out.push(...(r.permissions ?? []));
    pageToken = r.nextPageToken;
  } while (pageToken);
  return out;
}

/** 이메일 비교(대소문자 무시, 앞뒤 공백 무시) */
export const sameEmail = (a: string | undefined, b: string) => !!a && a.trim().toLowerCase() === b.trim().toLowerCase();

/** 그 사람(type user)의 권한 */
export const userPermission = (perms: DrivePermission[], email: string) => perms.find((p) => p.type === "user" && !p.deleted && sameEmail(p.emailAddress, email));

/** 사람이 읽을 한 줄: 「taekwang@x.com (사용자) — 편집」, 링크 공개 등도 그대로 보여 준다(만들지는 않음) */
export function describePermission(p: DrivePermission): string {
  const who =
    p.type === "anyone" ? "링크가 있는 모든 사용자" : p.type === "domain" ? `도메인 ${p.domain ?? ""} 전체` : `${p.emailAddress ?? "(주소 없음)"}${p.displayName ? ` (${p.displayName})` : ""}${p.type === "group" ? " [그룹]" : ""}`;
  const inherited = p.permissionDetails?.some((d) => d.inherited) ? " · 상위 폴더·공유 드라이브에서 이어받음" : "";
  return `${who} — ${ROLE_LABEL[p.role] ?? p.role}${inherited}`;
}

/** 한 사람에게 공유(type user 만). notify 면 Google 이 알림 메일을 보낸다(message 는 그 메일에 붙는 글) */
export function createUserPermission(api: GoogleApi, fileId: string, p: { email: string; role: ShareRole; notify: boolean; message?: string | undefined }) {
  return api.request<DrivePermission>("POST", `${BASE}/files/${enc(fileId)}/permissions`, {
    query: { sendNotificationEmail: p.notify, ...(p.notify && p.message ? { emailMessage: p.message } : {}), supportsAllDrives: true, fields: PERM_FIELDS },
    json: { type: "user", role: p.role, emailAddress: p.email.trim() },
  });
}

export function updatePermissionRole(api: GoogleApi, fileId: string, permissionId: string, role: ShareRole) {
  return api.request<DrivePermission>("PATCH", `${BASE}/files/${enc(fileId)}/permissions/${enc(permissionId)}`, {
    query: { supportsAllDrives: true, fields: PERM_FIELDS },
    json: { role },
  });
}

export function deletePermission(api: GoogleApi, fileId: string, permissionId: string) {
  return api.request<void>("DELETE", `${BASE}/files/${enc(fileId)}/permissions/${enc(permissionId)}`, { query: { supportsAllDrives: true } });
}
