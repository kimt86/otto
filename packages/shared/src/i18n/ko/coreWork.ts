// 자리 「coreWork」(core) 한국어 글 — 원본. 열쇠는 영어 camelCase, 값은 화면에 보이는 글 그대로. 규칙: packages/shared/src/i18n/index.ts·areas.ts, docs/decisions.md O-51 ②-2a.
// 이 자리는 커서(약 1,700줄) 갈래 파일 다섯으로 나눴다(ko/coreWork/*.ts). 열쇠 앞머리가 갈래 이름이라 겹치지 않는다.
// cc — 작업실 세션(cc/) · planChat — 계획 인터뷰 규칙·대본(plan/interview-rules·interview-brief·period·archive·fake-goal)
// planData — 계획 인터뷰 흐름·도구·측정·저장(plan/ 나머지) · records — 기록·사진·Google·달력 고르기 · work — 방(projects)·심부름(tasks)·보관함(vault)·영상(videos)·받아쓰기·앱
import cc from "./coreWork/cc.ts";
import planChat from "./coreWork/planChat.ts";
import planData from "./coreWork/planData.ts";
import records from "./coreWork/records.ts";
import work from "./coreWork/work.ts";

export default { ...cc, ...planChat, ...planData, ...records, ...work } as const;
