// 자리 「voice」(web) 영어 글 — ko/voice.ts 와 열쇠가 같아야 한다(빠지거나 남으면 typecheck 가 깨진다).
import type { Shape } from "../index.ts";
import type ko from "../ko/voice.ts";

export default {
  toggleStarting: "Starting",
  toggleListening: "Listening",
  toggleWord: "Voice",
  toggleOff: "Turn off voice control",
  toggleOn: "Turn on voice control",
  toggleOnLong: "Turn on voice control — while it's on, the screen follows what you say",
} satisfies Shape<typeof ko>;
