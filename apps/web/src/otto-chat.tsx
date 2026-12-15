// 입력창(Composer)과 내 말(UserMessage) — 맡긴 일(tasks-view.tsx)이 쓴다. OTTO 대화는 otto/ 로 새로 짰고(D2-8),
// 옛 대화(Conversation)·답(OttoMessage)·답 초안은 D2-9 에서 지웠다.
// 입력창: 위에 예시 칩(suggest), `@` 로 세션을 고르면 그 세션에 바로 보냄, `#` 로 프로젝트에 시키기(home), 첨부(attach), 받아쓰기 단추.
import { serviceShort } from "@otto/shared/agents";
import { sessionDisplayName } from "@otto/shared/workspace";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { CcSession, Message, OttoAttachment } from "./api.ts";
import { MeBubble } from "./chat-parts.tsx";
import { useDraft } from "./drafts.ts";
import { loadAttach, planOttoAttach, sentAttachments, type AttachItem } from "./otto-attach.ts";
import { extOf, formatSize, middleEllipsis } from "./prompt-file.ts";
import { atQuery, BRIEFING_CHIP, dropAt, hashQuery, matchProjects, matchSessions, sendableSessions, SUGGESTIONS } from "./otto-chat.ts";
import { SessionsContext, STATE } from "./sessions.tsx";
import { Button } from "./ui/button.tsx";
import { Icon } from "./ui/icon.tsx";
import { DictateButton } from "./dictate-button.tsx";
import { useT } from "./i18n.ts";

/** 홈 입력칸 아래 빠른 부탁: 오늘 일정·메일 확인·할 일 정리(SUGGESTIONS 의 0·3·2번 — 이름이 언어마다 달라 자리로 고른다) */
const heroChips = () => [0, 3, 2].map((i) => SUGGESTIONS[i]!);

const fullTime = (iso: string) => new Date(iso).toLocaleString("ko-KR");

export function Suggestions({ onPick, onBriefing, className }: { onPick: (text: string) => void; onBriefing?: (() => void) | undefined; className?: string }) {
  const t = useT();
  return (
    <div className={`mo-suggest${className ? ` ${className}` : ""}`} role="group" aria-label={t("otto.examples")}>
      {onBriefing && (
        <button type="button" className="mo-suggest__chip" onClick={onBriefing} title={t("otto.briefingNow")}>
          <Icon name={BRIEFING_CHIP.icon} size={15} />
          {BRIEFING_CHIP.title}
        </button>
      )}
      {SUGGESTIONS.map((s) => (
        <button key={s.title} type="button" className="mo-suggest__chip" onClick={() => onPick(s.text)} title={t("otto.fillInput", { text: s.text })}>
          <Icon name={s.icon} size={15} />
          {s.title}
        </button>
      ))}
    </div>
  );
}

export interface ComposerHandle {
  /**
   * 글을 채우고 초점(누른 손짓 안에서 불러야 아이폰 키보드가 뜬다). target 을 주면 `@` 로 고른 것처럼 그 세션을 보낼 곳으로
   * (홈 보고판 「이대로 시키기」 — 보내지는 않는다, 사용자가 보내기를 눌러야). onSendTo 가 없는 입력칸이면 target 은 무시.
   */
  fill: (text: string, target?: SendTarget | ProjectTarget) => void;
  /** 보낼 곳을 프로젝트로(홈 띠 머리를 누름 — 12-05). 글은 그대로 두고 초점만. onSendProject 가 없는 입력칸이면 무시 */
  setProject: (p: ProjectTarget) => void;
}

/** @ 로 고른 보낼 세션 */
export type SendTarget = { host: string; sessionId: string; name: string };
/** # 로 고른(또는 띠 머리를 눌러 고른) 프로젝트 — OTTO 가 세션을 고른다(12-05 「프로젝트에 시키기」) */
export type ProjectTarget = { key: string; name: string };
const isProject = (t: SendTarget | ProjectTarget): t is ProjectTarget => !("sessionId" in t);

/** 사용자가 보낸 글: 글(있으면) + 붙인 파일(사진은 작은 그림 — 누르면 원본, 나머지는 이름 칩 — 누르면 내려받기) */
export function UserMessage({ m }: { m: Message }) {
  const t = useT();
  const files = sentAttachments(m);
  if (files.length === 0)
    return (
      <MeBubble at={m.createdAt} title={fullTime(m.createdAt)} className="msg-me">
        <div className="ccs-req__text">{m.content}</div>
      </MeBubble>
    );
  return (
    <MeBubble at={m.createdAt} title={fullTime(m.createdAt)} className="msg-me msg--files">
      {m.content && <p className="msg__text">{m.content}</p>}
      <ul className="msg__atts" aria-label={t("otto.attached")}>
        {files.map((f) => (
          <li key={f.href}>
            {f.kind === "image" ? (
              <a className="msg__att msg__att--img" href={f.href} target="_blank" rel="noreferrer" title={`${f.name}, ${formatSize(f.bytes)}`}>
                <img src={f.href} alt={f.name} loading="lazy" />
              </a>
            ) : (
              <a className="msg__att" href={f.href} download={f.name} title={`${f.name}, ${formatSize(f.bytes)}`}>
                <span className="composer__att-ext">{f.kind === "pdf" ? "PDF" : extOf(f.name)}</span>
                <span className="composer__att-name">{middleEllipsis(f.name, 26)}</span>
                <span className="composer__att-size">{formatSize(f.bytes)}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </MeBubble>
  );
}

export function Composer({
  handle,
  disabled,
  suggest,
  onSend,
  onStop,
  onFocus,
  onSendTo,
  onBriefing,
  draftKey,
  home = false,
  keyLabel,
  onSearch,
  attach = false,
  placeholder,
  onSteer,
  projects,
  onSendProject,
  banner,
}: {
  handle: { current: ComposerHandle | null };
  /** 쓰다 만 글을 남겨 둘 자리(대화마다 — 탭을 옮겨도 남음, drafts.ts) */
  draftKey: string;
  disabled: boolean;
  /** 입력칸 위 예시 칩(OTTO 홈) — 글을 쓰기 시작하면 숨김 */
  suggest: boolean;
  /** attachments: 함께 보낼 첨부(attach 를 켠 입력칸만 — 아니면 늘 빈 배열). 첨부만 보내면 t 는 "" */
  onSend: (t: string, attachments: OttoAttachment[]) => void;
  onStop: () => void;
  onFocus: () => void;
  /**
   * 첨부(2026-11-12): 클립 단추 · 붙여넣기 · 끌어다 놓기로 사진·PDF·글 파일을 붙인다(otto-attach.ts). OTTO 에게 보낼 때만 — `@세션` 보내기에는 못 붙인다.
   */
  attach?: boolean;
  /**
   * @ 로 고른 세션에 글을 그대로 보냄(POST /api/otto/send-to-session). 실패면 오류 글(입력칸에 글을 돌려준다), 성공이면 null.
   * 없으면 @ 고르기를 안 띄운다(옛 core 섞임 — 새 API 가 없을 때).
   */
  onSendTo?: ((target: SendTarget, text: string) => Promise<string | null>) | undefined;
  /** 「브리핑」 칩(없으면 숨김) */
  onBriefing?: (() => void) | undefined;
  /**
   * 홈 아래에 붙는 입력칸(2026-11-12 리디자인 A R5 — 시안 `.ask`): 둥근 상자 한 줄 + 상자 안 ⌘K 표시(onSearch 가 있을 때 — 누르면 찾기 창)
   * + 상자 아래 빠른 부탁 칩 셋(HERO_CHIPS). 칩은 위 suggest 칩처럼 누르면 입력칸에 채운다(보내지 않음). Enter 안내 줄은 없다.
   */
  home?: boolean;
  /** 홈 입력칸 안 찾기 표시 글(⌘K·Ctrl+K) */
  keyLabel?: string | undefined;
  onSearch?: (() => void) | undefined;
  /** 입력칸 안내 글(없으면 「OTTO 에게 말하기」 — 맡긴 일 대화 등 다른 곳에 보낼 때) */
  placeholder?: string | undefined;
  /**
   * 하는 중(disabled)에도 글을 보내 방향을 바꾸기(맡긴 일 — Aside session steer, 12-03). 있으면 disabled 동안 멈추기 단추 옆에 보내기 단추가 남고,
   * 보내면 onSend 대신 이것을 부른다.
   */
  onSteer?: ((t: string) => void) | undefined;
  /** # 로 고를 프로젝트(홈 보고판 띠 — 12-05). onSendProject 와 함께 줄 때만 # 고르기를 띄운다 */
  projects?: ProjectTarget[] | undefined;
  /** 프로젝트를 고르고 보냄 — 받는 쪽이 세션을 고르고 보낸다(취소·실패면 fill 로 글을 돌려준다). 입력칸은 바로 비운다 */
  onSendProject?: ((project: ProjectTarget, text: string) => void) | undefined;
  /** 입력칸 바로 위 띠(홈 「프로젝트에 시키기」 — 고른 세션·남은 초·후보) */
  banner?: ReactNode;
}) {
  const t = useT();
  const [text, setText] = useDraft(draftKey);
  const ref = useRef<HTMLTextAreaElement>(null);
  const sessions = useContext(SessionsContext);
  /** @ 고르기: 열려 있으면 `@` 자리와 뒤 글 */
  const [pick, setPickState] = useState<{ start: number; query: string; kind: "@" | "#" } | null>(null);
  /** 같은 키 이벤트 안의 onSelect 가 옛 값을 보지 않게(Escape 로 닫은 직후 다시 열리던 것) 지금 값을 ref 로도 */
  const pickRef = useRef(pick);
  const setPick = (v: { start: number; query: string; kind: "@" | "#" } | null) => {
    pickRef.current = v;
    setPickState(v);
  };
  const [active, setActive] = useState(0);
  const [target, setTargetState] = useState<SendTarget | null>(null);
  const [project, setProjectState] = useState<ProjectTarget | null>(null);
  /** 세션과 프로젝트는 하나만 — 하나를 고르면 다른 하나는 지운다 */
  const setTarget = (x: SendTarget | null) => {
    setTargetState(x);
    if (x) setProjectState(null);
  };
  const setProject = (p: ProjectTarget | null) => {
    setProjectState(p);
    if (p) setTargetState(null);
  };
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [atts, setAtts] = useState<AttachItem[]>([]);
  /** 붙인 파일을 읽는 중(사진 줄이기 등) — 그동안 보내기를 막는다 */
  const [reading, setReading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const attsRef = useRef(atts);
  attsRef.current = atts;
  const addFiles = async (files: File[]) => {
    if (!attach || files.length === 0) return;
    if (target || project) {
      setError(target ? t("otto.noAttachSession") : t("otto.noAttachProject"));
      return;
    }
    const plan = planOttoAttach(files, attsRef.current);
    setError(plan.error);
    if (plan.take.length === 0) return;
    setReading(true);
    for (const f of plan.take) {
      try {
        const item = await loadAttach(f);
        setAtts((a) => [...a, item]);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    }
    setReading(false);
  };
  const fill = (value: string, to?: SendTarget | ProjectTarget) => {
    setText(value);
    setPick(null);
    if (to && (isProject(to) ? onSendProject : onSendTo)) {
      if (isProject(to)) setProject(to);
      else setTarget(to);
      setAtts([]);
      setError(null);
    }
    const el = ref.current;
    if (!el) return;
    el.focus();
    // 이미 초점이 있었으면 focus 이벤트가 안 온다 — 직접
    onFocus();
    // 커서는 글 끝에
    requestAnimationFrame(() => el.setSelectionRange(value.length, value.length));
  };
  handle.current = {
    fill,
    setProject: (p) => {
      if (!onSendProject) return;
      setProject(p);
      setAtts([]);
      setError(null);
      setPick(null);
      const el = ref.current;
      if (!el) return;
      el.focus();
      onFocus();
    },
  };
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [text]);

  const canHash = !!onSendProject && !!projects;
  const choices = pick?.kind === "@" && onSendTo ? matchSessions(sendableSessions(sessions), pick.query).slice(0, 8) : [];
  const projChoices = pick?.kind === "#" && canHash ? matchProjects(projects!, pick.query).slice(0, 8) : [];
  const listOpen = !!pick && (pick.kind === "@" ? !!onSendTo : canHash);
  const count = pick?.kind === "#" ? projChoices.length : choices.length;
  const at = Math.min(active, Math.max(0, count - 1));

  /** 글·커서가 바뀔 때: 커서 앞이 `@…`(세션)·`#…`(프로젝트)면 고르기를 연다(한글 조합 중에도 글은 그대로 두고 목록만 거른다) */
  const watch = (value: string, caret: number) => {
    const a = onSendTo ? atQuery(value, caret) : null;
    const h = !a && canHash ? hashQuery(value, caret) : null;
    const q = a ? { ...a, kind: "@" as const } : h ? { ...h, kind: "#" as const } : null;
    if (!q || q.query !== pickRef.current?.query || q.kind !== pickRef.current?.kind) setActive(0);
    setPick(q);
  };

  /** 고른 `@…`·`#…` 조각을 글에서 빼고 커서를 그 자리로 */
  const dropPicked = () => {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const next = pick ? dropAt(text, pick.start, Math.max(caret, pick.start + 1 + pick.query.length)) : { text, caret };
    setText(next.text);
    setPick(null);
    setError(null);
    if (el) {
      el.focus();
      requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
    }
  };

  const chooseProject = (p: ProjectTarget) => {
    setProject(p);
    setAtts([]);
    dropPicked();
  };

  const choose = (s: CcSession) => {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const next = pick ? dropAt(text, pick.start, Math.max(caret, pick.start + 1 + pick.query.length)) : { text, caret };
    setTarget({ host: s.host, sessionId: s.sessionId, name: sessionDisplayName(s) });
    setText(next.text);
    setPick(null);
    setError(null);
    if (el) {
      el.focus();
      requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
    }
  };

  const submit = async () => {
    const msg = text.trim();
    if (disabled && onSteer && msg && !sending && !reading) {
      onSteer(msg);
      setText("");
      setError(null);
      return;
    }
    if ((!msg && atts.length === 0) || disabled || sending || reading) return;
    setPick(null);
    if (project && onSendProject) {
      if (!msg) return;
      if (atts.length) {
        setError(t("otto.noAttachProjectLong"));
        return;
      }
      // 세션 고르기·보내기는 받는 쪽(홈)이 — 취소·실패면 fill 로 글과 프로젝트를 돌려준다
      setText("");
      setError(null);
      setProject(null);
      onSendProject(project, msg);
      return;
    }
    if (target && onSendTo) {
      if (!msg) return;
      if (atts.length) {
        setError(t("otto.noAttachSessionLong"));
        return;
      }
      setSending(true);
      setText("");
      setError(null);
      const err = await onSendTo(target, msg).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
      setSending(false);
      if (err) {
        // 보내지 못했으면 글을 돌려준다(다시 고쳐 보내게)
        setText((now) => (now ? now : msg));
        setError(err);
      } else setTarget(null);
      return;
    }
    onSend(msg, atts.map((a) => a.send));
    setText("");
    setAtts([]);
    setError(null);
  };

  const sendButton = disabled && onSteer ? (
    <>
      <Button variant="secondary" icon="stop" title={t("otto.stop")} className="composer__btn" onClick={onStop} />
      <Button type="submit" variant="primary" icon="up" title={t("otto.steer")} className="composer__btn" disabled={!text.trim()} />
    </>
  ) : disabled ? (
    <Button variant="secondary" icon="stop" title={t("otto.stop")} className="composer__btn" onClick={onStop} />
  ) : (
    <Button type="submit" variant="primary" icon="up" title={target ? t("otto.sendTo", { name: target.name }) : project ? t("otto.sendProject", { name: project.name }) : t("otto.send")} className="composer__btn" disabled={(!text.trim() && atts.length === 0) || sending || reading} busy={sending || reading} />
  );

  return (
    <form
      className={`composer${home ? " composer--home" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onDragOver={attach ? (e) => e.dataTransfer.types.includes("Files") && e.preventDefault() : undefined}
      onDrop={
        attach
          ? (e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              void addFiles([...e.dataTransfer.files]);
            }
          : undefined
      }
    >
      {banner}
      {suggest && !text && !disabled && !target && !project && <Suggestions onPick={fill} onBriefing={onBriefing} className="mo-suggest--composer" />}
      {listOpen && pick?.kind === "#" && (
        <div className="composer__pick" role="listbox" id="composer-pick" aria-label={t("otto.pickProject")}>
          {projChoices.length === 0 ? (
            <p className="composer__pick-none">{pick.query ? t("otto.noProjectMatch", { query: pick.query }) : t("otto.noProjects")}</p>
          ) : (
            projChoices.map((p, i) => (
              <button
                key={p.key}
                type="button"
                role="option"
                id={`composer-pick-${i}`}
                aria-selected={i === at}
                className={`composer__opt${i === at ? " composer__opt--on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chooseProject(p)}
              >
                <Icon name="folder" size={15} />
                <span className="composer__opt-name">{p.name}</span>
                <span className="composer__opt-state">{t("otto.project")}</span>
              </button>
            ))
          )}
        </div>
      )}
      {listOpen && pick?.kind === "@" && (
        <div className="composer__pick" role="listbox" id="composer-pick" aria-label={t("otto.pickSession")}>
          {choices.length === 0 ? (
            <p className="composer__pick-none">{pick!.query ? t("otto.noSessionMatch", { query: pick!.query }) : t("otto.noSessions")}</p>
          ) : (
            choices.map((s, i) => (
              <button
                key={`${s.host}/${s.sessionId}`}
                type="button"
                role="option"
                id={`composer-pick-${i}`}
                aria-selected={i === at}
                className={`composer__opt${i === at ? " composer__opt--on" : ""}`}
                // 목록을 눌러도 입력칸 초점(키보드)을 지킨다
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
              >
                <span className={`composer__opt-dot composer__opt-dot--${STATE[s.state].tone}`} aria-hidden="true" />
                <span className="composer__opt-name">{sessionDisplayName(s)}</span>
                <span className="svc-tag">{serviceShort(s.agent)}</span>
                <span className="composer__opt-state">{STATE[s.state].label}</span>
              </button>
            ))
          )}
        </div>
      )}
      {project && (
        <div className="composer__target composer__target--project">
          <Icon name="folder" size={15} />
          <span className="composer__target-name">{t("otto.projectTarget", { name: project.name })}</span>
          <Button
            variant="ghost"
            size="sm"
            icon="x"
            title={t("otto.clearProject")}
            className="composer__target-x"
            onClick={() => {
              setProject(null);
              setError(null);
              ref.current?.focus();
            }}
          />
        </div>
      )}
      {target && (
        <div className="composer__target">
          <Icon name="terminal" size={15} />
          <span className="composer__target-name">{t("otto.sessionTarget", { name: target.name })}</span>
          <Button
            variant="ghost"
            size="sm"
            icon="x"
            title={t("otto.clearSession")}
            className="composer__target-x"
            onClick={() => {
              setTarget(null);
              setError(null);
              ref.current?.focus();
            }}
          />
        </div>
      )}
      {error && (
        <p className="composer__err" role="alert">
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      {atts.length > 0 && (
        <ul className="composer__atts" aria-label={t("otto.attached")}>
          {atts.map((a) => (
            <li key={a.id} className={`composer__att${a.preview ? " composer__att--img" : ""}`}>
              {a.preview ? <img src={a.preview} alt="" /> : <span className="composer__att-ext">{a.send.kind === "pdf" ? "PDF" : extOf(a.send.name)}</span>}
              <span className="composer__att-name" title={a.send.name}>
                {middleEllipsis(a.send.name, 22)}
              </span>
              <span className="composer__att-size">{formatSize(a.bytes)}</span>
              <button type="button" className="composer__att-x" onClick={() => setAtts((xs) => xs.filter((x) => x.id !== a.id))} aria-label={t("otto.removeAttach", { name: a.send.name })} title={t("otto.remove")}>
                <Icon name="x" size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="composer__box">
        {attach && (
          <>
            <button type="button" className="composer__clip" onClick={() => fileRef.current?.click()} disabled={disabled} aria-label={t("otto.attachFiles")} title={t("otto.attachFilesLong")}>
              <Icon name="paperclip" size={18} />
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                void addFiles(files);
              }}
            />
          </>
        )}
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder ?? (target ? t("otto.phSession", { name: target.name }) : project ? t("otto.phProject", { name: project.name }) : onSendTo ? (home ? (canHash ? t("otto.phHomeHash") : t("otto.phHomeAt")) : t("otto.phAt")) : t("otto.ph"))}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
            watch(e.target.value, e.target.selectionStart);
          }}
          // 고르기가 열려 있는 동안 커서를 옮기면 거름을 다시(닫힌 뒤엔 글을 고칠 때만 다시 연다 — Escape 로 닫은 것이 바로 안 열리게)
          onSelect={(e) => {
            const el = e.currentTarget;
            if (pickRef.current) watch(el.value, el.selectionStart);
          }}
          // 목록을 누르는 사이 초점이 잠깐 빠져도(터치) 고르기가 먼저 되게 조금 늦게 닫는다
          onBlur={() => setTimeout(() => document.activeElement !== ref.current && setPick(null), 200)}
          onFocus={onFocus}
          onPaste={
            attach
              ? (e) => {
                  const files = [...e.clipboardData.files];
                  if (!files.length) return;
                  e.preventDefault();
                  void addFiles(files);
                }
              : undefined
          }
          onKeyDown={(e) => {
            // 한글 조합 중(IME) 키는 글자 조합에 맡긴다 — 고르기·보내기 둘 다 안 함
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (listOpen) {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                if (count) setActive((at + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
                return;
              }
              if ((e.key === "Enter" || e.key === "Tab") && pick?.kind === "#" && projChoices[at]) {
                e.preventDefault();
                chooseProject(projChoices[at]!);
                return;
              }
              if ((e.key === "Enter" || e.key === "Tab") && pick?.kind === "@" && choices[at]) {
                e.preventDefault();
                choose(choices[at]!);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setPick(null);
                return;
              }
            }
            // 보낼 세션 알약은 빈 입력칸에서 Backspace 로도 지운다
            if (e.key === "Backspace" && (target || project) && !text) {
              e.preventDefault();
              setTarget(null);
              setProject(null);
              return;
            }
            // PC: Enter 전송, Shift+Enter 줄바꿈. 폰: Enter 는 줄바꿈(전송 버튼 사용).
            if (!coarse && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          aria-label={t("otto.message")}
          aria-autocomplete={onSendTo || canHash ? "list" : undefined}
          aria-expanded={onSendTo || canHash ? listOpen : undefined}
          aria-controls={listOpen ? "composer-pick" : undefined}
          aria-activedescendant={listOpen && count > at ? `composer-pick-${at}` : undefined}
        />
        {home && onSearch && keyLabel && !text && (
          <button type="button" className="composer__kbd" onClick={onSearch} title={t("otto.findKey", { key: keyLabel })} aria-label={t("otto.findKey", { key: keyLabel })} aria-haspopup="dialog">
            {keyLabel}
          </button>
        )}
        <DictateButton target={() => ref.current} />
        {sendButton}
      </div>
      {home ? (
        <div className="composer__chips" role="group" aria-label={t("otto.quickAsks")}>
          {heroChips().map((c) => (
            <button key={c.title} type="button" className="composer__chip" onClick={() => fill(c.text)} title={t("otto.fillInput", { text: c.text })}>
              {c.title}
            </button>
          ))}
        </div>
      ) : (
        <p className="composer__hint" aria-hidden="true">
          <kbd className="d-kbd">Enter</kbd> {t("otto.hintSend")}, <kbd className="d-kbd">Shift</kbd>+<kbd className="d-kbd">Enter</kbd> {t("otto.hintNewline")}{onSendTo ? <>, <kbd className="d-kbd">@</kbd> {t("otto.hintAt")}</> : null}
        </p>
      )}
    </form>
  );
}
