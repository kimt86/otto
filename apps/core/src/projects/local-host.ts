// core 가 도는 이 맥의 호스트 이름 — 프로젝트 폴더를 relay 없이 여기서 바로 읽어도 되는지(상태 문서·git log·원격 주소).
// 다른 기기의 경로는 이 맥에 같은 경로가 있어도 남의 폴더다. 그래서 확실할 때만 참이다:
//   붙은 relay 가운데 설치한 기기(machines)의 것이 아닌 것이 하나뿐이면 그것이 이 맥이다. 그 이름을 kv 에 남겨 이 맥의 relay 가 꺼진 동안에도 쓴다.
export const LOCAL_HOST_KEY = "projects.localHost";

export interface LocalHostDeps {
  getKv: (k: string) => string | null | undefined;
  setKv: (k: string, v: string) => void;
  /** 붙은 relay 의 호스트들 */
  connected: () => string[];
  /** 설치한 기기면 그 id, 아니면 null. 기기 모듈이 아직 없으면 undefined */
  machineIdOf: (host: string) => string | null | undefined;
}

export function localHostOf(d: LocalHostDeps): (host: string) => boolean {
  return (host) => {
    // 기기 표를 모르거나(켜는 중) 설치한 기기의 것이면 아니다
    if (d.machineIdOf(host) !== null) return false;
    const near = d.connected().filter((h) => d.machineIdOf(h) === null);
    const kept = d.getKv(LOCAL_HOST_KEY) || null;
    if (near.length === 1 && near[0] !== kept) {
      d.setKv(LOCAL_HOST_KEY, near[0]!);
      return host === near[0];
    }
    return host === kept;
  };
}
