// 기기(O-120 3단계) — core(machines/)와 웹(machines/)이 주고받는 모양. 설계: docs/ref/own-terminal.md §4.
// 열쇠 내용과 비밀번호는 어디에도 없다. 열쇠는 파일 경로로만 가리킨다.

/** OTTO 가 도는 이 맥의 id. 늘 첫 기기다 */
export const MACHINE_SELF = "self";
/** 넣은 기기의 id. 밑줄이 있어 테일넷 이름([a-z0-9-])과 겹치지 않는다 */
export const MACHINE_ID = /^m_[a-z0-9]{10}$/;

export type MachineAuth = { kind: "key"; path: string } | { kind: "agent" } | { kind: "config"; alias: string };
export type MachineAuthKind = MachineAuth["kind"];

/**
 * 상태. connected·connecting·away·blocked 는 설계의 네 낱말(연결됨 · 연결하는 중 · 잠듦이나 꺼짐 · 막힘).
 * 아직 설치하지 않은 기기는 붙들 연결이 없다: ready 는 닿는다(들어갈 수 있음), unchecked 는 아직 모른다.
 */
export type MachineState = "connected" | "connecting" | "away" | "blocked" | "ready" | "unchecked";

/** 막히거나 닿지 않는 까닭 */
export const MACHINE_REASONS = [
  "unreachable",
  "name_unknown",
  "timeout",
  /** 답은 했는데 바로 끊음 — sshd 가 거듭된 실패 뒤 잠시 받지 않을 때 등 */
  "dropped",
  "auth_denied",
  "key_missing",
  "key_locked",
  "key_perms",
  "hostkey_unknown",
  "hostkey_changed",
  "jump_failed",
  "forward_refused",
  "gateway_ports",
  "loopback_unknown",
  "off",
  "other",
] as const;
export type MachineReason = (typeof MACHINE_REASONS)[number];

export interface MachineFail {
  reason: MachineReason;
  /** 경유 기기에서 막혔으면 그 기기 id */
  via?: string;
  /** 경유 기기에서 막힌 까닭 */
  viaReason?: MachineReason;
  /** reason 이 other 일 때 ssh 가 낸 마지막 줄(짧게, 제어 글자 없이) */
  detail?: string;
}

export interface MachineFingerprint {
  /** ssh-ed25519 … */
  type: string;
  /** SHA256:… */
  sha256: string;
}

export interface MachineFacts {
  at: number;
  os: string;
  osVersion: string;
  arch: string;
  /** node 판(v25.8.2). 없으면 null */
  node: string | null;
  /** 설치된 코딩 CLI — @otto/shared/agents 의 id */
  clis: string[];
  /** 리눅스: 로그아웃해도 내 프로그램이 남는가(systemd linger). 꺼져 있으면 ssh 가 끊길 때 세션이 죽는다. 맥이나 모를 때는 null */
  linger: boolean | null;
}

/** relay·지킴이를 설치한 결과(설치 작업이 채운다) */
export interface MachineInstalled {
  /** relay 이름(relay_hosts.name) — 세션의 host 와 같다 */
  host: string;
  version: string;
  /** 설치할 때 만든 기기 id. relay 가 hello 에 싣고, 다르면 hub 가 거절한다 */
  machineId: string;
  /** 그 기기의 127.0.0.1 에서 hub 로 이어지는 포트 */
  port: number;
  at: number;
}

export interface MachineView {
  id: string;
  name: string;
  self: boolean;
  address: string;
  port: number;
  user: string;
  auth: MachineAuth;
  group: string;
  jump: string | null;
  /** 사용자가 확인한 지문 */
  fingerprints: MachineFingerprint[];
  installed: Omit<MachineInstalled, "machineId"> | null;
  state: MachineState;
  fail: MachineFail | null;
  /** 이 기기 세션의 host 이름들(세션 수는 웹이 센다) */
  hosts: string[];
  facts: MachineFacts | null;
  /** 내 테일넷의 맥이면 그 이름 — 「원격 접속」의 화면 보기와 잇는다 */
  tailnet: string | null;
}

export interface MachineList {
  machines: MachineView[];
  /** 설치를 할 수 있는 판인가. 아니면 「설치」 단추는 까닭을 보인다 */
  installer: boolean;
  /** ssh 를 부를 수 있는가(시험·미리 보기에서는 false) */
  ssh: boolean;
}

export interface MachineSources {
  /** 아직 넣지 않은 내 테일넷의 맥 */
  tailnet: { id: string; name: string; address: string; user: string; online: boolean }[];
  /** ~/.ssh/config 의 Host. taken 은 이미 넣은 것 */
  config: { alias: string; address: string; port: number; user: string; jump: string | null; taken: boolean }[];
  /** ~/.ssh 의 열쇠(경로와 종류만) */
  keys: { path: string; type: string }[];
}

/** 넣기·고치기에 보내는 값 */
export interface MachineInput {
  name: string;
  address: string;
  port: number;
  user: string;
  auth: MachineAuth;
  group: string;
  jump: string | null;
}

/** 넣기가 막힌 칸. 화면이 그 칸 아래에 글을 붙인다 */
export type MachineField = "name" | "address" | "port" | "user" | "key" | "alias" | "group" | "jump";

export interface MachineScan {
  fingerprints: MachineFingerprint[];
  /** same 확인한 것과 같다 · new 처음 · changed 바뀌었다 */
  match: "same" | "new" | "changed";
}

export type MachineCheck = { ok: true; facts: MachineFacts | null } | { ok: false; fail: MachineFail };
