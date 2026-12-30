import type { Shape } from "../index.ts";
import type ko from "../ko/term.ts";

export default {
  detachHint: "Detach: Ctrl-\\  (the session keeps running)",
  detached: "[detached] {name} — attach again: otto attach {pane}",
  ended: "[ended] {name} (code {code})",
  endedSignal: "[ended] {name} (signal {signal})",
  gone: "[gone] {name}",
  lost: "Lost the keeper — reconnecting",
  none: "No sessions. Open one: otto term new",
  noKeeper: "The keeper is not running. Open a session: otto term new",
  notFound: "No such session: {name}",
  ambiguous: "More than one session matches “{name}”",
  pick: "Number or name: ",
  needTty: "attach needs a terminal",
  inside: "You are inside this session. It cannot attach to itself",
  created: "Opened {pane}",
  killed: "Closed {name}",
  halted: "The keeper crashed repeatedly and is stopped. Check the log ({log}), then run keeper ensure --retry",
  failed: "Could not start the keeper: {error}",
  busy: "writing",
  quiet: "quiet",
  exited: "ended",
  offline: "disconnected",
} as const satisfies Shape<typeof ko>;
