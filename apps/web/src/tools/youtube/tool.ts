// 도구 1 「유튜브 → 글」(O-39) — 유튜브 영상을 글로 남긴다(core api/videos.ts · videos/service.ts, 글 폴더 ~/video-blog).
// 옛 자리: 기록 「영상 글」 렌즈(records/lenses/seen)와 그 앞의 기록 안 앱(#/records/videos). 약속은 tools/registry.ts.
import { lazy } from "react";
import { api } from "../../api.ts";
import type { ToolDef } from "../registry.ts";
import { factLine, YOUTUBE_ID } from "./model.ts";

const youtube: ToolDef = {
  id: YOUTUBE_ID,
  name: "유튜브 → 글",
  description: "유튜브 영상을 읽고 글로 남겨 둡니다. 채널 새 영상도 받아 둡니다.",
  keywords: "youtube 유튜브 영상 글 영상 글 블로그 video blog 자막 요약 채널 링크",
  icon: "play",
  order: 10,
  async fact(now) {
    const [data, posts] = await Promise.all([api.videos().catch(() => null), api.videoPosts().then((r) => r.posts).catch(() => null)]);
    return factLine(data, posts, now);
  },
  Screen: lazy(() => import("./screen.tsx")),
};

export default youtube;
