// 도구 1 「영상 → 글」(O-39 「유튜브 → 글」 → O-61 아무 영상 링크) — 영상을 글로 남긴다(core api/videos.ts · videos/service.ts, 글 폴더 ~/video-blog).
// 옛 자리: 기록 「영상 글」 렌즈(records/lenses/seen)와 그 앞의 기록 안 앱(#/records/videos). 약속은 tools/registry.ts.
import { lazy } from "react";
import { api } from "../../api.ts";
import type { ToolDef } from "../registry.ts";
import { dayText, factLine, postDate, thumbSrc, videoPostHash, YOUTUBE_ID } from "./model.ts";
import { t } from "../../i18n.ts";

const youtube: ToolDef = {
  id: YOUTUBE_ID,
  get name() {
    return t("tools.ytName");
  },
  get description() {
    return t("tools.ytDescription");
  },
  // ⌘K 찾기 낱말 — 두 말 다 받는다
  keywords: "youtube 유튜브 영상 글 영상 글 블로그 video blog 자막 요약 채널 링크 인스타 릴스 instagram reels tiktok 틱톡 받아쓰기", // i18n-ignore — 찾기 낱말
  icon: "play",
  order: 10,
  async fact(now) {
    const [data, posts] = await Promise.all([api.videos().catch(() => null), api.videoPosts().then((r) => r.posts).catch(() => null)]);
    return factLine(data, posts, now);
  },
  recent: {
    get label() {
      return t("tools.recentPosts");
    },
    async load() {
      const { posts } = await api.videoPosts();
      return [...posts]
        .sort((a, b) => postDate(b).localeCompare(postDate(a)))
        .map((p) => ({ id: `${p.folder}/${p.file}`, title: p.title, meta: [p.group, dayText(postDate(p))].filter(Boolean).join(" · "), href: videoPostHash(p.folder, p.file), img: thumbSrc(p.videoId) }));
    },
  },
  Screen: lazy(() => import("./screen.tsx")),
};

export default youtube;
