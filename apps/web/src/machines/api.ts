// 기기(O-120) API — core modules/machines.ts. 막힌 까닭(어느 칸인지, 이미 있는 기기의 id)을 화면이 써야 해서 400·409 의 본문을 그대로 돌려준다.
import type { InstallPlanResult, MachineCheck, MachineFail, MachineField, MachineInput, MachineList, MachineScan, MachineSources } from "@otto/shared/machines";
import { call, ConflictError } from "../api.ts";

const at = (id: string, what = "") => `/api/machines/${encodeURIComponent(id)}${what}`;
const post = (body?: unknown): RequestInit => ({ method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export interface SaveError {
  error: string;
  field?: MachineField;
  /** 이미 넣은 기기(error: exists) */
  id?: string;
  /** 경유로 쓰는 기기 이름들(error: used_as_jump) */
  names?: string[];
}
export type Saved = { ok: true; id: string } | ({ ok: false } & SaveError);

/** 400·409 를 값으로 */
async function orWhy<T>(run: Promise<T>): Promise<{ ok: true; value: T } | ({ ok: false } & SaveError)> {
  try {
    return { ok: true, value: await run };
  } catch (e) {
    if (!(e instanceof ConflictError)) throw e;
    const b = e.body as Partial<SaveError>;
    return { ...b, ok: false, error: typeof b.error === "string" ? b.error : "" };
  }
}

export const machinesApi = {
  list: () => call<MachineList>("/api/machines"),
  sources: () => call<MachineSources>("/api/machines/sources"),
  async save(id: string | null, v: MachineInput): Promise<Saved> {
    const r = await orWhy<{ id?: string }>(id ? call<{ id?: string }>(at(id), { method: "PUT", body: JSON.stringify(v) }) : call<{ id?: string }>("/api/machines", post(v)));
    return r.ok ? { ok: true, id: id ?? r.value.id ?? "" } : r;
  },
  remove: (id: string, keep: boolean) => orWhy(call(at(id, keep ? "?keep=1" : ""), { method: "DELETE" })),
  scan: (id: string) => call<{ ok: true; scan: MachineScan } | { ok: false; fail: MachineFail }>(at(id, "/scan"), post()),
  trust: (id: string, shown: string[], replace: boolean) => orWhy(call(at(id, "/trust"), post({ shown, replace }))),
  test: (id: string) => call<MachineCheck>(at(id, "/test"), post()),
  /** 열쇠 등록 한 줄을 채운 이 맥의 터미널. 비밀번호는 사용자가 거기에 친다 */
  keyTerm: (id: string) => call<{ host: string; pane: string }>(at(id, "/key-term"), post()),
  /** 설치하면 무엇을 어디에 넣는지. 아무것도 바꾸지 않는다 */
  plan: (id: string) => call<InstallPlanResult>(at(id, "/plan"), post()),
  /** 바로 답한다. 진행은 목록의 job·installFail 로 온다 */
  install: (id: string, version: string) => orWhy(call(at(id, "/install"), post({ version }))),
  uninstall: (id: string, allow: number | "any") => orWhy(call(at(id, "/uninstall"), post({ allow }))),
  /** 터미널을 연다. 이미 열린 것이 있으면 그 칸 */
  term: (id: string) => call<{ host: string; pane: string }>(at(id, "/term"), post()),
};
