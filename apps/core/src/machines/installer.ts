// 기기에 relay·지킴이를 설치하는 일의 약속. 구현은 다음 작업이 services 의 "machines.installer" 로 넣는다.
// 없으면 화면의 「설치」 자리에 까닭을 보인다. 사용자는 plan 을 본 뒤에 허락한다(docs/ref/own-terminal.md §4 「설치」).
import type { MachineInstalled } from "@otto/shared/machines";
import type { Machine } from "./model.ts";

/** 무엇을 어디에 넣는지 한 줄 */
export interface InstallItem {
  what: string;
  /** 그 기기의 경로나 등록 이름 */
  where: string;
}
export interface InstallPlan {
  version: string;
  items: InstallItem[];
}

export interface MachineInstaller {
  /** 아무것도 바꾸지 않고 무엇을 넣을지만 셈한다 */
  plan(m: Machine): Promise<InstallPlan>;
  /** 사용자가 plan 을 보고 허락한 뒤에만. machineId 는 model.ts newInstallId 로 만들어 그 기기의 relay 설정에 넣는다. 끝나면 service.setInstalled 로 적고, 그때부터 tunnel 이 연결을 붙든다 */
  install(m: Machine, onStep: (text: string) => void): Promise<MachineInstalled>;
  /** 넣은 것만 뺀다 */
  uninstall(m: Machine): Promise<void>;
}
