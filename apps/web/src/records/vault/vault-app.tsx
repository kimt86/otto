// 비밀 보관함 화면(U39 — 모모 nanalog/vault/vault-app.tsx 를 OTTO API 로 다시 짬). #/records/vault.
// 모모: 값이 드라이브 시트에 글자 그대로 있고 화면이 가려 보였다. OTTO: 값은 DB 에 AES-256-GCM 암호문으로만 있고(U24), 목록 API 는 값을 주지 않는다.
//   목록 = 이름·종류·태그·적은 날 + 가린 값(••••••••). 「보기」를 누를 때만 값 읽기 API(POST /api/vault/:id/reveal — 읽을 때마다 감사 로그)를 부르고,
//   20초 뒤·다른 탭으로 가면 다시 가린다(받은 값을 상태에서 지운다). 「복사」는 값을 읽은 뒤 클립보드로. 값은 찾기·주소·console 에 내지 않는다.
//   열쇠 없음(503 vault_unavailable)이면 목록 대신 안내 글(까닭 + 할 일) 한 곳.
// 고치기는 바뀐 칸만 PATCH. 지우기는 두 번 눌러야(되돌릴 수 없음 — 암호문까지 지운다).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AuthError } from "../../api.ts";
import { Button } from "../../ui/button.tsx";
import { Banner, Empty } from "../../ui/notice.tsx";
import { Sheet } from "../../ui/sheet.tsx";
import { Busy, errText, Fab, Field, localToday, PageHead, SearchBox, SheetActions, TagInput } from "../kit.tsx";
import { VAULT_KINDS, vaultApi, type VaultMeta, type VaultSecretItem } from "../extra-api.ts";
import type { VaultScreenProps } from "../space.tsx";
import { COPIED_MS, filterItems, loadVault, MASK, REVEAL_MS, revealSecret, saveSecret, tagsOf, fieldsOf, type SecretFields, type VaultLoad } from "./vault-flow.ts";
import "./vault.css";

const kindLabel = (k: string) => VAULT_KINDS.find((x) => x.value === k)?.label ?? k;

/** 열쇠 없음 안내(503) — 한 곳 */
export function VaultUnavailableNotice({ load }: { load: Extract<VaultLoad, { phase: "unavailable" }> }) {
  return (
    <Empty icon="key" title="보관함 열쇠가 없어서 열 수 없어요">
      <p className="nlvt-why">{load.message}</p>
      <p className="nlvt-guide">{load.guide}</p>
    </Empty>
  );
}

/** 가린 값 — 기본은 ••••••••, 「보기」를 눌러야 값 API 를 부른다. 보여 주는 값(shown)은 부모가 20초 동안만 들고 있다 */
export function SecretValue({ shown, busy, onShow, onHide, onCopy, copied }: { shown: string | null; busy?: boolean; onShow: () => void; onHide: () => void; onCopy: () => void; copied?: "ok" | "fail" | null }) {
  const open = shown !== null;
  return (
    <span className={`nlvt-secret${open ? " nlvt-secret--shown" : ""}`}>
      <span className="nlvt-value" aria-label={open ? undefined : "가린 값"}>
        {open ? shown || "(빈 값)" : MASK}
      </span>
      <span className="nlvt-actions">
        <Button variant="ghost" size="sm" icon={open ? "eyeOff" : "eye"} title={open ? "가리기" : "보기"} aria-pressed={open} busy={!!busy} onClick={open ? onHide : onShow}>
          {open ? "가리기" : "보기"}
        </Button>
        <Button variant="ghost" size="sm" icon={copied === "ok" ? "check" : copied === "fail" ? "alert" : "copy"} title="복사" className={`nlvt-copy${copied ? ` nlvt-copy--${copied}` : ""}`} onClick={onCopy}>
          {copied === "ok" ? "복사했어요" : copied === "fail" ? "복사 못 했어요" : undefined}
        </Button>
      </span>
    </span>
  );
}

/** 목록(상태 없는 그림 — 시험이 그대로 그린다). revealed 에 있는 줄만 값이 보인다 */
export function SecretList({
  items,
  revealed,
  tags,
  q,
  tag,
  busyId,
  copied,
  onQuery,
  onTag,
  onShow,
  onHide,
  onCopy,
  onEdit,
}: {
  items: VaultMeta[];
  revealed: Record<number, VaultSecretItem>;
  tags: string[];
  q: string;
  tag: string | null;
  busyId?: number | null;
  copied?: { id: number; state: "ok" | "fail" } | null;
  onQuery: (v: string) => void;
  onTag: (t: string | null) => void;
  onShow: (id: number) => void;
  onHide: (id: number) => void;
  onCopy: (id: number) => void;
  onEdit: (id: number) => void;
}) {
  const shown = filterItems(items, q, tag);
  return (
    <>
      <SearchBox value={q} onChange={onQuery} placeholder="이름·태그로 찾기" />
      {tags.length > 0 && (
        <div className="ui-chips nlvt-tags" role="group" aria-label="태그로 거르기">
          {tags.map((t) => (
            <button key={t} type="button" className="ui-chip" aria-pressed={tag === t} onClick={() => onTag(tag === t ? null : t)}>
              #{t}
            </button>
          ))}
        </div>
      )}
      {shown.length === 0 ? (
        <p className="nlr-empty">{q.trim() || tag ? "찾는 항목이 없어요." : "아직 적어 둔 게 없어요 — 계정·번호·비밀값을 하나 추가해 보세요."}</p>
      ) : (
        <ul className="nlr-list nlvt-list">
          {shown.map((it) => {
            const r = revealed[it.id];
            return (
              <li key={it.id}>
                <div className="nlvt-row">
                  <button type="button" className="nlvt-main" onClick={() => onEdit(it.id)} title="고치기(값을 읽어 와요)">
                    <span className="nlvt-lead" aria-hidden="true">
                      {(it.title.trim()[0] ?? "?").toUpperCase()}
                    </span>
                    <span className="nlvt-text">
                      <span className="nlvt-title">{it.title || "(이름 없음)"}</span>
                      <span className="nlvt-sub">
                        {kindLabel(it.kind)}
                        {it.tags.length > 0 && `, #${it.tags.join(" #")}`}
                        {r?.account ? `, ${r.account}` : ""}
                      </span>
                      {r?.note && <span className="nlvt-note">{r.note}</span>}
                    </span>
                  </button>
                  <SecretValue
                    shown={r ? r.value : null}
                    busy={busyId === it.id}
                    onShow={() => onShow(it.id)}
                    onHide={() => onHide(it.id)}
                    onCopy={() => onCopy(it.id)}
                    copied={copied?.id === it.id ? copied.state : null}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** 입력 판 — 이름(필수)·종류·계정·값(가림/보기)·메모·태그·적은 날. 자동 완성 끔 */
export function SecretForm(props: { item: VaultSecretItem | null; initial: SecretFields; tags: string[]; busy: boolean; error: string | null; errors: string[]; onClose: () => void; onSave: (f: SecretFields) => void; onDelete?: () => void }) {
  const [f, setF] = useState<SecretFields>(props.initial);
  const [show, setShow] = useState(false);
  const [sure, setSure] = useState(false);
  const set = <K extends keyof SecretFields>(k: K, v: SecretFields[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Sheet
      open
      onClose={props.onClose}
      title={props.item ? "비밀 고치기" : "새 비밀"}
      footer={
        <>
          {props.onDelete && (
            <Button variant="danger-ghost" icon="trash" disabled={props.busy} onClick={sure ? props.onDelete : () => setSure(true)}>
              {sure ? "정말 지우기" : "지우기"}
            </Button>
          )}
          <span className="nlk-spacer" />
          <Button onClick={props.onClose}>닫기</Button>
          <Button variant="primary" busy={props.busy} onClick={() => props.onSave(f)}>
            저장
          </Button>
        </>
      }
    >
      <form
        className="nlk-form nlvt-form"
        data-nl-editing
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          props.onSave(f);
        }}
      >
        <div className="nlk-grid">
          <Field label="이름(서비스) *">
            <input value={f.title} placeholder="은행, 와이파이 …" autoComplete="off" autoFocus={!props.item} onChange={(e) => set("title", e.target.value)} />
          </Field>
          <Field label="종류">
            <select value={f.kind} onChange={(e) => set("kind", e.target.value as SecretFields["kind"])}>
              {VAULT_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="계정·이름">
          <input value={f.account} autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => set("account", e.target.value)} />
        </Field>
        <Field label="값 *">
          <input
            className="nlvt-input"
            type={show ? "text" : "password"}
            value={f.value}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            data-1p-ignore
            data-lpignore="true"
            onChange={(e) => set("value", e.target.value)}
          />
          <Button variant="ghost" size="sm" icon={show ? "eyeOff" : "eye"} title={show ? "가리기" : "보기"} aria-pressed={show} onClick={() => setShow(!show)} />
        </Field>
        <Field label="메모">
          <input value={f.note} autoComplete="off" onChange={(e) => set("note", e.target.value)} />
        </Field>
        <div className="nlk-grid">
          <Field label="태그">
            <TagInput value={f.tags} onChange={(t) => set("tags", t)} suggestions={props.tags} placeholder="금융, 집" />
          </Field>
          <Field label="적은 날">
            <input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
          </Field>
        </div>
        {props.errors.length > 0 && <Banner tone="red">{props.errors.join(", ")}</Banner>}
        {props.error && !props.errors.length && <Banner tone="red">{props.error}</Banner>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

export default function VaultApp({ onError }: VaultScreenProps) {
  const [load, setLoad] = useState<VaultLoad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Record<number, VaultSecretItem>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [copied, setCopied] = useState<{ id: number; state: "ok" | "fail" } | null>(null);
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [open, setOpen] = useState<{ item: VaultSecretItem | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof AuthError) onError(e);
      setError(errText(e));
    },
    [onError],
  );
  const reload = useCallback(async () => {
    try {
      setLoad(await loadVault());
      setError(null);
    } catch (e) {
      fail(e);
    }
  }, [fail]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const hide = useCallback((id: number) => {
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
    setRevealed((r) => {
      const { [id]: _gone, ...rest } = r;
      return rest;
    });
  }, []);
  const hideAll = useCallback(() => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current.clear();
    setRevealed({});
  }, []);
  // 다른 탭·앱으로 가면 바로 가림, 화면을 떠나면 받은 값을 버린다
  useEffect(() => {
    const away = () => document.hidden && hideAll();
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", hideAll);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", hideAll);
      hideAll();
    };
  }, [hideAll]);

  /** 값 읽기 API 를 부르고 20초 동안만 보인다 */
  const show = useCallback(
    async (id: number): Promise<VaultSecretItem | null> => {
      setBusyId(id);
      try {
        const it = await revealSecret(id);
        setRevealed((r) => ({ ...r, [id]: it }));
        const old = timers.current.get(id);
        if (old) clearTimeout(old);
        timers.current.set(id, setTimeout(() => hide(id), REVEAL_MS));
        setError(null);
        return it;
      } catch (e) {
        fail(e);
        void reload();
        return null;
      } finally {
        setBusyId(null);
      }
    },
    [fail, hide, reload],
  );
  const copy = async (id: number) => {
    const it = revealed[id] ?? (await show(id));
    if (!it) return;
    try {
      await navigator.clipboard.writeText(it.value);
      setCopied({ id, state: "ok" });
    } catch {
      // 오류 객체·값을 console 로 내지 않는다
      setCopied({ id, state: "fail" });
    }
    setTimeout(() => setCopied(null), COPIED_MS);
  };
  const edit = async (id: number) => {
    const it = revealed[id] ?? (await show(id));
    if (it) {
      setFormErrors([]);
      setOpen({ item: it });
    }
  };
  const save = async (f: SecretFields) => {
    if (!open) return;
    setSaving(true);
    try {
      const errs = await saveSecret(open.item, f);
      if (errs) return setFormErrors(errs);
      if (open.item) hide(open.item.id);
      setOpen(null);
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };
  const remove = async () => {
    if (!open?.item) return;
    setSaving(true);
    try {
      await vaultApi.remove(open.item.id);
      hide(open.item.id);
      setOpen(null);
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setSaving(false);
    }
  };

  const items = load?.phase === "ready" ? load.items : [];
  const tags = useMemo(() => tagsOf(items), [items]);
  const add = () => {
    setFormErrors([]);
    setOpen({ item: null });
  };
  return (
    <>
      <PageHead
        title="비밀 보관함"
        icon="key"
        sub={load?.phase === "ready" ? `${items.length.toLocaleString("ko-KR")}개, 값은 암호화돼 있고 「보기」를 누를 때만 읽어요` : undefined}
        actions={
          <>
            {load?.phase === "ready" && (
              <Button variant="primary" icon="plus" className="nlk-wide" onClick={add}>
                새 비밀
              </Button>
            )}
            <SheetActions onReload={reload} />
          </>
        }
      />
      <div className="nls__pad">
        {error && load?.phase !== "unavailable" && <Banner tone="red">{error}</Banner>}
        {!load ? (
          <Busy label="보관함을 읽는 중" />
        ) : load.phase === "unavailable" ? (
          <VaultUnavailableNotice load={load} />
        ) : (
          <SecretList items={items} revealed={revealed} tags={tags} q={q} tag={tag} busyId={busyId} copied={copied} onQuery={setQ} onTag={setTag} onShow={(id) => void show(id)} onHide={hide} onCopy={(id) => void copy(id)} onEdit={(id) => void edit(id)} />
        )}
      </div>
      {load?.phase === "ready" && <Fab onClick={add} label="새 비밀" />}
      {open && (
        <SecretForm
          key={open.item?.id ?? "new"}
          item={open.item}
          initial={fieldsOf(open.item, localToday())}
          tags={tags}
          busy={saving}
          error={error}
          errors={formErrors}
          onClose={() => setOpen(null)}
          onSave={(f) => void save(f)}
          {...(open.item ? { onDelete: () => void remove() } : {})}
        />
      )}
    </>
  );
}

