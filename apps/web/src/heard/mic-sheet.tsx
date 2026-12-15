// 「마이크」 시트(O-59): 들은 것 상태 줄을 누르면 반 시트로 연다. 지금까지 첫 화면에 펼쳐 있던 마이크 줄(mics.tsx MicList — 목록·상태 점·
// 고르기·자동으로·허용·이 브라우저 켜기)을 그대로 옮기고, 아래에 「마이크 연결하기 · 듣기 설정」 낱말을 둔다.
// 시트 위 시트 금지(design.md) — 낱말을 누르면 이 시트를 닫고 그 시트를 연다.
import { Sheet, WordLinks } from "../design/index.ts";
import { t as tr, useT } from "../i18n.ts";
import { MicList, type MicListProps } from "./mics.tsx";

export function MicSheetBody(p: Omit<MicListProps, "defaultOpen" | "onConnect"> & { onConnect: () => void; onSettings: () => void }) {
  useT();
  return (
    <div className="hp-micsheet">
      <MicList {...p} defaultOpen />
      <WordLinks className="hp-micsheet__foot" items={[{ label: tr("heard.connectMic"), onClick: p.onConnect }, { label: tr("heard.listenSettings"), onClick: p.onSettings }]} />
    </div>
  );
}

export function MicSheet({ open, onClose, ...p }: Omit<MicListProps, "defaultOpen" | "onConnect"> & { open: boolean; onClose: () => void; onConnect: () => void; onSettings: () => void }) {
  useT();
  return (
    <Sheet open={open} onClose={onClose} title={tr("heard.mic")} detent="half">
      <MicSheetBody {...p} />
    </Sheet>
  );
}
