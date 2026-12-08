// 모듈 등록 목록. 뒤 단위는 제 모듈 파일(modules/<이름>.ts)을 만들고 여기에 한 줄만 더한다(docs/migration.md §7 머리).
// 순서 = setup·routes·background 를 부르는 순서. 바탕(base)이 맨 앞.
import type { OttoModule } from "../core.ts";
import { accountsModule } from "./accounts.ts";
import { agentModule } from "./agent.ts";
import { asrModule } from "./asr.ts";
import { baseModule } from "./base.ts";
import { ccModule } from "./cc.ts";
import { googleModule } from "./google.ts";
import { recordsModule } from "./records.ts";
import { retentionModule } from "./retention.ts";

export const MODULES: OttoModule[] = [
  baseModule,
  // 비서(U04) — 도구 레지스트리를 내주므로 도구를 등록하는 모듈들보다 앞에
  agentModule,
  // Google(U05) — 도구를 agent 레지스트리에 넣으므로 agent 뒤
  googleModule,
  // 코드 세션(U09) — cc 도구를 agent 레지스트리에 넣으므로 agent 뒤
  ccModule,
  // Claude 계정·사용량(U10) — cc 서비스·토큰 기록을 쓰므로 cc 뒤. 계정 자동 전환은 background(OTTO_BACKGROUND=off 면 안 돎)
  accountsModule,
  // 들은 것 받아쓰기(U11) — 입력창 받아쓰기·로컬 whisper/qwen·소리 분류. 자식 프로세스·빌드는 background(OTTO_BACKGROUND=off 면 안 부름)
  asrModule,
  // 들은 것 보관(U12) — 소리·자막·log.jsonl·DB 자막 보관 기한 정리. 타이머는 background(OTTO_BACKGROUND=off 면 안 돎), 기본 dry-run
  retentionModule,
  // 기록 core 1(U22) — 가계부·일기·캘린더·식사·독서·여행·메모 저장소·레지스트리·/api/records. 기록 앱을 더하는 모듈(U23·U25)은 이 뒤에
  recordsModule,
];
