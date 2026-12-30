// 모듈 등록 목록. 뒤 단위는 제 모듈 파일(modules/<이름>.ts)을 만들고 여기에 한 줄만 더한다(docs/migration.md §7 머리).
// 순서 = setup·routes·background 를 부르는 순서. 바탕(base)이 맨 앞.
import type { OttoModule } from "../core.ts";
import { accountsModule } from "./accounts.ts";
import { agentModule } from "./agent.ts";
import { automationsModule } from "./automations.ts";
import { asideModule } from "./aside.ts";
import { asrModule } from "./asr.ts";
import { baseModule } from "./base.ts";
import { brainModule } from "./brain.ts";
import { briefingsModule } from "./briefings.ts";
import { candidatesModule } from "./candidates.ts";
import { ccModule } from "./cc.ts";
import { commandsModule } from "./commands.ts";
import { customAppsModule } from "./custom-apps.ts";
import { dailyModule } from "./daily.ts";
import { situationDaysModule } from "./situation-days.ts";
import { dispatchModule } from "./dispatch.ts";
import { g2Module } from "./g2.ts";
import { googleModule } from "./google.ts";
import { kakaotalkModule } from "./kakaotalk.ts";
import { geminiModule } from "./gemini.ts";
import { higgsfieldModule } from "./higgsfield.ts";
import { mcpModule } from "./mcp.ts";
import { projectsModule } from "./projects.ts";
import { photosModule } from "./photos.ts";
import { planModule } from "./plan.ts";
import { recordLinesModule } from "./record-lines.ts";
import { recordsModule } from "./records.ts";
import { recordsPeriodModule } from "./records-period.ts";
import { retentionModule } from "./retention.ts";
import { reviewsModule } from "./reviews.ts";
import { rhythmModule } from "./rhythm.ts";
import { setupModule } from "./setup.ts";
import { talksModule } from "./talks.ts";
import { todayModule } from "./today.ts";
import { todosModule } from "./todos.ts";
import { vaultModule } from "./vault.ts";
import { videosModule } from "./videos.ts";
import { voiceModule } from "./voice.ts";
import { workoutModule } from "./workout.ts";
import { phoneNotifyModule } from "./phone-notify.ts";
import { notifyLedgerModule } from "./notify-ledger.ts";
import { notifyReadsModule } from "./notify-reads.ts";
import { notifyRemindModule } from "./notify-remind.ts";
import { shareModule } from "./share.ts";
import { sourcesModule } from "./sources.ts";
import { pagesModule } from "./pages.ts";
import { boardsModule } from "./boards.ts";
import { screenModule } from "./screen.ts";
import { facesModule } from "./faces.ts";
import { liveModule } from "./live.ts";
import { remoteModule } from "./remote.ts";
import { machinesModule } from "./machines.ts";

export const MODULES: OttoModule[] = [
  baseModule,
  // 비서(U04) — 도구 레지스트리를 내주므로 도구를 등록하는 모듈들보다 앞에
  agentModule,
  // 두뇌(O-51 ①) — 역할별 모델 제공자 고름. 도구를 등록하지 않아 agent 뒤에 둔다(agent 는 런타임을 처음 쓸 때 services "brain" 을 찾고,
  // 한 번 묻기 부르는 곳들은 setup 뒤에야 모델을 부른다 — 전역 길잡이가 그 전에 들어감)
  brainModule,
  // Google(U05) — 도구를 agent 레지스트리에 넣으므로 agent 뒤
  googleModule,
  // 코드 세션(U09) — cc 도구를 agent 레지스트리에 넣으므로 agent 뒤
  ccModule,
  // 프로젝트 1급(U20) — cc 세션으로 프로젝트를 잇고 cc 도구 묶음에 cc_projects 를 붙이므로 cc 뒤
  projectsModule,
  // Claude 계정·사용량(U10) — cc 서비스·토큰 기록을 쓰므로 cc 뒤. 계정 자동 전환은 background(OTTO_BACKGROUND=off 면 안 돎)
  accountsModule,
  // 들은 것 받아쓰기(U11) — 입력창 받아쓰기·로컬 whisper/qwen·소리 분류. 자식 프로세스·빌드는 background(OTTO_BACKGROUND=off 면 안 부름)
  asrModule,
  // 들은 것 보관(U12) — 소리·자막·log.jsonl·DB 자막 보관 기한 정리. 타이머는 background(OTTO_BACKGROUND=off 면 안 돎), 기본 dry-run
  retentionModule,
  // 들은 것 대화 정리(U14) — listen 도구를 agent 레지스트리에 붙이므로 agent 뒤(F1-4 부터 google 을 쓰지 않음). 저절로 정리는 background(OTTO_BACKGROUND=off 면 모델을 안 부름)
  talksModule,
  // 안경 서비스(U14b) — 받아쓰기(asr)·대화 정리(talks)·기억(agent)·일정(google)·계정 열쇠(accounts)를 받아 조립하므로 그 뒤.
  // machine /g2/stream·/g2/app/*, web /api/g2/*·폰 마이크. 타이머·음악 찾기·기한·떠남은 background(OTTO_BACKGROUND=off 면 안 돎)
  g2Module,
  // 기록 core 1(U22) — 가계부·일기·캘린더·식사·독서·여행·메모 저장소·레지스트리·/api/records. 기록 앱을 더하는 모듈(U23·U25)은 이 뒤에
  recordsModule,
  // 할 일 core(U21) — 할 일 저장소·/api/todos·도구 묶음 todos(쓰기는 승인 서비스). projects 표·서비스를 쓰므로 projects 뒤
  todosModule,
  // 카카오톡(O-76) — 도구 묶음 kakaotalk 을 agent 레지스트리에 넣으므로 agent 뒤. 카카오톡 서버는 도구를 부를 때만 닿는다
  kakaotalkModule,
  // 후보함 + 들은 것 개편(U27) — 대화 정리 후보 → 후보함, 회의록 권함·회의 끝 프로젝트 권하기. todos·g2 서비스를 쓰므로 둘 뒤.
  // 정리 → 후보는 버스 구독(setup), 회의 알아채기는 background(OTTO_BACKGROUND=off 면 안 붙음)
  candidatesModule,
  // 기록 core 2(U23) — 운동(레지스트리에 더함·세트·주 횟수·/ingest/health)과 직접 만드는 앱. records 서비스를 쓰므로 그 뒤
  workoutModule,
  // iPhone 알림 입구(O-57 N5) — /ingest/notify·/api/phone-notify. 가계부 읽기(N6)가 records 를 쓰므로 records 뒤
  phoneNotifyModule,
  // iPhone 알림 → 가계부(O-57 N6~N8) — records·phone-notify·candidates 뒤
  notifyLedgerModule,
  // iPhone 알림 읽기 바탕(O-65 P0) — 가계부 결과를 읽은 뒤 종류·방·기한. phone-notify·notify-ledger·candidates 뒤
  notifyReadsModule,
  // 폰 공유(O-60) — /ingest/share(phone-notify 토큰)·비서 도구 reach. agent·phone-notify 뒤
  shareModule,
  customAppsModule,
  // 한 줄 갈라 넣기(U28) — records·workout·custom-apps(되돌리기)·candidates(kind=record 넣기)·agent(도구 묶음 records) 뒤.
  // 경로는 records 모듈이 /records/:app 앞에 붙인다(routes 는 모든 setup 뒤라 서비스가 이미 있음)
  recordLinesModule,
  // 기록 core 3(U24) — 비밀 보관함(암호문만, 열쇠 Keychain otto-vault-key)·도구 묶음 vault. records(한 줄)·agent(도구) 뒤
  vaultModule,
  // 기록 core 3(U24) — 사진 data/photos·rec_photos·/api/photos. 기록에 붙이기가 records 서비스를 쓰므로 records 뒤
  photosModule,
  // 기록을 날짜로 보기(O-64) — 하루·주·달·해 구간과 요약, /api/records/period. records·custom-apps·todos·photos·들은 것 표를 읽기만 하므로 그 뒤
  recordsPeriodModule,
  // 영상 글(U25) — 기록 레지스트리에 「영상 글」 앱을 더하므로 records 뒤. 영상 감시는 background(OTTO_BACKGROUND=off 면 안 돎)
  videosModule,
  // 계획 core(U26) — 목표·세는 법·진척·상한·인생 층·/api/plan. 기록(records·workout)·할 일·영상 글·프로젝트를 세고 권하므로 그 뒤
  planModule,
  // 맡긴 일(U34) — Aside 대화·대본·마스터 + 프로젝트 묶기, /api/aside/*. projects 표를 읽으므로 그 뒤. 폴링·가져오기는 background(OTTO_BACKGROUND=off 면 Aside 를 안 부름)
  asideModule,
  // 리듬·알림(U30) — 알림 엔진(ctx.notify) 위 스케줄러(브리핑·정리 시각·할 일 알림)·소식(Reporter)·/api/today/strip·/api/settings/rhythm.
  // todos·cc·agent 서비스를 부를 때 찾으므로 그 뒤. 스케줄러·소식 tick 은 background(OTTO_BACKGROUND=off 면 안 돎)
  rhythmModule,
  // 아침 브리핑·정리(U31) — rhythm 스케줄러의 초안 제공자를 바꾸고 /api/otto/briefing(바로 한 번)에 이으므로 rhythm 뒤. 재료 서비스는 부를 때 찾는다
  briefingsModule,
  // 리듬 2(U32) — 주 중반 점검(스케줄러 초안 제공자를 감쌈)·일정 전 준비(스케줄러 한 차례 일)·주/월 돌아보기(/api/plan/reviews).
  // rhythm·briefings(앞 제공자)·plan 뒤. google·agent(기억) 서비스는 부를 때 찾는다
  reviewsModule,
  // 매일 질문(O-29) — 아침·저녁 질문·밤 일기 초안·알게 된 것. rhythm 스케줄러에 일을 더하고 plan·records·agent(기억)를 부를 때 찾으므로 그 뒤
  dailyModule,
  // 하루 흐름(O-66) — 「지금 상황」 줄(g2 가 쌓음)을 밤 12시 지나 한 장으로. rhythm 스케줄러에 일을 더하므로 그 뒤
  situationDaysModule,
  // iPhone 알림 곧 끝나는 것·다시 알림(O-65 F·E) — notify-reads·rhythm 뒤. 사흘 전·급한 것 알림은 리듬 한 차례 일(OTTO_BACKGROUND=off 면 안 돎)
  notifyRemindModule,
  // 자동화(O-116) — 예약 문자 → 테니스 모임 등록·취소·환불, 코치 요청. kakaotalk·phone-notify·aside·agent 뒤. 30초 타이머는 background
  automationsModule,
  // 프로젝트에 시키기(U42a) — projects·cc·aside 서비스를 잇기만 하므로 그 뒤. 모델은 요청이 올 때만(cc 상황 줄과 같은 light 모델)
  dispatchModule,
  // 「오토야」 말 명령(U29) — 기록 한 줄·프로젝트·할 일·Google 행동 선언(reversible·undo)과 알림 엔진·안경 서비스(HUD 한 줄)를 잇는다.
  // records·record-lines·projects·todos·google·g2·agent 뒤. 경로 /api/commands*. 들은 것·입력칸·에이전트 「오토야」 턴은 부를 때 찾는다
  commandsModule,
  // 오늘 탭(U35a) — /api/today 한 장. briefings·plan·todos·candidates·records·projects·meetings·aside·google 을 읽기만 하므로 그 뒤
  todayModule,
  // 자료(세컨드 브레인 1단계, O-71) — 들은 것·기록·영상 글·알림·대화·공유를 sources 로 모아 낱말+뜻 찾기. agent(도구)·share(본문 넣는 곳)·videos 뒤,
  // mcp(sources_search 도구를 붙임) 앞. 모으기·벡터는 background(OTTO_BACKGROUND=off 면 안 돎)
  sourcesModule,
  // 주제 쪽(세컨드 브레인 2단계, O-72) — 자료·기억 사실·기록을 근거로 쓰고 고치는 쪽. sources(자료·문)·agent(도구·대화) 뒤,
  // mcp(pages_search·page_read·records_stats 도구를 붙임) 앞. 붙이기·밤 다시 쓰기는 background(OTTO_BACKGROUND=off 면 안 돎)
  pagesModule,
  // 화면(O-77) — 위쪽 탭·대화 안 문서. projects·pages 로 탭 이름을 풀고 agent 에 도구를 넣으므로 그 뒤. 저절로 올리는 탭은 background
  screenModule,
  // 대시보드(O-81) — OTTO 가 만든 대시보드와 모아 보기. 기록 표를 읽기만 하고 agent 에 도구를 넣으므로 records·agent 뒤
  boardsModule,
  // MCP 서버(U45) — g2(실시간·지난 대화)·todos·records 서비스를 읽기만 하므로 그 뒤. machine /mcp·web /api/mcp/tokens. 구독은 live_* 를 부를 때만
  mcpModule,
  // 음성 조작 말 풀기(O-37 V3) — /api/voice/interpret. 다른 서비스를 쓰지 않는다(모델 한 번 묻기만)
  voiceModule,
  // 힉스필드 크레딧(O-52) — /api/higgsfield. 다른 서비스를 쓰지 않는다. CLI 가 없거나 OTTO_BACKGROUND=off 면 {available:false}
  higgsfieldModule,
  // 제미나이 사용량(O-53) — /api/gemini. 힉스필드와 같은 규칙(CLI 가 없으면 {available:false})
  geminiModule,
  // 첫 실행 마법사·앱 안 설정(O-51 ②-1) — /api/setup*. brain(두뇌 준비)·주인 설정·앱 열쇠를 읽기만 하므로 맨 뒤
  setupModule,
  // LIVE 「흐름」(O-92) — 다른 모듈이 모아 둔 것을 읽기만 한다. 맨 뒤
  liveModule,
  // OTTO 말의 그림 재료(O-98) — 대화 길(agent routes)이 부를 때 찾는다
  facesModule,
  // 원격 접속(O-115) — /api/remote/*. 셸 표를 낼 때 cc 의 셸·relay 를 찾는다
  remoteModule,
  // 기기(O-120) — /api/machines*. 테일넷의 맥은 remote 에서, 셸·relay 는 cc 에서 부를 때 찾는다. 기기마다 ssh 하나를 붙드는 일은 background
  machinesModule,
];
