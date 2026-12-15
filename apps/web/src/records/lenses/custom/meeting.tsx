// 회의록 한 장(O-64) — 「회의록 · 회의록」·「회의록 · 액션 아이템」을 합친 「회의록」 렌즈(core DB v46, spec.meeting)의 펼친 줄.
//   머리 caption: 날짜 칸 밖 짧은 칸(장소·참석자 …) · 글 칸(안건·결정사항 …)은 label + 본문 · 액션 아이템은 할 일 줄(누르면 끝남 표시를 바꿔 바로 저장)
//   · 회의 전문(doc 칸)은 접어 두고 「전문 펼치기」. 칸 고치기는 「고치기」(내가 만든 렌즈의 칸 고치기 판 그대로).
// 액션 아이템 칸 값은 마크다운 할 일 줄 「- [ ] 할 일 (담당 가, 마감 …)」 — core 마이그레이션이 만든 꼴이고 칸 고치기 판에서도 글로 고칠 수 있다.
import { useState, type ReactNode } from "react";
import { WordLink, WordLinks } from "../../../design/words.tsx";
import { customApi, type CustomRowData, type CustomSpecInfo } from "../../extra-api.ts";
import { lensChanged } from "../../writing/lens-kit.ts";
import { useT } from "../../../i18n.ts";

export const isMeetingSpec = (spec: CustomSpecInfo) => spec.meeting === true && spec.cols.some((c) => c.key === "actions");

export interface ActionLine {
  /** 할 일 줄이면 끝남 여부, 그냥 글 줄이면 null */
  done: boolean | null;
  text: string;
  /** 끝 괄호(「담당 가, 마감 2030-01-08」) */
  sub: string;
}

const CHECK = /^(\s*[-*]\s+)\[( |x|X)\]\s?(.*)$/;

/** 액션 아이템 글 → 줄 */
export function parseActions(text: string): ActionLine[] {
  return text
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => {
      const m = l.match(CHECK);
      const body = (m ? m[3]! : l.replace(/^\s*[-*]\s+/, "")).trim();
      const tail = body.match(/^(.*?)\s*\(([^()]*)\)$/);
      return { done: m ? m[2] !== " " : null, text: tail ? tail[1]! : body, sub: tail ? tail[2]! : "" };
    });
}

/** i 번째 할 일 줄의 끝남 표시를 바꾼 글(할 일 줄만 센다 — 그냥 글 줄은 건너뜀) */
export function toggleAction(text: string, i: number): string {
  let k = -1;
  return text
    .split("\n")
    .map((l) => {
      if (!l.trim()) return l;
      k++;
      if (k !== i) return l;
      const m = l.match(CHECK);
      return m ? `${m[1]}[${m[2] === " " ? "x" : " "}] ${m[3]}` : l;
    })
    .join("\n");
}

export function actionCount(text: string): { open: number; done: number } {
  const xs = parseActions(text).filter((a) => a.done !== null);
  return { open: xs.filter((a) => !a.done).length, done: xs.filter((a) => a.done).length };
}

const valueText = (v: unknown): string => (Array.isArray(v) ? v.join(", ") : v === null || v === undefined ? "" : String(v));

export function MeetingRecord({ appId, spec, row, onDone, onDelete, form }: { appId: number; spec: CustomSpecInfo; row: CustomRowData; onDone(): void; onDelete?(): void; form: (close: () => void) => ReactNode }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [actions, setActions] = useState(valueText(row.data.actions));
  const [full, setFull] = useState(false);
  const [err, setErr] = useState(false);
  if (editing) return <>{form(() => setEditing(false))}</>;
  const titleKey = spec.record?.title?.match(/^\{([^{}]+)\}$/)?.[1];
  const visible = spec.cols.filter((c) => !c.hidden && c.key !== "actions" && c.key !== spec.date && c.key !== titleKey);
  const short = visible.filter((c) => c.kind !== "longtext" && c.kind !== "doc" && valueText(row.data[c.key]).trim());
  const long = visible.filter((c) => c.kind === "longtext" && valueText(row.data[c.key]).trim());
  const doc = visible.find((c) => c.kind === "doc" && valueText(row.data[c.key]).trim());
  const lines = parseActions(actions);
  let checkIndex = -1;
  const toggle = async (i: number) => {
    const before = actions;
    const next = toggleAction(actions, i);
    setActions(next);
    setErr(false);
    try {
      await customApi.patchRow(appId, row.id, { actions: next });
      lensChanged(`c-${appId}`);
    } catch {
      setActions(before);
      setErr(true);
    }
  };
  return (
    <div className="meet">
      {short.length > 0 && (
        <p className="t-caption meet__meta">
          {short.map((c) => `${c.header} ${valueText(row.data[c.key])}`).join(" · ")}
        </p>
      )}
      {long.map((c) => (
        <section key={c.key} className="meet__part">
          <p className="t-label meet__label">{c.header}</p>
          <p className="t-body meet__text">{valueText(row.data[c.key])}</p>
        </section>
      ))}
      {lines.length > 0 && (
        <section className="meet__part" aria-label={t("records.meetingActions")}>
          <p className="t-label meet__label">{t("records.meetingActions")}</p>
          <ul className="meet__acts">
            {lines.map((a, i) => {
              if (a.done === null)
                return (
                  <li key={i} className="meet__act meet__act--plain">
                    <span className="t-body">{a.text}</span>
                  </li>
                );
              const k = ++checkIndex;
              return (
                <li key={i} className={`meet__act${a.done ? " meet__act--done" : ""}`}>
                  <button type="button" className="meet__check" role="checkbox" aria-checked={a.done} aria-label={t("records.meetingToggle", { item: a.text })} onClick={() => void toggle(k)}>
                    <span className="meet__box" aria-hidden="true" />
                    <span className="meet__act-body">
                      <span className="t-body meet__act-text">{a.text}</span>
                      {a.sub && <span className="t-caption meet__act-sub">{a.sub}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {err && <p className="t-caption t-seal">{t("records.meetingSaveFailed")}</p>}
        </section>
      )}
      {doc && (
        <section className="meet__part">
          <WordLink label={full ? t("records.meetingMinutesClose") : t("records.meetingMinutesOpen")} onClick={() => setFull((f) => !f)} />
          {full && <p className="t-body meet__text meet__doc">{valueText(row.data[doc.key])}</p>}
        </section>
      )}
      <WordLinks
        className="meet__acts-row"
        items={[
          { label: t("records.meetingEdit"), onClick: () => setEditing(true) },
          ...(onDelete ? [{ label: t("records.customDelete"), onClick: onDelete }] : []),
          { label: t("records.collapse"), onClick: onDone },
        ]}
      />
    </div>
  );
}
