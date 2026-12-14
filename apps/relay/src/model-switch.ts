// 코드 세션 모델 바꾸기(2026-11-10, @otto/shared cc-model.ts): 그 세션만.
// 11-12: 판 이름(label — 「Fable 5.2」)을 받으면 그 줄을 고른다. 종류만으로 고르면 같은 종류에 판이 여럿일 때(실측 2.1.316·322 둘 다 Fable 5.2·5.1·5)
//        지금이 Fable 5.1 이어도 「이미 그 모델」로 끝나 Fable 5.2 로 못 갔다. 답의 rows 는 선택 창의 판 줄 전부(창 순서).
//        옛 판 줄(Fable 5.1·Haiku 4.5·…)은 「▸ More models」 아래 접혀 있다(실측 2.1.322) — 판 이름이 보이는 줄에 없으면 그 줄로 가서 Enter(펼침)한 뒤 찾는다.
//        그 줄에 커서가 있으면 안내가 「Enter to expand」로 바뀌어 s 안내가 없다 → 옮기는 동안은 parseModelPicker(loose) 로 읽는다.
// 차례: `/model`(이름 없이) → 선택 창 → 고른 종류 줄로 화살표(줄이 안 보이면 한 칸씩 옮기며 다시 읽음) → 커서가 그 줄인지 보고 `s` → 「Switch model?」 확인이면 Yes 줄에서 Enter
//       → 「Set model to X for this session only」 를 보고 끝. 이미 그 모델(✔)이면 Esc 로 창만 닫는다.
// 선택 창이 안 뜨면 Esc 를 보내지 않는다(세션이 일하는 중이면 Esc 가 하던 일을 멈춘다). 창이 뜬 뒤 막히면 Esc 로 창을 닫고 까닭을 돌려준다.
// Enter 는 쓰지 않는다 — 선택 창의 Enter 는 새 세션 기본값까지 바꾼다(확인 창의 Yes 만 Enter).
import { familyOf, familyOrder, isModelPicker, MODEL_FAMILY_LABEL, parseModelPicker, parseMoreRow, parseSwitchConfirm, sessionOnlyResult, type ModelFamily, type PickerRow } from "@otto/shared";
import { t as tr } from "./i18n.ts";

export interface ModelPane {
  prompt(pane: string, text: string): Promise<void>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
  readVisible(pane: string): Promise<string>;
}

export interface ModelTiming {
  /** 창이 뜨거나 바뀌기를 기다리는 최대 시간(단계마다) */
  waitMs: number;
  pollMs: number;
}
const TIMING: ModelTiming = { waitMs: 5000, pollMs: 150 };
/** 커서를 옮기는 키 수 상한(목록은 Default·넷·More models 정도) */
const MAX_MOVES = 16;

/** labels: 선택 창에서 본 종류별 줄 이름(「Opus 5.5」…) — core 가 시트에 버전을 보이려고 기억한다(11-10) */
export type ModelSwitchResult = { ok: true; model: string; changed: boolean; labels: string[]; rows: string[] } | { ok: false; error: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function switchModel(io: ModelPane, pane: string, family: ModelFamily, t: ModelTiming = TIMING, label?: string): Promise<ModelSwitchResult> {
  const name = label ?? MODEL_FAMILY_LABEL[family];
  /** 이 줄이 고르려는 줄인가: 판 이름이 있으면 그 이름 그대로, 없으면 그 종류의 첫 줄 */
  const wanted = (r: PickerRow) => (label ? r.label === label : r.family === family);
  /** 화면을 읽어 pick 이 값을 낼 때까지(최대 waitMs) */
  const until = async <T>(pick: (screen: string) => T | null): Promise<T | null> => {
    const end = Date.now() + t.waitMs;
    for (;;) {
      const v = pick(await io.readVisible(pane));
      if (v !== null) return v;
      if (Date.now() >= end) return null;
      await sleep(t.pollMs);
    }
  };
  const close = async (error: string): Promise<ModelSwitchResult> => {
    // 창이 아직 떠 있을 때만 Esc(창이 이미 닫혔으면 Esc 가 세션 쪽으로 간다)
    const s = await io.readVisible(pane).catch(() => "");
    if (isModelPicker(s) || parseSwitchConfirm(s)) await io.sendKeys(pane, ["esc"]).catch(() => {});
    return { ok: false, error };
  };

  await io.prompt(pane, "/model");
  const first = await until(parseModelPicker);
  if (!first) return { ok: false, error: tr("relay.modelNoPicker") };
  // 커서를 그 종류 줄로. 좁은 칸이면 목록이 몇 줄만 보여(「… +4 models」) 줄이 안 보이면 한 칸씩 아래로 옮기며 다시 읽는다
  let rows: PickerRow[] = first;
  const seen = new Map<string, string>();
  /** 본 판 줄 전부(번호 순) */
  const all = new Map<number, string>();
  const note = (rs: readonly PickerRow[]) => {
    for (const r of rs) {
      if (r.family && !seen.has(r.family)) seen.set(r.family, r.label);
      if (r.family) all.set(r.n, r.label);
    }
  };
  const rowsSeen = () => [...all.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  note(first);
  let moved = 0;
  /** 「More models」를 펼쳤나(한 번만) */
  let expanded = false;
  for (;;) {
    const cur: PickerRow | undefined = rows.find((r) => r.cursor);
    if (cur && wanted(cur)) {
      if (cur.current) {
        await io.sendKeys(pane, ["esc"]);
        return { ok: true, model: cur.label, changed: false, labels: [...seen.values()], rows: rowsSeen() };
      }
      break;
    }
    if (moved >= MAX_MOVES) return close(tr("relay.modelRowMissing", { name }));
    const screenNow = await io.readVisible(pane);
    const more = parseMoreRow(screenNow);
    // 판 이름을 보이는 줄에서 못 찾았고 「More models」가 접혀 있으면 → 그 줄에 커서를 두고 Enter(펼침 — 모델을 정하지 않는다)
    if (label && !rows.some(wanted) && more && !more.expanded && !expanded) {
      if (more.cursor) {
        await io.sendKeys(pane, ["enter"]);
        expanded = true;
        const next = await until((sc) => (parseMoreRow(sc)?.expanded ? parseModelPicker(sc, true) : null));
        if (!next) return close(tr("relay.modelMoreFailed"));
        rows = next;
        note(next);
        continue;
      }
      // More 줄은 보이는 줄 맨 아래 다음 — 아래로 한 칸씩
      await io.sendKeys(pane, ["down"]);
      moved++;
      const before = cur ? `${cur.n}` : "";
      const next = await until((sc) => {
        const m = parseMoreRow(sc);
        if (m?.cursor) return parseModelPicker(sc, true) ?? [];
        const r = parseModelPicker(sc, true);
        const c = r?.find((x: PickerRow) => x.cursor);
        return r && c && `${c.n}` !== before ? r : null;
      });
      if (!next) return close(tr("relay.modelMoveFailed", { name }));
      rows = next;
      note(next);
      continue;
    }
    const target = rows.find(wanted);
    // 둘 다 보이면 줄 차이만큼. 그 줄이 안 보이면: 종류로 고를 땐 목록 차례(Default·Opus·Fable·Sonnet·Haiku)로, 판 이름으론 아래로 한 칸씩(옛 판은 아래쪽에 있다)
    const delta = cur && target ? rows.indexOf(target) - rows.indexOf(cur) : !label && cur && familyOrder(cur.family) > familyOrder(family) ? -1 : 1;
    const keys = Array.from({ length: Math.abs(delta) }, () => (delta > 0 ? "down" : "up"));
    await io.sendKeys(pane, keys);
    moved += keys.length;
    const before = cur ? `${cur.n}` : "";
    const next = await until((sc) => {
      const r = parseModelPicker(sc, true);
      const c = r?.find((x: PickerRow) => x.cursor);
      return r && c && `${c.n}` !== before ? r : null;
    });
    if (!next) return close(tr("relay.modelMoveFailed", { name }));
    rows = next;
    note(next);
  }
  await io.sendKeys(pane, ["s"]);

  // 결과 줄 또는 확인 창(한 번만 Yes). 결과는 창이 다 닫히고 고른 종류의 「for this session only」 일 때만 —
  // s 를 누른 직전 화면엔 앞서 바꾼 결과 줄이 남아 있다(실측: 앞 결과를 이번 것으로 읽었음)
  const finished = (s: string): string | null => {
    if (isModelPicker(s) || parseSwitchConfirm(s)) return null;
    const done = sessionOnlyResult(s);
    return done && (label ? done === label : familyOf(done) === family) ? done : null;
  };
  let confirmed = false;
  const outcome = await until((s) => {
    const done = finished(s);
    if (done) return { done };
    const c = parseSwitchConfirm(s);
    if (c && !confirmed) return { confirm: c };
    return null;
  });
  if (!outcome) return close(tr("relay.modelNoConfirm"));
  if ("done" in outcome) return { ok: true, model: outcome.done, changed: true, labels: [...seen.values()], rows: rowsSeen() };
  if (!outcome.confirm.yesCursor) return close(tr("relay.modelNoYes"));
  confirmed = true;
  await io.sendKeys(pane, ["enter"]);
  const done = await until(finished);
  if (!done) return close(tr("relay.modelNoConfirm"));
  return { ok: true, model: done, changed: true, labels: [...seen.values()], rows: rowsSeen() };
}
