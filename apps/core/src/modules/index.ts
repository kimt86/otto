// 모듈 등록 목록. 뒤 단위는 제 모듈 파일(modules/<이름>.ts)을 만들고 여기에 한 줄만 더한다(docs/migration.md §7 머리).
// 순서 = setup·routes·background 를 부르는 순서. 바탕(base)이 맨 앞.
import type { OttoModule } from "../core.ts";
import { baseModule } from "./base.ts";

export const MODULES: OttoModule[] = [
  baseModule,
];
