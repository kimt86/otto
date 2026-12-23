// 폰 「메뉴」 시트(O-100) — PC 왼쪽 단(contents-column.tsx)을 그대로 담는다. 아래 메뉴의 「메뉴」와 세션 화면 머리의 메뉴 단추(openPlaces)가 연다.
import { useEffect, type ReactNode } from "react";
import { Sheet } from "../design/sheet.tsx";
import { Wordmark } from "../design/otto-dot.tsx";
import { t, useT } from "../i18n.ts";
import { onPlacesOpen } from "./line-events.ts";

export function MenuSheet({ open, onOpen, onClose, children }: { open: boolean; onOpen: () => void; onClose: () => void; children: ReactNode }) {
  useT();
  useEffect(() => onPlacesOpen(onOpen), [onOpen]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        <span className="shell-menuhead" role="img" aria-label={t("shell.placesMenu")}>
          <Wordmark />
        </span>
      }
      detent="full"
    >
      {children}
    </Sheet>
  );
}
