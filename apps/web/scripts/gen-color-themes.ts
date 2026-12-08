// src/color-themes.css 를 다시 만든다: node scripts/gen-color-themes.ts (apps/web 에서). 값의 원본은 src/ui/color-theme.ts.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { colorThemesCss } from "../src/ui/color-theme.ts";

writeFileSync(join(import.meta.dirname, "..", "src", "color-themes.css"), colorThemesCss());
