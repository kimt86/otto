// 터미널 하나를 새로 열고 그 화면으로 간다.
import { termsApi, pressKey, type NewTerm } from "./api.ts";
import { termHash } from "./model.ts";
import { refreshTerms } from "./use-terms.ts";

export async function openTerm(host: string, o: Omit<NewTerm, "cols" | "rows" | "key">, go = true, key = pressKey()): Promise<string> {
  // 처음 크기는 어림이다. 붙으면 그 화면의 크기로 맞춘다
  const { pane } = await termsApi.create(host, { ...o, cols: 120, rows: 36, key });
  refreshTerms();
  if (go) location.hash = termHash(host, pane);
  return pane;
}
