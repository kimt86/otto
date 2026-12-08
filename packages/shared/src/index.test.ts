import { expect, test } from "vitest";
import * as mod from "./index.ts";

test("@otto/shared 패키지가 불러와진다", () => {
  expect(mod).toBeTypeOf("object");
});
