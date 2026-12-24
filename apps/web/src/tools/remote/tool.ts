// 도구 2 「원격 접속」(O-115) — 내 맥의 화면을 보고 조작하거나 ssh 로 들어간다(core remote/service.ts). 약속은 tools/registry.ts.
import { lazy } from "react";
import { api } from "../../api.ts";
import type { ToolDef } from "../registry.ts";
import { factText, REMOTE_ID } from "./model.ts";
import { t } from "../../i18n.ts";

const remote: ToolDef = {
  id: REMOTE_ID,
  get name() {
    return t("tools.rmName");
  },
  get description() {
    return t("tools.rmDescription");
  },
  keywords: "remote 원격 접속 원격접속 화면 맥 데스크톱 ssh 터미널 테일스케일 테일리모트 tailscale tailremote desktop screen terminal", // i18n-ignore — 찾기 낱말
  icon: "terminal",
  order: 20,
  async fact() {
    return { text: factText((await api.remoteMachines()).machines) };
  },
  Screen: lazy(() => import("./screen.tsx")),
};

export default remote;
