// 코드 세션 모델 바꾸기(2026-11-10 「OTTO 앱 코드 세션에서 모델 변경」): 세션 머리 메타 줄 끝의 지금 모델 글자 → 이 시트.
// 답(11-10): 그 세션만(새 세션 기본값은 그대로) · Opus·Fable·Sonnet·Haiku · 대화 도중 확인은 여기서 미리 알리고 OTTO 가 「예」.
// core POST /api/cc/sessions/:host/:id/model → relay 가 /model 선택 창에서 고르고 s(@otto/shared cc-model.ts). 몇 초 걸린다.
// 11-12 판 고르기: 같은 종류에 판이 여럿(Fable 5.2·5.1 — 실측)이라 종류만으론 Fable 5.1 에서 5.2 로 못 갔다. core 가 선택 창의 판 줄(rows)을 알고
// relay 가 판 이름으로 고를 수 있으면(pickable) 판마다 한 줄씩 보이고 그 이름 그대로 고른다. 아니면 예전처럼 종류 넷.
import { useEffect, useState } from "react";
import { familyOf, MODEL_FAMILIES, MODEL_FAMILY_LABEL, type ModelFamily } from "@otto/shared/cc-model";
import { api, AuthError, type CcSession } from "../api.ts";
import { toast } from "../ui/index.ts";
import { Sheet } from "../design/index.ts";
import { ChoiceBody, MenuLine } from "./session-sheets.tsx";
import { t, useT } from "../i18n.ts";

/** 고르는 줄 아래 한 줄(Claude Code 선택 창 설명을 옮김) */
const FAMILY_HINT: Record<ModelFamily, string> = {
  get opus() { return t("session.modelSheetHintOpus"); },
  get fable() { return t("session.modelSheetHintFable"); },
  get sonnet() { return t("session.modelSheetHintSonnet"); },
  get haiku() { return t("session.modelSheetHintHaiku"); },
};

/** 지금 못 바꾸는 까닭(바꿀 수 있으면 null) — core setModel 과 같은 규칙 + relay 끊김 */
export function modelBlock(s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected"> & { agent?: string | undefined }): string | null {
  if (s.state === "ended") return t("session.modelSheetBlockEnded");
  if (!s.viaHerdr && !s.agent) return t("session.modelSheetBlockHerdr");
  if (!s.hostConnected) return t("session.modelSheetBlockRelay");
  if (s.state === "needs_attention") return t("session.modelSheetBlockAttention");
  if (s.state === "working") return t("session.modelSheetBlockWorking");
  return null;
}

export function ModelSheet({ open, s, onClose, onChanged, onError, initialLabels = {}, initialRows = [] }: { open: boolean; s: CcSession; onClose: () => void; onChanged: () => void; onError: (e: unknown) => void; initialLabels?: Partial<Record<ModelFamily, string>>; initialRows?: string[] }) {
  const t = useT();
  /** 바꾸는 중인 줄(종류 또는 판 이름) */
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // 종류별 버전 이름(「Opus 5.5」 — 11-10 「모델 버전도 표시」). 못 받으면 종류 이름만
  const [labels, setLabels] = useState<Partial<Record<ModelFamily, string>>>(initialLabels);
  /** 판 줄 전부(창 순서) — core 가 알고 relay 가 판으로 고를 수 있을 때만 */
  const [rows, setRows] = useState<string[]>(initialRows);
  /** relay 가 판 이름으로 고를 수 있나 — 판 줄을 아직 모를 때(앱에서 한 번도 안 바꿈)도 종류 줄의 판 이름(「Fable 5.2」)을 그대로 보낸다 */
  const [pickable, setPickable] = useState(initialRows.length > 0);
  useEffect(() => {
    if (!open) return;
    setProblem(null);
    let live = true;
    api.ccModels().then(
      (r) => {
        if (!live) return;
        setLabels(r.labels ?? {});
        setPickable(!!r.pickable);
        setRows(r.pickable && r.rows?.length ? r.rows : []);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [open]);
  const block = modelBlock(s);
  const pick = async (f: ModelFamily, label?: string) => {
    if (busy || block) return;
    setBusy(label ?? f);
    setProblem(null);
    try {
      const r = await api.ccModel(s.host, s.sessionId, f, label);
      onClose();
      onChanged();
      toast(r.changed ? t("session.modelSheetChanged", { model: r.model }) : t("session.modelSheetAlready", { model: r.model }), { tone: "success", body: t("session.modelSheetToastBody"), timeout: 3500 });
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} eyebrow={t("session.modelSheetEyebrow")} title={s.model ?? t("session.modelSheetTitle")} halfAt={0.68} within>
      <ModelChoices s={s} labels={labels} rows={rows} pickable={pickable} busy={busy} problem={problem} onPick={(f, label) => void pick(f, label)} />
    </Sheet>
  );
}

/** 모델 시트 안(시험이 그대로 그린다): 판 줄을 알면 판마다 한 줄, 아니면 종류 넷. 지금 줄은 「지금」으로 막힌다 */
export function ModelChoices({
  s,
  labels = {},
  rows = [],
  pickable = rows.length > 0,
  busy = null,
  problem = null,
  onPick,
}: {
  s: CcSession;
  labels?: Partial<Record<ModelFamily, string>>;
  rows?: string[];
  pickable?: boolean;
  busy?: string | null;
  problem?: string | null;
  onPick: (f: ModelFamily, label?: string) => void;
}) {
  const t = useT();
  const nameOf = (f: ModelFamily) => labels[f] ?? MODEL_FAMILY_LABEL[f];
  const block = modelBlock(s);
  const now = familyOf(s.model);
  return (
    <ChoiceBody
      label={t("session.modelSheetLabel")}
      note={t("session.modelSheetNote")}
      block={block}
      problem={problem}
      more={t("session.modelSheetMore")}
    >
      {rows.length
        ? rows.map((label) => {
            const f = familyOf(label)!;
            const cur = s.model === label;
            return <MenuLine key={label} label={label} hint={FAMILY_HINT[f]} current={cur} aside={busy === label ? t("session.modelSheetChanging") : undefined} disabled={!!block || !!busy || cur} onClick={() => onPick(f, label)} />;
          })
        : MODEL_FAMILIES.map((f) => {
            const cur = now === f;
            return (
              <MenuLine
                key={f}
                label={cur && s.model ? s.model : nameOf(f)}
                hint={FAMILY_HINT[f]}
                current={cur}
                aside={busy === f ? t("session.modelSheetChanging") : undefined}
                disabled={!!block || !!busy || cur}
                onClick={() => onPick(f, pickable && /\d/.test(nameOf(f)) ? nameOf(f) : undefined)}
              />
            );
          })}
    </ChoiceBody>
  );
}
