// 세션에게 말하는 줄(docs/design.md §5.4, J1-2 새 얼굴): 이 세션에 요청 보내기(글 · 사진 · 아무 파일), 작업 중이면 멈추기.
//   줄 = 네모 ■ · 첨부 · 입력(자리표시 한 줄 명조) · 마이크 · 보내기(글이 생기면 인주 원 ↑). 아래 한 줄은 상대 「세션에게 ⇄ OTTO 에게」뿐 —
//   입력칸 밖 설명문(Enter·Shift+Enter·끌어다 놓기 안내)은 두지 않는다(§7 「입력칸 안 설명문」). 키는 그대로 동작한다.
// 보내는 경로는 예전과 같다(api.ccPrompt · ccInterrupt — 사용자가 직접 하는 것이라 승인 없이, 감사 로그에 남음).
// 보낸 뒤 한마디는 없다(O-83). 그만두기는 띠의 「중지」(interrupt, Esc 한 번). 파일(계약 6): 첨부 버튼·붙여넣기·끌어다 놓기로 받아 칩으로 보이고,
// relay 가 원래 확장자를 살린 이름으로 저장해 보낼 글 끝에 「첨부 파일: <경로>」 줄을 붙인다.
// 진행 표시·추천 문구(1차 A+C): 입력창 바로 위에 진행 띠(중지 Esc)·완료 줄, 입력창이 비면 흐린 추천 글 + 「Tab 채우기」,
// 아래에 안내 줄 한 줄. 띠가 보이면 입력창 옆 중지 버튼은 숨긴다. 입력창 Esc = 중지, Tab·→ = 채우기(폰은 버튼만).
// 슬래시 명령(2차 B): 입력창 글 전체가 `/단어` 면 위에 명령·스킬 목록(listbox). ↑↓ 옮기기, Enter·Tab 넣기(보내지 않음), Esc 닫기(중지보다 먼저),
// 폰은 누르면 넣기. 넣은 `/이름 ` 뒤가 비면 인자 안내를 입력창 안에 흐리게.
import { useEffect, useRef, useState } from "react";
import { useDraft } from "../drafts.ts";
import { api, AuthError, type CcSession, type PromptFile, type PromptImage } from "../api.ts";
import { attachError, extOf, formatSize, isImageFile, MAX_FILES, middleEllipsis, planAttach, readAttachment } from "../prompt-file.ts";
import { MAX_IMAGES, prepareImage } from "../prompt-image.ts";
import { sessionDisplayName } from "@otto/shared/workspace";
import { toast } from "../ui/index.ts";
import { Icon } from "../design/icon.tsx";
import { openChatSheet } from "../shell/line-events.ts";
import { bandOf, isFillKey, isStopKey, suggestionOf, tipsOf } from "./live.ts";
import { DoneLine, LiveBand } from "./live-band.tsx";
import type { LiveData } from "./use-live.ts";
import { argHintOf, filterCommands, insertText, moveActive, slashKey, slashQuery, type SlashMatch } from "./slash.ts";
import { SLASH_LIST_ID, SlashList, slashOptionId } from "./slash-list.tsx";
import { useCommands } from "./use-commands.ts";
import { sendBlock } from "./send-rules.ts";
import { DictateButton } from "../dictate-button.tsx";
import { VoiceToggle } from "../voice/voice-toggle.tsx";
import { t, useT } from "../i18n.ts";

interface Attached {
  id: string;
  preview: string;
  img: PromptImage;
}

/** 붙인 파일: size 는 원래 파일 크기(바이트) */
export interface AttachedFile {
  id: string;
  size: number;
  file: PromptFile;
}

/** 붙인 사진(썸네일)과 파일(칩: 확장자 · 이름 · 크기 · 빼기). 없으면 아무것도 그리지 않는다 */
export function AttachList({
  images,
  files,
  onRemoveImage,
  onRemoveFile,
}: {
  images: Attached[];
  files: AttachedFile[];
  onRemoveImage: (id: string) => void;
  onRemoveFile: (id: string) => void;
}) {
  // 부르는 쪽(PromptComposer)이 useT 로 다시 그린다 — 시험이 함수로 바로 부르므로 훅을 쓰지 않는다
  if (!images.length && !files.length) return null;
  return (
    <div className="ccs-composer__thumbs">
      {images.map((im) => (
        <span key={im.id} className="ccs-composer__thumb">
          <img src={im.preview} alt="" />
          <button type="button" onClick={() => onRemoveImage(im.id)} aria-label={t("session.composerRemovePhoto")}>
            ×
          </button>
        </span>
      ))}
      {files.map((p) => (
        <span key={p.id} className="ccs-composer__chip" title={p.file.name}>
          <span className="ccs-composer__chip-ext" aria-hidden="true">
            {extOf(p.file.name)}
          </span>
          <span className="ccs-composer__chip-name">{middleEllipsis(p.file.name)}</span>
          <span className="ccs-composer__chip-size">{formatSize(p.size)}</span>
          <button type="button" onClick={() => onRemoveFile(p.id)} aria-label={t("session.composerRemoveFile", { name: p.file.name })}>
            ×
          </button>
        </span>
      ))}
    </div>
  );
}

// 보낼 수 있나(sendBlock)는 send-rules.ts 한 곳(U40 — 잎이 입력창을 import 하지 않게). 부르던 쪽을 위해 다시 내보낸다
export { sendBlock };

/** 입력칸에 글 넣기(결론 아래 「다시」 — O-94). 보내지는 않는다. 쓰던 글이 있으면 그 뒤에 붙인다. key 는 useDraft 와 같은 자리 */
const FILL_EVENT = "otto:cc-fill";
export function fillComposer(key: string, text: string, target: EventTarget = window): void {
  target.dispatchEvent(new CustomEvent(FILL_EVENT, { detail: { key, text } }));
}
export const joinDraft = (was: string, add: string) => (was.trim() ? `${was.trimEnd()}\n\n${add}` : add);

export function PromptComposer({
  s,
  live,
  onSent,
  onError,
}: {
  s: CcSession;
  live?: LiveData;
  onSent: () => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  // 쓰다 만 글은 세션마다 남긴다(탭을 옮겨도 — drafts.ts, 폰 SessionComposer 와 같은 자리)
  const [text, setText] = useDraft(`cc:${s.host}/${s.sessionId}`);
  const [images, setImages] = useState<Attached[]>([]);
  const [files, setFiles] = useState<AttachedFile[]>([]);
  const [dropping, setDropping] = useState(false);
  const [busy, setBusy] = useState<"idle" | "preparing" | "sending" | "stopping">("idle");
  const [problem, setProblem] = useState<string | null>(null);
  // 멈춘 뒤 상태가 바뀌기까지 멈추기 버튼을 감춘다(Esc 가 거듭 가지 않게)
  const [stoppedAt, setStoppedAt] = useState<string | null>(null);
  // 보낸 뒤 지운 추천(같은 추천이 화면에 남아 있어도 다시 보이지 않게)
  const [dismissed, setDismissed] = useState<string | null>(null);
  // 슬래시 목록: Esc 로 닫았을 때의 글(글이 바뀌면 다시 열린다)과 고른 줄
  const [slashClosed, setSlashClosed] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const suggestion = live ? suggestionOf(live.status, s, text, dismissed) : null;
  const tips = live ? tipsOf(live.status) : null;
  const q = slashQuery(text);
  const cmds = useCommands(s.host, s.sessionId, q !== null, onError);
  const listOpen = q !== null && slashClosed !== text;
  const matches = listOpen ? filterCommands(cmds.items, q) : [];
  const at = Math.min(active, Math.max(0, matches.length - 1));
  const argHint = suggestion ? null : argHintOf(text, cmds.items);
  const textRef = useRef(text);
  textRef.current = text;
  // 거름 글이 바뀌면 맨 위 줄부터
  useEffect(() => setActive(0), [q]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    // 흐린 추천이 여러 줄이면 그만큼 키운다(겹침 글이 잘리지 않게)
    const need = Math.max(el.scrollHeight, ghostRef.current?.scrollHeight ?? 0);
    el.style.height = `${Math.min(need, 240, Math.round(window.innerHeight * 0.4))}px`;
  }, [text, suggestion, argHint]);

  const draftKey = `cc:${s.host}/${s.sessionId}`;
  useEffect(() => {
    const onFill = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; text: string }>).detail;
      if (d.key !== draftKey) return;
      setText((was) => joinDraft(was, d.text));
      requestAnimationFrame(() => {
        const el = ref.current;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
      });
    };
    window.addEventListener(FILL_EVENT, onFill);
    return () => window.removeEventListener(FILL_EVENT, onFill);
  }, [draftKey]);

  const fail = (e: unknown) => {
    if (e instanceof AuthError) onError(e);
    else setProblem(e instanceof Error ? e.message : String(e));
  };

  /** 사진·파일을 나눠 붙인다. 한도를 넘거나 빈 파일은 빼고 까닭 한 줄 */
  const addFiles = async (picked: File[]) => {
    if (busy !== "idle" || !picked.length) return;
    const plan = planAttach(picked, { images: images.length, fileBytes: files.map((p) => p.size) });
    setProblem(plan.error);
    if (!plan.images.length && !plan.files.length) return;
    setBusy("preparing");
    try {
      const [readyImages, readyFiles] = await Promise.all([
        Promise.all(
          plan.images.map(async (f) => {
            const img = await prepareImage(f);
            return { id: crypto.randomUUID(), img, preview: `data:${img.mime};base64,${img.data}` };
          }),
        ),
        Promise.all(plan.files.map(async (f) => ({ id: crypto.randomUUID(), size: f.size, file: await readAttachment(f) }))),
      ]);
      setImages((xs) => [...xs, ...readyImages].slice(0, MAX_IMAGES));
      setFiles((xs) => [...xs, ...readyFiles].slice(0, MAX_FILES));
    } catch (e) {
      fail(e);
    } finally {
      setBusy("idle");
    }
  };

  const canSubmit = busy === "idle" && (text.trim().length > 0 || images.length > 0 || files.length > 0);
  const rawBand = live ? bandOf(live.status, s, live.stoppedAt, Date.now()) : null;
  // 화면이 막 끝났는데(완료 줄을 보이는 6초) 세션 상태가 아직 「작업 중」이면 대신 보이는 띠(noline)보다 완료 줄을 먼저
  const band = rawBand?.kind === "fallback" && rawBand.source === "noline" && live?.done ? null : rawBand;
  // 띠는 화면이 작업 중이라고 하면 세션 상태와 상관없이 중지를 단다(hook 이 늦게 와도)
  const canStop = ((s.state === "working" || s.state === "needs_attention") && s.stateAt !== stoppedAt) || band?.kind === "live";

  const interrupt = async () => {
    try {
      await api.ccInterrupt(s.host, s.sessionId);
      setStoppedAt(s.stateAt);
      live?.markStopped();
      toast(t("session.composerStopped"), {
        tone: "info",
        body: t("session.composerStoppedBody"),
        timeout: 3500,
      });
      onSent();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else toast(t("session.composerStopFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
    }
  };

  const send = async () => {
    if (!canSubmit) return;
    const over = attachError(images.length, files.map((p) => p.size));
    if (over) {
      setProblem(over);
      return;
    }
    setBusy("sending");
    setProblem(null);
    const sent = text.trim();
    try {
      await api.ccPrompt(
        s.host,
        s.sessionId,
        sent,
        images.map((i) => i.img),
        files.map((p) => p.file),
      );
      setText("");
      setImages([]);
      setFiles([]);
      // 보낸 뒤에는 그 추천을 지운다(원문 5절)
      if (live?.status.kind === "ok" && live.status.live.suggestion) setDismissed(live.status.live.suggestion);
      live?.refresh();
      // 보냈다는 한마디는 띄우지 않는다(O-83) — 보낸 글이 바로 대화에 보이고, 실패는 입력창 위에 남는다
      onSent();
    } catch (e) {
      fail(e);
    } finally {
      setBusy("idle");
    }
  };

  const stop = async () => {
    if (busy !== "idle") return;
    setBusy("stopping");
    setProblem(null);
    await interrupt();
    setBusy("idle");
  };

  /** 추천 채우기: 글만 넣는다(보내기는 Enter 를 한 번 더) */
  const fill = () => {
    if (!suggestion) return;
    setText(suggestion);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(suggestion.length, suggestion.length);
    });
  };

  /** 슬래시 목록에서 고른 것 넣기: `/이름 ` 만 넣고 보내지 않는다 */
  const pick = (m: SlashMatch) => {
    const ins = insertText(m.item);
    setText(ins);
    setSlashClosed(null);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(ins.length, ins.length);
    });
  };

  const attachedCount = images.length + files.length;
  const full = images.length >= MAX_IMAGES && files.length >= MAX_FILES;
  return (
    <form
      className="ccs-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDropping(false);
        void addFiles([...e.dataTransfer.files]);
      }}
    >
      {problem && (
        <p className="ccs-composer__result ccs-composer__result--bad" role="alert">
          {problem}
        </p>
      )}
      {band ? (
        <LiveBand band={band} canStop={canStop} stopping={busy === "stopping"} onStop={() => void stop()} />
      ) : (
        live?.done && <DoneLine done={live.done} />
      )}
      <div className={`ccs-composer__box${dropping ? " ccs-composer__box--drop" : ""}`}>
        {dropping && (
          <div className="ccs-composer__drop" aria-hidden="true">
            {t("session.composerDropHere")}
          </div>
        )}
        {listOpen && <SlashList matches={matches} active={at} status={cmds.status} q={q ?? ""} onPick={pick} onHover={setActive} />}
        <AttachList
          images={images}
          files={files}
          onRemoveImage={(id) => setImages((xs) => xs.filter((x) => x.id !== id))}
          onRemoveFile={(id) => setFiles((xs) => xs.filter((x) => x.id !== id))}
        />
        <div className="ccs-composer__row">
          {/* 세션에게 말하는 줄은 첨부 클립부터(O-43 — 말로 조작 단추는 voice/voice-toggle.tsx, 폰은 아래 「세션에게 ⇄ OTTO 에게」 줄 끝 O-46) */}
          <button
            type="button"
            className="ccs-composer__icon"
            aria-label={full ? t("session.composerAttachFull") : t("session.composerAttachAria")}
            title={full ? t("session.composerAttachFullTitle") : t("session.composerAttach")}
            onClick={() => fileRef.current?.click()}
            disabled={full || busy !== "idle"}
          >
            <Icon name="attach" size={20} />
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <div className="ccs-composer__field">
            {suggestion && (
              <div ref={ghostRef} className="ccs-composer__ghost" aria-hidden="true" data-suggestion="">
                {suggestion}
              </div>
            )}
            {argHint && (
              // 인자 안내: 넣은 글 자리는 보이지 않게 채우고(같은 글꼴·줄바꿈) 그 뒤에 흐린 안내 — 긴 이름이어도 겹치지 않는다
              <div ref={ghostRef} className="ccs-composer__ghost ccs-composer__ghost--hint" aria-hidden="true" data-arg-hint="">
                <span className="ccs-composer__ghost-pre">{text}</span>
                {argHint}
              </div>
            )}
            <textarea
              ref={ref}
              rows={1}
              value={text}
              placeholder={
                suggestion ? "" : s.state === "working" ? t("session.composerQueueNext") : t("session.composerInstruct")
              }
              onChange={(e) => setText(e.target.value)}
              onFocus={() => setSlashClosed(null)}
              // 목록을 누르는 사이 초점이 잠깐 빠져도(터치) 넣기가 먼저 되게 조금 늦게 닫는다
              onBlur={() =>
                setTimeout(() => {
                  if (document.activeElement !== ref.current) setSlashClosed(textRef.current);
                }, 200)
              }
              onPaste={(e) => {
                const pasted = [...e.clipboardData.files];
                if (!pasted.length) return;
                // 엑셀·워드에서 글과 그림이 같이 오면 글만(설계서 §5.4)
                if (e.clipboardData.getData("text/html").includes("urn:schemas-microsoft-com:office")) return;
                e.preventDefault();
                void addFiles(pasted);
              }}
              onKeyDown={(e) => {
                const k = { key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, isComposing: e.nativeEvent.isComposing || e.keyCode === 229 };
                // 슬래시 목록이 열려 있으면 목록 키가 먼저: ↑↓ 옮기기, Enter·Tab 넣기(보내지 않음), Esc 닫기(중지보다 먼저)
                if (listOpen) {
                  const act = slashKey(k);
                  if (act === "up" || act === "down") {
                    e.preventDefault();
                    setActive(moveActive(at, matches.length, act === "down" ? 1 : -1));
                    return;
                  }
                  if (act === "insert" && matches[at]) {
                    e.preventDefault();
                    pick(matches[at]!);
                    return;
                  }
                  if (act === "close") {
                    e.preventDefault();
                    setSlashClosed(text);
                    return;
                  }
                }
                // PC: Enter 전송, Shift+Enter 줄바꿈, 한글 조합 중 Enter 는 보내지 않음. 폰: Enter 는 줄바꿈(보내기 버튼).
                if (!coarse && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                  return;
                }
                // Tab·→: 흐린 추천 채우기(PC 만 — 폰은 「채우기」 버튼만). 추천이 없으면 원래 동작(포커스 옮기기 등)
                if (!coarse && suggestion && isFillKey(k)) {
                  e.preventDefault();
                  fill();
                  return;
                }
                // Esc: 중지(멈출 일이 있을 때만 — 쉬는 세션에 Esc 를 보내지 않는다)
                if (isStopKey(k) && canStop && busy === "idle") {
                  e.preventDefault();
                  void stop();
                }
              }}
              aria-label={t("session.composerRequestAria", { name: sessionDisplayName(s) })}
              aria-describedby={suggestion ? "ccs-composer-suggestion" : argHint ? "ccs-composer-arghint" : undefined}
              aria-autocomplete="list"
              aria-expanded={listOpen}
              aria-controls={listOpen ? SLASH_LIST_ID : undefined}
              aria-activedescendant={listOpen && matches[at] ? slashOptionId(at) : undefined}
            />
            {suggestion && (
              <span id="ccs-composer-suggestion" className="visually-hidden">
                {t("session.composerSuggestion", { text: suggestion })}
              </span>
            )}
            {argHint && (
              <span id="ccs-composer-arghint" className="visually-hidden">
                {t("session.composerArgs", { text: argHint })}
              </span>
            )}
          </div>
          {suggestion && (
            <button type="button" className="ccs-composer__fill" title={t("session.composerFillTitle", { text: suggestion })} onClick={fill}>
              {t("session.composerFill")}
            </button>
          )}
          {canStop && !band && (
            <button
              type="button"
              className="ccs-composer__icon ccs-composer__stop"
              aria-label={t("session.composerStopAria")}
              title={t("session.composerStopTitle")}
              onClick={() => void stop()}
              disabled={busy !== "idle" && busy !== "stopping"}
              aria-busy={busy === "stopping" || undefined}
            >
              <Icon name="pause" size={20} />
            </button>
          )}
          <DictateButton target={() => ref.current} />
          <button
            type="submit"
            className={`ccs-composer__send${canSubmit || busy === "sending" ? " ccs-composer__send--on" : ""}`}
            aria-label={busy === "preparing" ? t("session.composerPreparing") : t("session.composerSend")}
            title={busy === "preparing" ? t("session.composerPreparing") : t("session.composerSend")}
            disabled={!canSubmit}
            aria-busy={busy === "sending" || undefined}
          >
            <Icon name="send" size={18} />
          </button>
        </div>
      </div>
      {tips && (
        <p className="ccs-composer__tips" title={tips}>
          {tips}
        </p>
      )}
      <p className="ccs-composer__hint">
        {/* 줄의 상대: 세션에게 ⇄ OTTO 에게(누르면 OTTO 대화가 이 세션을 맥락으로 열린다) */}
        <span className="ccs-composer__to" role="group" aria-label={t("session.composerTo")}>
          <span className="ccs-composer__to-on">{t("session.composerToSession")}</span>
          <span aria-hidden="true">⇄</span>
          <button type="button" className="ccs-composer__to-otto" onClick={() => openChatSheet({ context: { tab: "workshop", screen: `session/${s.host}/${s.sessionId}` } })}>
            {t("session.composerToOtto")}
          </button>
        </span>
        {attachedCount > 0 && <span className="ccs-composer__hint-att">{t("session.composerAttached", { count: attachedCount })}</span>}
        {/* 폰 말로 조작 켜기(O-46): 데스크가 없는 세션 화면의 한 자리 — 넓은·중간 화면은 목차 단에 있으므로 CSS 가 폰에서만 보인다 */}
        <VoiceToggle />
      </p>
    </form>
  );
}
