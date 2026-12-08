// 대화 상세(#/heard/talks/<번호>)의 후보함(U44) — 이 대화에서 나온 할 일·약속·기록 후보(모든 상태). 부품은 U35b 공용 CandidateBox.
// GET /api/talks/:id/candidates 로 받고, 넣기·버리기는 /api/candidates/:id/accept·drop(candidateActions). 버스 candidates.changed 가 오면 다시 읽는다.
// 줄마다 출처 대화 한 줄을 둔다(같은 대화라도 몇 시 대화·제목을 보여 — 묶음 안 대화가 여럿일 수 있다).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CandidateBox, candidateActions, type CandidateActions } from "../candidates/candidate-box.tsx";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import { onCore } from "./core-events.ts";

/** 상태 없는 몸: 띠 하나 + 후보 줄(받는 중이면 안내) */
export function TalkCandidatesBody({ items, act, busy = null }: { items: Candidate[] | null; act: CandidateActions; busy?: number | null }) {
  const pending = items?.filter((c) => c.status === "pending").length ?? 0;
  return (
    <section className="hsec hband tkc" aria-label="이 대화에서 나온 후보" data-block="talk-candidates">
      <h2 className="hsec__label hband__head">후보함{pending ? `, 기다리는 것 ${pending}` : ""}</h2>
      <CandidateBox items={items} act={act} busy={busy} empty="이 대화에서 나온 후보가 없어요" />
    </section>
  );
}

/** 넣기·버리기 결과를 목록에 반영(그 줄만 바꿈) */
export const replaceCandidate = (items: Candidate[] | null, c: Candidate): Candidate[] | null => (items ? items.map((x) => (x.id === c.id ? c : x)) : items);

export function TalkCandidates({ talkId, onError }: { talkId: number; onError: (e: unknown) => void }) {
  const [items, setItems] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [key, setKey] = useState(0);
  const errRef = useRef(onError);
  errRef.current = onError;
  const err = useCallback((e: unknown) => errRef.current(e), []);
  useEffect(() => onCore((e) => e.type === "candidates.changed" && setKey((k) => k + 1)), []);
  useEffect(() => {
    let live = true;
    candidatesApi
      .ofTalk(talkId)
      .then((r) => live && setItems(Array.isArray(r.candidates) ? r.candidates : []))
      .catch((e: unknown) => {
        if (!live) return;
        setItems([]);
        err(e);
      });
    return () => {
      live = false;
    };
  }, [talkId, key, err]);
  const act = useMemo(() => candidateActions(candidatesApi, { onDecided: (c) => setItems((l) => replaceCandidate(l, c)), onError: err, busy: setBusy }), [err]);
  return (
    <div className="page tkp tkp--cands">
      <div className="nowv__column tkp__column">
        <TalkCandidatesBody items={items} act={act} busy={busy} />
      </div>
    </div>
  );
}
