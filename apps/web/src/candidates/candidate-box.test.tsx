// 후보함 펼침 공용 부품(U35b — U44 대화 상세가 다시 쓴다). 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CandidateBox, candidateActions, candidateMeta, candidateSource } from "./candidate-box.tsx";
import type { Candidate } from "./candidates-api.ts";

const c = (id: number, o: Partial<Candidate> = {}): Candidate => ({
  id,
  kind: "todo",
  text: `가짜 후보 ${id}`,
  dueDate: null,
  dueTime: null,
  talkRef: "talk:5",
  talk: { id: 5, startedAt: "2026-12-07T23:10:00.000Z", title: null },
  projectId: null,
  projectName: null,
  status: "pending",
  todoId: null,
  recordLineId: null,
  createdAt: "2026-12-08T00:00:00.000Z",
  decidedAt: null,
  ...o,
});
const noop = { accept: async () => {}, drop: async () => {} };

describe("후보함 펼침", () => {
  it("출처 한 줄은 한국 시각, 제목이 없으면 「대화」만, 대화가 없으면 줄 없음", () => {
    expect(candidateSource(c(1))).toBe("12월 8일(화) 08:10 대화");
    expect(candidateSource(c(1, { talk: null }))).toBeNull();
    expect(candidateMeta(c(1, { kind: "record" }))).toBe("기록");
    expect(candidateMeta(c(1, { kind: "promise", dueDate: "2026-12-12", dueTime: "15:00", projectName: "가짜앱" }))).toBe("약속, 12월 12일 15:00, 가짜앱");
  });

  it("넣기·버리기 단추는 대기 줄에만, 넣은·버린 줄은 표시만(U44 대화 상세는 모든 상태)", () => {
    const s = renderToStaticMarkup(<CandidateBox items={[c(1), c(2, { status: "accepted" }), c(3, { status: "dropped" })]} act={noop} />);
    expect(s.match(/data-cand-accept=/g)).toHaveLength(1);
    expect(s).toContain("넣음");
    expect(s).toContain("버림");
  });

  it("대화 상세 안에서는 출처 줄을 끌 수 있고, 누르는 중이면 다른 단추도 막는다", () => {
    const s = renderToStaticMarkup(<CandidateBox items={[c(1), c(2)]} act={noop} showSource={false} busy={1} />);
    expect(s).not.toContain("data-talk=");
    expect(s.match(/disabled=""/g)!.length).toBeGreaterThanOrEqual(4);
    expect(renderToStaticMarkup(<CandidateBox items={[]} act={noop} empty="이 대화에서 나온 후보가 없어요" />)).toContain("이 대화에서 나온 후보가 없어요");
  });

  it("실패하면 onError, 누르는 중 표시는 끝나면 null", async () => {
    const busy: (number | null)[] = [];
    const errs: unknown[] = [];
    const act = candidateActions(
      { accept: async () => Promise.reject(new Error("가짜 실패")), drop: async (id) => ({ candidate: c(id, { status: "dropped" }) }) },
      { onDecided: () => {}, onError: (e) => void errs.push(e), busy: (id) => void busy.push(id) },
    );
    await act.accept(1);
    await act.drop(2);
    expect(errs).toHaveLength(1);
    expect(busy).toEqual([1, null, 2, null]);
  });
});
