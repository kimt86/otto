import { describe, expect, it } from "vitest";
import { iconCandidates, iconRank } from "./cc-icon.ts";

describe("프로젝트 대표 이미지 규칙", () => {
  it("직접 정한 .momo/icon 이 맨 앞, 그다음 apple-touch-icon · icon-192 · AppIcon · icon · favicon · logo · profile", () => {
    const got = iconCandidates([
      "akadiv/cards/brand/profile.png",
      "web/static/logo.png",
      "web/static/icons/favicon-32.png",
      "apps/web/public/icons/icon-512.png",
      "App/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png",
      "App/Resources/Assets.xcassets/AppIcon.appiconset/mac-128.png",
      "apps/web/public/icons/icon-192.png",
      "web/public/icons/apple-touch-icon.png",
      ".momo/icon.jpg",
      "README.md",
      "src/a.png",
    ]);
    expect(got).toEqual([
      ".momo/icon.jpg",
      "web/public/icons/apple-touch-icon.png",
      "apps/web/public/icons/icon-192.png",
      "App/Resources/Assets.xcassets/AppIcon.appiconset/mac-128.png",
      "App/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png",
      "apps/web/public/icons/icon-512.png",
      "web/static/icons/favicon-32.png",
      "web/static/logo.png",
      "akadiv/cards/brand/profile.png",
    ]);
  });

  it("같은 단계면 얕은 경로가 먼저", () => {
    expect(iconCandidates(["a/b/c/icon.png", "public/icon.png"])).toEqual(["public/icon.png", "a/b/c/icon.png"]);
  });

  it("svg·ico·깊은 경로·시험·문서·node_modules 아래는 보지 않는다", () => {
    for (const p of ["public/icon.svg", "public/favicon.ico", "a/b/c/d/e/f/g/icon.png", "node_modules/x/icon.png", "docs/logo.png", "kb/research/x/favicon.png", "test/fixtures/icon.png", "../icon.png", "iconography.png", ".png"])
      expect(iconRank(p), p).toBeNull();
  });
});
